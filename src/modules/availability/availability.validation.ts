import { z } from 'zod';
import { day, integer, typeParams } from '../room/room.validation';
import { cityFilter } from '../property/property.validation';

const uuid = z.string().uuid().toLowerCase();
const guests = integer.positive();
const stay = { checkIn: day, checkOut: day };

// Both guest quotes and staff rate calendars expand the date range into individual nights.
function nightRange<K extends string>(start: K, end: K) {
  return (data: Record<K, string>, ctx: z.RefinementCtx) => {
    const nights = (Date.parse(data[end]) - Date.parse(data[start])) / 86400000;
    if (nights < 1 || nights > 366) {
      ctx.addIssue({ code: 'custom', path: [end], message: 'Choose a date range of 1 to 366 nights.' });
    }
  };
}

const search = cityFilter.extend({
  ...stay, propertyId: uuid.optional(),
  guestCount: z.string().regex(/^\d+$/, 'Send a positive guest count.').transform(Number).pipe(guests)
}).strict().superRefine(nightRange('checkIn', 'checkOut'));

export const quoteFields = z.object({
  ...stay, propertyId: uuid, roomTypeId: uuid, guestCount: guests, bookingId: uuid.optional()
}).strict();
const quote = quoteFields.superRefine(nightRange('checkIn', 'checkOut'));

const rateRange = z.object({ from: day, to: day }).strict().superRefine(nightRange('from', 'to'));
const rateParams = typeParams.extend({ date: day });
const rate = z.object({ priceMinor: integer.nonnegative() }).strict();

export { search, quote, rateRange, rateParams, rate };

export type AvailabilitySearch = z.infer<typeof search>;
export type QuoteInput = z.infer<typeof quote>;
export type RateRange = z.infer<typeof rateRange>;
export type RateParams = z.infer<typeof rateParams>;
export type RateInput = z.infer<typeof rate>;
