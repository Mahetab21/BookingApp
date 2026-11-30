import type { CreateRoom, UpdateRoom } from '../../modules/room/room.validation';
import pool from '../connectionDB';
import { transaction } from './booking.repository';
import { lockRoom, pendingCleaning } from './operations.repository';
import { ApiError } from '../../utils/apiError';
import type { PoolClient } from 'pg';

type Room = Omit<Required<CreateRoom>, 'sellUntil'> & { id: string; propertyId: string; sellUntil: string | null };

const fields = `id, property_id AS "propertyId", room_type_id AS "roomTypeId", number,
  housekeeping_status AS "housekeepingStatus", to_char(sell_from, 'YYYY-MM-DD') AS "sellFrom",
  to_char(sell_until, 'YYYY-MM-DD') AS "sellUntil", active`;

async function create(propertyId: string, data: CreateRoom) {
  const { roomTypeId, number, housekeepingStatus = 'clean', sellFrom, sellUntil, active = true } = data;
  const { rows } = await pool.query<Room>(
    `INSERT INTO rooms (property_id, room_type_id, number, housekeeping_status, sell_from, sell_until, active)
     SELECT p.id, $2, $3, $4, COALESCE($5::date, (now() AT TIME ZONE p.timezone)::date), $6::date, $7::boolean
     FROM properties p WHERE p.id = $1 RETURNING ${fields}`,
    [propertyId, roomTypeId, number, housekeepingStatus, sellFrom, sellUntil, active]
  );
  return rows.at(0);
}

async function list(propertyId: string) {
  const { rows } = await pool.query<Room>(`SELECT ${fields} FROM rooms WHERE property_id = $1 ORDER BY number, id`, [propertyId]);
  return rows;
}

async function update(propertyId: string, roomId: string, data: UpdateRoom) {
  if (data.housekeepingStatus === 'clean') {
    return transaction(async client => {
      if (!await lockRoom(client, propertyId, roomId)) return undefined;
      if (await pendingCleaning(client, roomId)) throw new ApiError(409, 'CLEANING_PENDING', 'Complete the pending cleaning task first.');
      return updateFields(client, propertyId, roomId, data);
    });
  }
  return updateFields(pool, propertyId, roomId, data);
}

async function updateFields(client: Pick<PoolClient, 'query'>, propertyId: string, roomId: string, data: UpdateRoom) {
  const { roomTypeId, number, housekeepingStatus, sellFrom, sellUntil, active } = data;
  const { rows } = await client.query<Room>(
    `UPDATE rooms SET room_type_id = COALESCE($3, room_type_id), number = COALESCE($4, number),
       housekeeping_status = COALESCE($5, housekeeping_status), sell_from = COALESCE($6, sell_from),
       sell_until = CASE WHEN $7 THEN $8::date ELSE sell_until END, active = COALESCE($9, active)
     WHERE property_id = $1 AND id = $2 RETURNING ${fields}`,
    [propertyId, roomId, roomTypeId, number, housekeepingStatus, sellFrom, sellUntil !== undefined, sellUntil, active]
  );
  return rows.at(0);
}

export { create, list, update };
