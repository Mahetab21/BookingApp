import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../../types/http';
import type { PoolClient } from 'pg';
import { isDatabaseError } from '../../DB/isDatabaseError';
import type { QuoteInput, RateRange } from '../availability/availability.validation';
import type { BookingFilters, ChangeBooking, CancelBooking } from './booking.validation';
import type { Booking, BookingContext, BookingInput } from './booking.types';
import type { SignedQuote } from '../../utils/quoteToken';
import { createHash, randomUUID } from 'node:crypto';
import pool from '../../DB/connectionDB';
import * as bookings from '../../DB/repositories/booking.repository';
import { expireAttempts, refundExcess } from '../../DB/repositories/payment.repository';
import { bookingMail, enqueue, scheduleStayEmails } from '../payment/outbox';
import * as inventory from '../../DB/repositories/availability.repository';
import * as assignments from '../../DB/repositories/staffAssignment.repository';
import { verifyQuote } from '../../utils/quoteToken';
import { ApiError as BookingError } from '../../utils/apiError';

function requireBooking<T extends Booking>(booking: T | undefined): T {
  if (!booking) throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  return booking;
}

function confirmed(booking: Booking) {
  if (booking.status !== 'confirmed') {
    throw new BookingError(409, 'BOOKING_NOT_CONFIRMED', 'Only a confirmed booking can be changed.');
  }
}

function checkStay(booking: Booking, stay: QuoteInput) {
  if (booking.propertyId !== stay.propertyId || booking.roomTypeId !== stay.roomTypeId ||
      booking.guestCount !== stay.guestCount) {
    throw new BookingError(400, 'QUOTE_MISMATCH', 'Keep the original hotel, room type and guest count when changing dates.');
  }
}

async function authorizeChangeQuote(req: ApiRequest<QuoteInput>, res: Response, next: NextFunction) {
  const stay = req.body;
  if (!stay.bookingId) return next();
  let booking = await bookings.findBooking(pool, { actorId: req.user!.id }, stay.bookingId);
  if (!booking) {
    const role = await assignments.getRole(stay.propertyId, req.user!.id);
    if (role === 'manager' || role === 'receptionist') {
      booking = await bookings.findBooking(pool, { actorId: req.user!.id, propertyId: stay.propertyId }, stay.bookingId);
    }
  }
  const original = requireBooking(booking);
  confirmed(original);
  checkStay(original, stay);
  next();
}

function context(req: ApiRequest): BookingContext {
  return { actorId: req.user!.id, propertyId: req.params.propertyId?.toLowerCase() };
}

function readQuote(token: string, propertyId?: string, bookingId?: string) {
  let stay;
  try {
    stay = verifyQuote(token);
  } catch (error) {
    if (!(error instanceof Error) || (error.name !== 'TokenExpiredError' && error.name !== 'JsonWebTokenError')) throw error;
    throw new BookingError(400, 'INVALID_QUOTE', 'Request a fresh signed quote.');
  }
  stay.propertyId = stay.propertyId.toLowerCase();
  stay.roomTypeId = stay.roomTypeId.toLowerCase();
  if (stay.bookingId !== bookingId || (propertyId && stay.propertyId !== propertyId)) {
    throw new BookingError(400, 'QUOTE_MISMATCH', 'The quote does not match this operation or hotel.');
  }
  return stay;
}

async function withKey(req: ApiRequest, operation: string, status: number, work: (client: PoolClient) => Promise<object>) {
  const { actorId, propertyId } = context(req);
  const key = req.idempotencyKey;
  const hash = createHash('sha256').update(JSON.stringify([propertyId, req.params.bookingId, req.body])).digest('hex');
  const identity = [actorId, operation, key];
  return bookings.transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify(identity)]);
    const { rows } = await client.query<{ request_hash: string; status: number; body: object }>(
      `SELECT request_hash, http_status AS status, response_body AS body
      FROM idempotency_keys WHERE actor_id = $1 AND operation = $2 AND key = $3 AND expires_at > now()`, identity);
    if (rows.length) {
      if (rows[0].request_hash !== hash) throw new BookingError(409, 'KEY_REUSED', 'Use a new key for a different request.');
      return rows[0];
    }
    // A domain rejection is also a result of this key. Roll back any partial
    // booking changes before recording it. Unexpected errors remain retryable.
    await client.query('SAVEPOINT booking_write');
    let body;
    try {
      body = await work(client);
    } catch (error) {
      const rejection = asBookingError(error);
      if (!rejection) throw error;
      await client.query('ROLLBACK TO SAVEPOINT booking_write');
      status = rejection.status;
      body = { code: rejection.code, message: rejection.message };
    }
    await client.query(`INSERT INTO idempotency_keys (actor_id, operation, key, request_hash, http_status, response_body, expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,now() + interval '24 hours')
      ON CONFLICT (actor_id, operation, key) DO UPDATE SET request_hash = EXCLUDED.request_hash,
        http_status = EXCLUDED.http_status, response_body = EXCLUDED.response_body, expires_at = EXCLUDED.expires_at`,
    [...identity, hash, status, body]);
    return { status, body };
  });
}

