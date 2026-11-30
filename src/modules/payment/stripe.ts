import Stripe from 'stripe';
import type { Booking } from '../booking/booking.types';
import { ApiError } from '../../utils/apiError';

export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key?.startsWith('sk_test_')) {
    throw new ApiError(503, 'STRIPE_NOT_CONFIGURED', 'Configure a Stripe test secret key.');
  }
  return new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
}

export async function createSession(b: Booking, paymentId: string, amount: number) {
  const returnUrl = process.env.STRIPE_RETURN_URL || 'http://localhost:' + (process.env.PORT || '3000') + '/api/v1/payments/return';
  return stripeClient().checkout.sessions.create({
    mode: 'payment', payment_method_types: ['card'], success_url: returnUrl, cancel_url: returnUrl,
    client_reference_id: b.id, metadata: { bookingId: b.id, paymentId },
    line_items: [{ quantity: 1, price_data: { currency: b.currency.toLowerCase(), unit_amount: amount,
      product_data: { name: 'Hotel booking ' + b.reference } } }]
  }, { idempotencyKey: 'booking-checkout/' + paymentId });
}

export function signedEvent(body: Buffer, signature?: string) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new ApiError(503, 'WEBHOOK_NOT_CONFIGURED', 'Configure the Stripe test webhook secret.');
  try {
    return Stripe.webhooks.constructEvent(body, signature || '', secret);
  } catch {
    throw new ApiError(400, 'INVALID_STRIPE_EVENT', 'Invalid Stripe webhook payload or signature.');
  }
}
