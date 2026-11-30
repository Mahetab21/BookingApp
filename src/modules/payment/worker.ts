import type { PoolClient } from 'pg';
import { transaction } from '../../DB/repositories/booking.repository';
import { stripeClient } from './stripe';
import type { Mail } from './outbox';

type Job = { id: string; key: string; attempts: number } & (
  { kind: 'card_refund'; payload: { refundId: string } } |
  { kind: 'expire_checkout'; payload: { sessionId: string } } |
  { kind: 'confirmation' | 'reminder' | 'cancellation' | 'receipt'; payload: Mail }
);
type Outcome = 'processed' | 'pending' | 'skipped';

async function returnCardPayment(client: PoolClient, refundId: string): Promise<Outcome> {
  const { rows } = await client.query<{ amount: number; intent: string; ref: string | null; status: string }>(
    `SELECT r.amount_minor::float8 AS amount,p.provider_ref AS intent,r.provider_ref AS ref,r.status
     FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=$1 FOR UPDATE OF r`, [refundId]);
  const r = rows[0];
  if (r.status !== 'pending') return 'processed';
  const stripe = stripeClient();
  let result;
  if (r.ref) {
    result = await stripe.refunds.retrieve(r.ref);
  } else {
    // Recover a successful API call even if the process stopped before saving its response.
    for await (const previous of stripe.refunds.list({ payment_intent: r.intent, limit: 100 })) {
      if (previous.metadata?.refundId === refundId) { result = previous; break; }
    }
    result ??= await stripe.refunds.create({ payment_intent: r.intent, amount: r.amount,
      metadata: { refundId } }, { idempotencyKey: 'booking-refund/' + refundId });
  }
  const status = result.status === 'succeeded' ? 'completed' :
    (result.status === 'failed' || result.status === 'canceled') ? 'failed' : 'pending';
  await client.query(`UPDATE refunds SET provider_ref=$2,status=$3,
    completed_at=CASE WHEN $3='completed' THEN now() END WHERE id=$1`, [refundId, result.id, status]);
  return status === 'pending' ? 'pending' : 'processed';
}

async function deliver(client: PoolClient, job: Job): Promise<Outcome> {
  if (job.kind === 'card_refund') return returnCardPayment(client, job.payload.refundId);
  if (job.kind === 'expire_checkout') {
    const sessions = stripeClient().checkout.sessions;
    const session = await sessions.retrieve(job.payload.sessionId);
    if (session.status === 'open') await sessions.expire(session.id);
    return 'processed';
  }
  if (job.kind === 'reminder') {
    const stay = await client.query(`SELECT id FROM bookings WHERE id=$1 AND status='confirmed'
      AND now() < cancel_by + interval '24 hours'`, [job.payload.bookingId]);
    if (!stay.rows.length) return 'skipped';
  }
  const { to, subject, text } = job.payload;
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(10000), headers: {
      Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json',
      'Idempotency-Key': job.key
    }, body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text })
  });
  if (!sent.ok) throw new Error('Email provider returned HTTP ' + sent.status);
  return 'processed';
}

export async function processNextJob() {
  const mail = Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
  const card = Boolean(process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'));
  if (!mail && !card) return false;
  return transaction(async client => {
    const { rows } = await client.query<Job>(`SELECT id,event_key AS key,kind,payload,attempts FROM outbox_events
      WHERE status='pending' AND available_at<=now() AND
        CASE WHEN kind IN ('card_refund','expire_checkout') THEN $1::boolean ELSE $2::boolean END
      ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`, [card, mail]);
    const job = rows[0];
    if (!job) return false;
    let outcome: Outcome;
    await client.query('SAVEPOINT delivery');
    try {
      outcome = await deliver(client, job);
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT delivery');
      console.error('Outbox delivery failed:', job.id, error instanceof Error ? error.name : 'Error');
      outcome = 'pending';
    }
    const delay = Math.min(3600, 30 * 2 ** Math.min(job.attempts, 7));
    await client.query(`UPDATE outbox_events SET attempts=attempts+1,status=$2,
      processed_at=CASE WHEN $2<>'pending' THEN now() END,
      available_at=CASE WHEN $2='pending' THEN now()+$3 * interval '1 second' ELSE available_at END
      WHERE id=$1`, [job.id, outcome, delay]);
    return true;
  });
}

export function startWorker() {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function tick() {
    let more = false;
    try { more = await processNextJob(); }
    catch (error) { console.error('Outbox unavailable:', error instanceof Error ? error.name : 'Error'); }
    if (!stopped) timer = setTimeout(tick, more ? 0 : 5000).unref();
  }
  void tick();
  return () => { stopped = true; clearTimeout(timer); };
}
