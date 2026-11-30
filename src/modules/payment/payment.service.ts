import type { Response } from 'express';
import type { PoolClient } from 'pg';
import type Stripe from 'stripe';
import type { ApiRequest } from '../../types/http';
import type { Booking } from '../booking/booking.types';
import * as bookings from '../../DB/repositories/booking.repository';
import { ledger, queueReceipt, refundExcess, expireAttempts } from '../../DB/repositories/payment.repository';
import { ApiError } from '../../utils/apiError';
import { createSession, signedEvent, stripeClient } from './stripe';
import { enqueue } from './outbox';

async function scopedBooking(client: PoolClient, req: ApiRequest) {
  const b = await bookings.findBooking(client, { actorId: req.user!.id, propertyId: req.params.propertyId },
    req.params.bookingId, true);
  if (!b) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  return b;
}

function payable(b: Booking) {
  if (b.status !== 'confirmed' && b.status !== 'checked_in') {
    throw new ApiError(409, 'BOOKING_NOT_PAYABLE', 'Only a confirmed or checked-in stay can accept payment.');
  }
}

export async function cash(req: ApiRequest, res: Response) {
  const result = await bookings.transaction(async client => {
    const b = await scopedBooking(client, req);
    payable(b);
    const { balanceMinor, payments } = await ledger(client, b);
    if (!balanceMinor) {
      const previous = payments.find(p => p.method === 'cash' && p.status === 'paid');
      if (previous) return { paymentId: previous.id, created: false };
      throw new ApiError(409, 'NO_BALANCE_DUE', 'There is no amount to collect.');
    }
    const { rows } = await client.query<{id: string}>(`INSERT INTO payments
      (booking_id,method,status,amount_minor,currency,paid_at,recorded_by)
      VALUES ($1,'cash','paid',$2,$3,now(),$4) RETURNING id`, [b.id, balanceMinor, b.currency, req.user!.id]);
    await expireAttempts(client, b.id);
    await queueReceipt(client, b, rows[0].id, balanceMinor, 'cash');
    return { paymentId: rows[0].id, created: true };
  });
  res.status(result.created ? 201 : 200).json({ paymentId: result.paymentId, status: 'paid' });
}

export async function payments(req: ApiRequest, res: Response) {
  const result = await bookings.transaction(async client => ledger(client, await scopedBooking(client, req)));
  res.json(result);
}

export async function receipt(req: ApiRequest, res: Response) {
  const result = await bookings.transaction(async client => ledger(client, await scopedBooking(client, req)));
  const paid = result.payments.filter(p => p.status === 'paid');
  if (!paid.length) throw new ApiError(409, 'NO_RECEIPT', 'No payment has been received.');
  res.json({ receipt: { ...result, payments: paid } });
}

export async function confirmCash(req: ApiRequest, res: Response) {
  const refund = await bookings.transaction(async client => {
    const { rows } = await client.query<{id: string; status: string}>(`
      SELECT r.id,r.status FROM refunds r JOIN payments p ON p.id=r.payment_id
      JOIN bookings b ON b.id=p.booking_id WHERE r.id=$1 AND b.property_id=$2 AND p.method='cash'
      FOR UPDATE OF r`, [req.params.refundId, req.params.propertyId]);
    if (!rows.length) throw new ApiError(404, 'REFUND_NOT_FOUND', 'Cash refund not found at this hotel.');
    if (rows[0].status === 'pending') {
      await client.query("UPDATE refunds SET status='completed',completed_at=now(),recorded_by=$2 WHERE id=$1",
        [rows[0].id, req.user!.id]);
    }
    return { id: rows[0].id, status: 'completed' };
  });
  res.json({ refund });
}

