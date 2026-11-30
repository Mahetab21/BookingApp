import type { Response } from 'express';
import type { ApiRequest } from '../../types/http';
import type { MaintenanceInput } from './operations.validation';
import * as bookings from '../../DB/repositories/booking.repository';
import * as ops from '../../DB/repositories/operations.repository';
import { expireAttempts, ledger } from '../../DB/repositories/payment.repository';
import { isDatabaseError } from '../../DB/isDatabaseError';
import { ApiError } from '../../utils/apiError';

type StayStatus = 'checked_in' | 'checked_out' | 'no_show';

async function changeStatus(req: ApiRequest, next: StayStatus) {
  const { propertyId, bookingId } = req.params;
  const ctx = { propertyId, actorId: req.user!.id };
  return bookings.transaction(async client => {
    const booking = await bookings.findBooking(client, ctx, bookingId, true);
    if (!booking) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    if (booking.status === next) {
      const task = next === 'checked_out' ? await ops.taskForBooking(client, bookingId) : undefined;
      return { booking, task };
    }
    const required = next === 'checked_out' ? 'checked_in' : 'confirmed';
    if (booking.status !== required) throw new ApiError(409, 'INVALID_BOOKING_STATUS', 'This operation requires a ' + required + ' booking.');

    const room = await ops.lockRoom(client, propertyId, booking.roomId);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
    let task;
    switch (next) {
      case 'checked_in':
        if (room.today < booking.checkIn || room.today >= booking.checkOut) {
          throw new ApiError(409, 'OUTSIDE_STAY', 'Check in during the booked stay.');
        }
        if (await ops.occupied(client, booking.roomId)) throw new ApiError(409, 'ROOM_OCCUPIED', 'The previous guest has not checked out.');
        if (room.housekeepingStatus !== 'clean' || await ops.pendingCleaning(client, booking.roomId)) {
          throw new ApiError(409, 'ROOM_NOT_CLEAN', 'The room must be cleaned before check-in.');
        }
        await client.query("UPDATE bookings SET status = 'checked_in', checked_in_at = now() WHERE id = $1", [bookingId]);
        break;
      case 'checked_out':
        if ((await ledger(client, booking)).balanceMinor > 0) {
          throw new ApiError(409, 'BALANCE_DUE', 'Collect the outstanding balance before checkout.');
        }
        await client.query("UPDATE bookings SET status = 'checked_out', checked_out_at = now() WHERE id = $1", [bookingId]);
        // Keep elapsed room nights on the calendar and release unslept nights after an early departure.
        await client.query(`UPDATE room_allocations SET active = start_date < $2::date,
          end_date = CASE WHEN start_date < $2::date THEN LEAST(end_date, $2::date) ELSE end_date END
          WHERE booking_id = $1`, [bookingId, room.today]);
        await client.query("UPDATE rooms SET housekeeping_status = 'dirty' WHERE id = $1", [booking.roomId]);
        task = await ops.createTask(client, propertyId, booking.roomId, bookingId);
        break;
      case 'no_show':
        if (room.today <= booking.checkIn) throw new ApiError(409, 'ARRIVAL_NOT_MISSED', 'The local arrival day has not ended.');
        await client.query("UPDATE bookings SET status = 'no_show' WHERE id = $1", [bookingId]);
        await expireAttempts(client, bookingId);
        await client.query('UPDATE room_allocations SET active = false WHERE booking_id = $1', [bookingId]);
        break;
    }
    await bookings.audit(client, booking, ctx.actorId, 'booking.' + next,
      { before: booking.status, after: next, roomId: booking.roomId });
    return { booking: await bookings.findBooking(client, ctx, bookingId), task };
  });
}

export async function checkIn(req: ApiRequest, res: Response) { res.json(await changeStatus(req, 'checked_in')); }
export async function checkOut(req: ApiRequest, res: Response) { res.json(await changeStatus(req, 'checked_out')); }
export async function noShow(req: ApiRequest, res: Response) { res.json(await changeStatus(req, 'no_show')); }

export async function today(req: ApiRequest, res: Response) {
  res.json(await bookings.today(req.params.propertyId));
}

export async function listTasks(req: ApiRequest, res: Response) {
  res.json({ tasks: await ops.listTasks(req.params.propertyId) });
}

export async function completeTask(req: ApiRequest, res: Response) {
  const { propertyId, taskId } = req.params;
  const task = await bookings.transaction(client => ops.finishTask(client, propertyId, taskId, req.user!.id));
  if (!task) throw new ApiError(404, 'TASK_NOT_FOUND', 'Cleaning task not found.');
  res.json({ task });
}

export async function listMaintenance(req: ApiRequest, res: Response) {
  res.json({ blocks: await ops.listMaintenance(req.params.propertyId) });
}

export async function blockRoom(req: ApiRequest<MaintenanceInput>, res: Response) {
  const { propertyId } = req.params;
  const data = req.body;
  const block = await bookings.transaction(async client => {
    const room = await ops.lockRoom(client, propertyId, data.roomId);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found at this hotel.');
    if (data.endDate <= room.today) throw new ApiError(400, 'PAST_MAINTENANCE', 'Choose a repair period that still has remaining nights.');
    if (data.startDate <= room.today && await ops.occupied(client, data.roomId)) {
      throw new ApiError(409, 'ROOM_OCCUPIED', 'An occupied room cannot be taken out of service today.');
    }
    try {
      return await ops.insertBlock(client, propertyId, data);
    } catch (error) {
      if (isDatabaseError(error) && error.constraint === 'allocation_no_overlap') {
        throw new ApiError(409, 'ROOM_UNAVAILABLE', 'The repair dates overlap a booking or another repair.');
      }
      throw error;
    }
  });
  res.status(201).json({ block });
}

export async function releaseBlock(req: ApiRequest, res: Response) {
  if (!await ops.releaseBlock(req.params.propertyId, req.params.blockId)) {
    throw new ApiError(404, 'BLOCK_NOT_FOUND', 'Maintenance block not found.');
  }
  res.sendStatus(204);
}
