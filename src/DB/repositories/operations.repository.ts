import type { PoolClient } from 'pg';
import type { MaintenanceInput } from '../../modules/operations/operations.validation';
import pool from '../connectionDB';

interface RoomState { today: string; housekeepingStatus: 'clean' | 'dirty' }
interface Task {
  id: string; propertyId: string; roomId: string; bookingId: string; status: 'pending' | 'completed';
  createdAt: Date; completedAt: Date | null; completedBy: string | null;
}
const taskFields = `id, property_id AS "propertyId", room_id AS "roomId", booking_id AS "bookingId",
  status, created_at AS "createdAt", completed_at AS "completedAt", completed_by AS "completedBy"`;
const blockFields = `id, property_id AS "propertyId", room_id AS "roomId", kind, reason,
  to_char(start_date,'YYYY-MM-DD') AS "startDate", to_char(end_date,'YYYY-MM-DD') AS "endDate", active`;

async function lockRoom(client: PoolClient, propertyId: string, roomId: string) {
  const { rows } = await client.query<RoomState>(`SELECT r.housekeeping_status AS "housekeepingStatus",
    to_char(now() AT TIME ZONE p.timezone,'YYYY-MM-DD') AS today
    FROM rooms r JOIN properties p ON p.id = r.property_id
    WHERE r.property_id = $1 AND r.id = $2 FOR NO KEY UPDATE OF r`, [propertyId, roomId]);
  return rows.at(0);
}

async function occupied(client: PoolClient, roomId: string) {
  const result = await client.query(`SELECT 1 FROM room_allocations a JOIN bookings b ON b.id = a.booking_id
    WHERE a.room_id = $1 AND b.status = 'checked_in' LIMIT 1`, [roomId]);
  return result.rows.length > 0;
}

async function pendingCleaning(client: PoolClient, roomId: string) {
  const result = await client.query("SELECT 1 FROM housekeeping_tasks WHERE room_id = $1 AND status = 'pending'", [roomId]);
  return result.rows.length > 0;
}

async function taskForBooking(client: PoolClient, bookingId: string) {
  const { rows } = await client.query<Task>(`SELECT ${taskFields} FROM housekeeping_tasks WHERE booking_id = $1`, [bookingId]);
  return rows.at(0);
}

async function createTask(client: PoolClient, propertyId: string, roomId: string, bookingId: string) {
  const { rows } = await client.query<Task>(`INSERT INTO housekeeping_tasks(property_id, room_id, booking_id)
    VALUES ($1,$2,$3) RETURNING ${taskFields}`, [propertyId, roomId, bookingId]);
  return rows[0];
}

async function listTasks(propertyId: string) {
  const { rows } = await pool.query<Task & { roomNumber: string }>(`SELECT t.*, r.number AS "roomNumber"
    FROM (SELECT ${taskFields} FROM housekeeping_tasks WHERE property_id = $1) t
    JOIN rooms r ON r.id = t."roomId" ORDER BY (t.status = 'pending') DESC, t."createdAt", t.id`, [propertyId]);
  return rows;
}

async function finishTask(client: PoolClient, propertyId: string, taskId: string, actorId: string) {
  const { rows } = await client.query<Task>(`SELECT ${taskFields} FROM housekeeping_tasks
    WHERE property_id = $1 AND id = $2 FOR UPDATE`, [propertyId, taskId]);
  const task = rows.at(0);
  if (!task || task.status === 'completed') return task;
  await client.query("UPDATE rooms SET housekeeping_status = 'clean' WHERE id = $1", [task.roomId]);
  const result = await client.query<Task>(`UPDATE housekeeping_tasks SET status = 'completed', completed_at = now(),
    completed_by = $2 WHERE id = $1 RETURNING ${taskFields}`, [taskId, actorId]);
  return result.rows[0];
}

async function listMaintenance(propertyId: string) {
  const { rows } = await pool.query(`SELECT blocks.*, r.number AS "roomNumber" FROM
    (SELECT ${blockFields} FROM room_allocations WHERE property_id = $1 AND kind = 'maintenance' AND active
       AND end_date > (SELECT (now() AT TIME ZONE timezone)::date FROM properties WHERE id = $1)) blocks
    JOIN rooms r ON r.id = blocks."roomId" ORDER BY blocks."startDate", r.number, blocks.id`, [propertyId]);
  return rows;
}

async function insertBlock(client: PoolClient, propertyId: string, data: MaintenanceInput) {
  const { rows } = await client.query(`INSERT INTO room_allocations(property_id, room_id, kind, start_date, end_date, reason)
    VALUES ($1,$2,'maintenance',$3,$4,$5) RETURNING ${blockFields}`,
    [propertyId, data.roomId, data.startDate, data.endDate, data.reason]);
  return rows[0];
}

async function releaseBlock(propertyId: string, blockId: string) {
  // Keep elapsed repair nights on the calendar. A wholly future block can simply be deactivated.
  const { rowCount } = await pool.query(`WITH hotel AS (SELECT (now() AT TIME ZONE timezone)::date AS today
    FROM properties WHERE id = $1)
    UPDATE room_allocations a SET
      active = a.active AND a.start_date < hotel.today,
      end_date = CASE WHEN a.start_date < hotel.today THEN LEAST(a.end_date, hotel.today) ELSE a.end_date END
    FROM hotel WHERE a.property_id = $1 AND a.id = $2 AND a.kind = 'maintenance'`, [propertyId, blockId]);
  return rowCount === 1;
}

export { lockRoom, occupied, pendingCleaning, taskForBooking, createTask, listTasks, finishTask,
  listMaintenance, insertBlock, releaseBlock };
