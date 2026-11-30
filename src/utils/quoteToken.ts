import { z } from 'zod';
import { quoteFields, type QuoteInput } from '../modules/availability/availability.validation';
import type { Night } from '../modules/booking/booking.types';
import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { tokenSecret } from '../config/environment';

const claimsSchema = quoteFields.extend({
  currency: z.literal('EGP'), nightlyPrices: z.array(z.number().int().nonnegative()),
  totalMinor: z.number().int().nonnegative(), exp: z.number()
}).strip();
export type SignedQuote = z.infer<typeof claimsSchema>;

function quoteKey() {
  return createHmac('sha256', tokenSecret()).update('bookingapp/quote/v1').digest();
}

function signQuote(stay: QuoteInput, nights: Night[], totalMinor: number) {
  const exp = Math.floor(Date.now() / 1000) + 600;
  const token = jwt.sign({
    ...stay, currency: 'EGP', nightlyPrices: nights.map(night => night.priceMinor), totalMinor, exp
  }, quoteKey(), { algorithm: 'HS256', issuer: 'bookingapp', audience: 'bookingapp:booking' });
  return { quoteToken: token, expiresAt: new Date(exp * 1000).toISOString() };
}

function verifyQuote(token: string) {
  const claims = jwt.verify(token, quoteKey(), {
    algorithms: ['HS256'], issuer: 'bookingapp', audience: 'bookingapp:booking'
  });
  const parsed = claimsSchema.safeParse(claims);
  if (!parsed.success) throw new jwt.JsonWebTokenError('Invalid quote claims');
  return parsed.data;
}

export { signQuote, verifyQuote };