export async function checkoutSession(req: ApiRequest, res: Response) {
  // Commit the attempt first so network timeouts and retried requests use the same Stripe key.
  const attempt = await bookings.transaction(async client => {
    const b = await scopedBooking(client, req);
    payable(b);
    const { balanceMinor } = await ledger(client, b);
    if (!balanceMinor) throw new ApiError(409, 'NO_BALANCE_DUE', 'There is no amount to collect.');
    stripeClient();
    if (!process.env.STRIPE_WEBHOOK_SECRET) throw new ApiError(503, 'WEBHOOK_NOT_CONFIGURED', 'Configure the test webhook first.');
    await client.query(`UPDATE payments SET status='expired' WHERE booking_id=$1 AND status='pending'
      AND (expires_at<=now() OR amount_minor<>$2)`, [b.id, balanceMinor]);
    const { rows } = await client.query<{id: string; url: string | null}>(`
      INSERT INTO payments(booking_id,method,status,amount_minor,currency,expires_at)
      VALUES ($1,'card','pending',$2,$3,now()+interval '23 hours')
      ON CONFLICT (booking_id) WHERE status='pending' DO UPDATE SET booking_id=EXCLUDED.booking_id
      RETURNING id, checkout_url AS url`, [b.id, balanceMinor, b.currency]);
    return { b, balanceMinor, ...rows[0] };
  });
  let url = attempt.url;
  if (!url) {
    let session;
    try {
      session = await createSession(attempt.b, attempt.id, attempt.balanceMinor);
    } catch {
      throw new ApiError(502, 'STRIPE_UNAVAILABLE', 'Stripe could not create the test checkout. Retry the request.');
    }
    if (session.livemode || !session.url) throw new ApiError(502, 'INVALID_SESSION', 'Expected a hosted test checkout.');
    const stillOpen = await bookings.transaction(async client => {
      await scopedBooking(client, req);
      const { rows } = await client.query(`UPDATE payments SET session_id=$2,checkout_url=$3,expires_at=to_timestamp($4)
        WHERE id=$1 AND status='pending' RETURNING id`, [attempt.id, session.id, session.url, session.expires_at]);
      if (!rows.length) await enqueue(client, 'expire_checkout', 'expire/' + session.id, { sessionId: session.id });
      return rows.length > 0;
    });
    if (!stillOpen) throw new ApiError(409, 'SESSION_CLOSED', 'The booking payment changed. Check the balance.');
    url = session.url;
  }
  res.json({ paymentId: attempt.id, url });
}

async function recordSession(client: PoolClient, session: Stripe.Checkout.Session, expired: boolean) {
  const paymentId = session.metadata?.paymentId;
  if (!paymentId || !session.metadata?.bookingId) return;
  const { rows } = await client.query<{bookingId: string; propertyId: string; amount: number;
    currency: string; sessionId: string | null}>(`SELECT p.booking_id AS "bookingId", b.property_id AS "propertyId",
      p.amount_minor::float8 AS amount,p.currency,p.session_id AS "sessionId" FROM payments p
      JOIN bookings b ON b.id=p.booking_id WHERE p.id::text=$1 AND p.method='card' FOR UPDATE OF b`, [paymentId]);
  const p = rows[0];
  if (!p) return;
  if (session.livemode || session.mode !== 'payment' || p.bookingId !== session.metadata.bookingId ||
      p.bookingId !== session.client_reference_id || (p.sessionId && p.sessionId !== session.id) ||
      p.amount !== session.amount_total || p.currency.toLowerCase() !== session.currency) {
    throw new ApiError(400, 'PAYMENT_MISMATCH', 'Checkout details do not match the payment attempt.');
  }
  if (expired) {
    await client.query("UPDATE payments SET status='expired' WHERE id=$1 AND status='pending'", [paymentId]);
    return;
  }
  if (session.payment_status !== 'paid') return;
  if (typeof session.payment_intent !== 'string') throw new ApiError(400, 'MISSING_INTENT', 'Missing payment intent.');
  const changed = await client.query(`UPDATE payments SET status='paid',session_id=$2,provider_ref=$3,paid_at=now()
    WHERE id=$1 AND status<>'paid' RETURNING id`, [paymentId, session.id, session.payment_intent]);
  if (!changed.rows.length) return;
  const b = await bookings.findBooking(client, { actorId: '', propertyId: p.propertyId }, p.bookingId);
  if (!b) throw new Error('Missing allocated booking.');
  await queueReceipt(client, b, paymentId, p.amount, 'card');
  // Cancellation, rescheduling or a desk payment may win the race with the webhook.
  const target = b.status === 'no_show' ? (await ledger(client, b)).creditedMinor - p.amount :
    b.status === 'cancelled' ? 0 : b.totalMinor;
  await refundExcess(client, b, target, paymentId);
}

export async function webhook(req: ApiRequest<Buffer>, res: Response) {
  const event = signedEvent(req.body, req.get('stripe-signature'));
  if (event.livemode !== false) throw new ApiError(400, 'TEST_MODE_REQUIRED', 'Expected a test event.');
  await bookings.transaction(async client => {
    const saved = await client.query(`INSERT INTO provider_events(provider_event_id,type) VALUES ($1,$2)
      ON CONFLICT DO NOTHING RETURNING provider_event_id`, [event.id, event.type]);
    if (!saved.rows.length) return;
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded' ||
        event.type === 'checkout.session.expired') {
      await recordSession(client, event.data.object, event.type === 'checkout.session.expired');
    }
  });
  res.json({ received: true });
}