function snapshot(booking: Booking) {
  const { roomId, checkIn, checkOut, totalMinor, status } = booking;
  return { roomId, checkIn, checkOut, totalMinor, status };
}

async function reserve(client: PoolClient, stay: SignedQuote) {
  const room = await inventory.reserveCandidate(client, stay);
  if (!room) throw new BookingError(409, 'SOLD_OUT', 'No room is available for the whole stay.');
  return room;
}

async function createBooking(req: ApiRequest<BookingInput>, res: Response) {
  const ctx = context(req);
  const result = await withKey(req, 'create', 201, async client => {
    const stay = readQuote(req.body.quoteToken, ctx.propertyId);
    const room = await reserve(client, stay);
    const reference = 'BK-' + randomUUID().toUpperCase();
    const id = await bookings.insertBooking(client, ctx, req.body, stay, room, reference);
    await bookings.saveNights(client, id, stay);
    const booking = requireBooking(await bookings.details(client, ctx, id));
    await bookings.audit(client, booking, ctx.actorId, 'booking.created', { after: snapshot(booking) });
    await scheduleStayEmails(client, booking, true);
    return { booking };
  });
  res.status(result.status).json(result.body);
}

async function reschedule(req: ApiRequest<ChangeBooking>, res: Response) {
  const ctx = context(req);
  const id = req.params.bookingId;
  const result = await withKey(req, 'reschedule', 200, async client => {
    const before = requireBooking(await bookings.findBooking(client, ctx, id, true));
    confirmed(before);
    const stay = readQuote(req.body.quoteToken, ctx.propertyId, id);
    checkStay(before, stay);
    const room = await reserve(client, stay);
    await bookings.moveBooking(client, id, stay, room);
    await bookings.saveNights(client, id, stay);
    const booking = requireBooking(await bookings.details(client, ctx, id));
    await bookings.audit(client, booking, ctx.actorId, 'booking.rescheduled', { before: snapshot(before), after: snapshot(booking) });
    if (before.totalMinor !== booking.totalMinor) {
      await expireAttempts(client, id);
      await refundExcess(client, booking, booking.totalMinor);
    }
    await scheduleStayEmails(client, booking, false);
    return { booking };
  });
  res.status(result.status).json(result.body);
}

async function cancel(req: ApiRequest<CancelBooking>, res: Response) {
  const ctx = context(req);
  const id = req.params.bookingId;
  const result = await bookings.transaction(async client => {
    const booking = requireBooking(await bookings.findBooking(client, ctx, id, true));
    confirmed(booking);
    const override = req.body.overrideDeadline === true;
    if (override && req.hotelRole !== 'manager') throw new BookingError(403, 'MANAGER_REQUIRED', 'Only a hotel manager can override the deadline.');
    if (Date.now() > booking.cancelBy.getTime() && !override) {
      throw new BookingError(409, 'CANCELLATION_DEADLINE', 'The free cancellation deadline has passed.');
    }
    await client.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [id]);
    await client.query('UPDATE room_allocations SET active = false, reason = $2 WHERE booking_id = $1', [id, req.body.reason]);
    await bookings.audit(client, booking, ctx.actorId, 'booking.cancelled', { reason: req.body.reason, overrideDeadline: override });
    await expireAttempts(client, id);
    await refundExcess(client, booking, 0);
    await enqueue(client, 'cancellation', 'cancellation/' + id,
      bookingMail(booking, 'Booking cancelled', 'Your stay from ' + booking.checkIn + ' to ' + booking.checkOut + ' has been cancelled.'));
    return bookings.details(client, ctx, id);
  });
  res.json({ booking: result });
}

async function detail(req: ApiRequest, res: Response) {
  res.json({ booking: requireBooking(await bookings.details(pool, context(req), req.params.bookingId)) });
}

async function list(req: ApiRequest<unknown, BookingFilters>, res: Response) {
  res.json({ bookings: await bookings.list(context(req), req.params.propertyId ? req.query : {}) });
}

async function calendar(req: ApiRequest<unknown, RateRange>, res: Response) {
  res.json({ rooms: await bookings.calendar(req.params.propertyId, req.query) });
}

function asBookingError(error: unknown) {
  if (isDatabaseError(error) && error.constraint === 'allocation_no_overlap') return new BookingError(409, 'SOLD_OUT', 'Room already allocated.');
  if (error instanceof BookingError) return error;
}

function bookingError(error: unknown, req: ApiRequest, res: Response, next: NextFunction) {
  const rejection = asBookingError(error);
  if (!rejection) return next(error);
  res.status(rejection.status).json({ code: rejection.code, message: rejection.message });
}

export { authorizeChangeQuote, createBooking, reschedule, cancel, detail, list, calendar, bookingError };
