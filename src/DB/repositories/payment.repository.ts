import type { PoolClient } from 'pg';
import type { Booking } from '../../modules/booking/booking.types';
import { bookingMail, enqueue } from '../../modules/payment/outbox';

interface Refund {
  id: string;
  amountMinor: number;
  status: 'pending' | 'completed' | 'failed';
  completedAt: string | null;
}

interface Payment {
  id: string;
  method: 'card' | 'cash';
  status: 'pending' | 'paid' | 'expired';
  amountMinor: number;
  currency: string;
  paidAt: Date | null;
  refunds: Refund[];
}

// A refund reserves its amount immediately. Its status tracks whether money has actually been returned.
function credited(p: Payment) {
  return p.status === 'paid' ? p.amountMinor - p.refunds.reduce((sum, r) => sum + r.amountMinor, 0) : 0;
}

export async function ledger(client: PoolClient, b: Booking) {
  const { rows: payments } = await client.query<Payment>(`
    SELECT p.id,p.method,p.status,p.currency,p.amount_minor::float8 AS "amountMinor",p.paid_at AS "paidAt",
      COALESCE((SELECT json_agg(json_build_object('id',r.id,'amountMinor',r.amount_minor,'status',r.status,
        'completedAt',r.completed_at) ORDER BY r.created_at,r.id) FROM refunds r WHERE r.payment_id=p.id), '[]') AS refunds
    FROM payments p WHERE p.booking_id=$1 ORDER BY p.paid_at DESC NULLS LAST,p.created_at DESC,p.id`, [b.id]);
  const creditedMinor = payments.reduce((sum, p) => sum + credited(p), 0);
  const due = b.status === 'cancelled' ? 0 : b.totalMinor;
  return { bookingId: b.id, reference: b.reference, currency: b.currency, totalMinor: b.totalMinor,
    creditedMinor, balanceMinor: Math.max(0, due - creditedMinor), payments };
}

// The caller holds the booking row lock across the ledger read and all writes.
export async function refundExcess(client: PoolClient, b: Booking, targetMinor: number, newestId?: string) {
  const { creditedMinor, payments } = await ledger(client, b);
  let excess = creditedMinor - targetMinor;
  if (newestId) payments.sort((a, z) => Number(z.id === newestId) - Number(a.id === newestId));
  for (const p of payments) {
    if (excess <= 0) break;
    const amount = Math.min(excess, credited(p));
    if (amount <= 0) continue;
    const { rows } = await client.query<{id: string}>(`INSERT INTO refunds(payment_id,amount_minor)
      VALUES ($1,$2) RETURNING id`, [p.id, amount]);
    if (p.method === 'card') {
      await enqueue(client, 'card_refund', 'refund/' + rows[0].id, { refundId: rows[0].id });
    }
    excess -= amount;
  }
}

export async function queueReceipt(client: PoolClient, b: Booking, paymentId: string, amount: number, method: string) {
  const money = (amount / 100).toFixed(2) + ' ' + b.currency;
  await enqueue(client, 'receipt', 'receipt/' + paymentId,
    bookingMail(b, 'Payment receipt', 'Payment received: ' + money + ' by ' + method + '.\nReceipt: ' + paymentId));
}

export async function expireAttempts(client: PoolClient, bookingId: string) {
  const { rows } = await client.query<{sessionId: string | null}>(`UPDATE payments SET status='expired'
    WHERE booking_id=$1 AND status='pending' RETURNING session_id AS "sessionId"`, [bookingId]);
  for (const { sessionId } of rows) {
    if (sessionId) await enqueue(client, 'expire_checkout', 'expire/' + sessionId, { sessionId });
  }
}
