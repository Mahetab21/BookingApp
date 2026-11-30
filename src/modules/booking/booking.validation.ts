import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../../types/http';
import { z } from 'zod';
import { day } from '../room/room.validation';

const id = z.string().uuid().toLowerCase();
const bookingParams = z.object({ bookingId: id, propertyId: id.optional() });
const quoteToken = z.string().min(1).max(14000);
const create = z.object({
  quoteToken,
  guestName: z.string().trim().min(1).max(100),
  guestEmail: z.string().trim().toLowerCase().email().max(254),
  adultConfirmed: z.literal(true)
}).strict();
const createStaff = create.extend({ channel: z.enum(['phone', 'walk_in']) });
const change = z.object({ quoteToken }).strict();
const cancel = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const cancelStaff = cancel.extend({ overrideDeadline: z.boolean().optional() });
const filters = z.object({
  reference: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['confirmed', 'cancelled', 'checked_in', 'checked_out', 'no_show']).optional(),
  from: day.optional(), to: day.optional()
}).strict().refine(f => !f.from || !f.to || f.from < f.to, 'to must be after from.');

function requireKey(req: ApiRequest, res: Response, next: NextFunction) {
  const key = req.get('Idempotency-Key');
  if (!key || !/^[!-~]{1,128}$/.test(key)) {
    return res.status(400).json({ message: 'Send an Idempotency-Key header of 1 to 128 visible characters.' });
  }
  req.idempotencyKey = key;
  next();
}

export { bookingParams, create, createStaff, change, cancel, cancelStaff, filters, requireKey };

export type BookingFilters = z.infer<typeof filters>;
export type ChangeBooking = z.infer<typeof change>;
export type CancelBooking = z.infer<typeof cancelStaff>;
export type StaffBooking = z.infer<typeof createStaff>;
export type GuestBooking = z.infer<typeof create>;
