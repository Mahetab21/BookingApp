import type { PoolClient } from 'pg';
import type { SignedQuote } from '../../utils/quoteToken';
import type { Booking, BookingContext, BookingDetail, BookingInput, RoomCandidate } from '../../modules/booking/booking.types';
import type { BookingFilters } from '../../modules/booking/booking.validation';
import type { RateRange } from '../../modules/availability/availability.validation';
import pool from '../connectionDB';

type Reader = Pick<PoolClient, 'query'>;
interface CalendarRoom {
  roomId: string; roomNumber: string; roomTypeId: string;
  allocations: Array<{
    kind: 'booking' | 'maintenance'; bookingId: string | null; reference: string | null;
    status: Booking['status'] | null; guestName: string | null; checkIn: string; checkOut: string;
  }>;
}

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const bookingSelect = `
  SELECT b.id, b.reference, b.property_id AS "propertyId", b.user_id AS "userId",
         b.room_type_id AS "roomTypeId", b.guest_name AS "guestName", b.guest_email AS "guestEmail",
         b.guest_count AS "guestCount", b.channel, b.status, b.currency, b.total_minor::float8 AS "totalMinor",
         b.cancel_by AS "cancelBy", b.created_at AS "createdAt", r.id AS "roomId", r.number AS "roomNumber",
         b.checked_in_at AS "checkedInAt", b.checked_out_at AS "checkedOutAt",
         to_char(a.start_date, 'YYYY-MM-DD') AS "checkIn",
         to_char(CASE WHEN b.status = 'checked_out' THEN COALESCE(
           (SELECT max(n.stay_date) + 1 FROM booking_nights n WHERE n.booking_id = b.id), a.end_date)
           ELSE a.end_date END, 'YYYY-MM-DD') AS "checkOut"
  FROM bookings b JOIN room_allocations a ON a.booking_id = b.id JOIN rooms r ON r.id = a.room_id`;

// A guest query always uses the authenticated user. Staff queries are scoped
// to the property whose assignment was checked by the router.
function scope({ actorId, propertyId }: BookingContext) {
  return propertyId ? ['b.property_id', propertyId] : ['b.user_id', actorId];
}

async function findBooking(client: Reader, context: BookingContext, bookingId: string, lock = false) {
  const [field, value] = scope(context);
  if (lock) {
    await client.query(`SELECT b.id FROM bookings b WHERE b.id = $1 AND ${field} = $2 FOR UPDATE`,
      [bookingId, value]);
  }
  const { rows } = await client.query<Booking>(
    `${bookingSelect} WHERE b.id = $1 AND ${field} = $2`,
    [bookingId, value]);
  return rows.at(0);
}

async function details(client: Reader, context: BookingContext, bookingId: string) {
  const [field, value] = scope(context);
  const { rows } = await client.query<BookingDetail>(`
    WITH detail AS (${bookingSelect} WHERE b.id = $1 AND ${field} = $2)
    SELECT detail.*, (SELECT json_agg(json_build_object('stayDate', to_char(n.stay_date, 'YYYY-MM-DD'),
      'priceMinor', n.price_minor) ORDER BY n.stay_date) FROM booking_nights n WHERE n.booking_id = detail.id) AS nights
    FROM detail`, [bookingId, value]);
  return rows.at(0);
}

async function list(context: BookingContext, filters: BookingFilters) {
  const [field, value] = scope(context);
  const { rows } = await pool.query<Booking>(`
    ${bookingSelect} WHERE ${field} = $1 AND ($2::text IS NULL OR b.reference = upper($2))
    AND ($3::text IS NULL OR b.status = $3)
    AND ($4::date IS NULL OR a.end_date > $4) AND ($5::date IS NULL OR a.start_date < $5)
    ORDER BY b.created_at DESC, b.id`, [value, filters.reference, filters.status, filters.from, filters.to]);
  return rows;
}

async function today(propertyId: string) {
  const { rows } = await pool.query(`
    WITH hotel AS (SELECT timezone, (now() AT TIME ZONE timezone)::date AS day FROM properties WHERE id = $1),
    stays AS (
      SELECT s.*, h.day = COALESCE((s."checkedInAt" AT TIME ZONE h.timezone)::date, s."checkIn"::date) AS arrival,
        h.day = COALESCE((s."checkedOutAt" AT TIME ZONE h.timezone)::date, s."checkOut"::date) AS departure
      FROM (${bookingSelect} WHERE b.property_id = $1 AND b.status IN ('confirmed','checked_in','checked_out')) s
      CROSS JOIN hotel h
    ), desk AS (
      SELECT to_jsonb(s) - 'arrival' - 'departure' AS booking, s.* FROM stays s
      WHERE arrival OR departure OR status = 'checked_in'
    )
    SELECT to_char(h.day,'YYYY-MM-DD') AS date,
      COALESCE(jsonb_agg(d.booking ORDER BY d."roomNumber",d.id) FILTER (WHERE d.arrival), '[]') AS arrivals,
      COALESCE(jsonb_agg(d.booking ORDER BY d."roomNumber",d.id) FILTER (WHERE d.departure), '[]') AS departures,
      COALESCE(jsonb_agg(d.booking ORDER BY d."roomNumber",d.id) FILTER (WHERE d.status = 'checked_in'), '[]') AS "inHouse"
    FROM hotel h LEFT JOIN desk d ON true GROUP BY h.day`, [propertyId]);
  return rows[0];
}

async function calendar(propertyId: string, { from, to }: RateRange) {
  const { rows } = await pool.query<CalendarRoom>(`
    SELECT r.id AS "roomId", r.number AS "roomNumber", r.room_type_id AS "roomTypeId",
      COALESCE(json_agg(json_build_object('kind', a.kind, 'bookingId', b.id, 'reference', b.reference,
        'status', b.status, 'guestName', b.guest_name, 'checkIn', to_char(a.start_date,'YYYY-MM-DD'),
        'checkOut', to_char(a.end_date,'YYYY-MM-DD')) ORDER BY a.start_date)
        FILTER (WHERE a.id IS NOT NULL), '[]') AS allocations
    FROM rooms r LEFT JOIN room_allocations a ON a.room_id = r.id AND a.active
      AND a.start_date < $3::date AND a.end_date > $2::date
    LEFT JOIN bookings b ON b.id = a.booking_id WHERE r.property_id = $1
    GROUP BY r.id ORDER BY r.number, r.id`, [propertyId, from, to]);
  return rows;
}

async function insertBooking(client: PoolClient, { actorId, propertyId }: BookingContext, data: BookingInput,
  stay: SignedQuote, room: RoomCandidate, reference: string) {
  const { rows } = await client.query<{ id: string }>(`
    INSERT INTO bookings (reference, property_id, room_type_id, user_id, guest_name, guest_email,
      guest_count, channel, total_minor, cancel_by, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [reference, stay.propertyId, stay.roomTypeId, propertyId ? null : actorId, data.guestName,
      data.guestEmail, stay.guestCount, data.channel || 'online', stay.totalMinor, room.cancelBy, actorId]);
  const id = rows[0].id;
  await client.query(`INSERT INTO room_allocations (property_id, room_id, booking_id, kind, start_date, end_date)
    VALUES ($1,$2,$3,'booking',$4,$5)`, [stay.propertyId, room.id, id, stay.checkIn, stay.checkOut]);
  return id;
}

async function moveBooking(client: PoolClient, id: string, stay: SignedQuote, room: RoomCandidate) {
  await client.query(`UPDATE room_allocations SET room_id = $2, start_date = $3, end_date = $4
    WHERE booking_id = $1`, [id, room.id, stay.checkIn, stay.checkOut]);
  await client.query('UPDATE bookings SET total_minor = $2, cancel_by = $3 WHERE id = $1',
    [id, stay.totalMinor, room.cancelBy]);
  await client.query('DELETE FROM booking_nights WHERE booking_id = $1', [id]);
}

async function saveNights(client: PoolClient, id: string, stay: SignedQuote) {
  await client.query(`INSERT INTO booking_nights (booking_id, stay_date, price_minor)
    SELECT $1, $2::date + (i - 1)::int, price FROM unnest($3::int[]) WITH ORDINALITY AS n(price, i)`,
    [id, stay.checkIn, stay.nightlyPrices]);
}

async function audit(client: PoolClient, booking: Booking, actorId: string, action: string, changes: object) {
  await client.query(`INSERT INTO audit_events (property_id, actor_id, action, target_type, target_id, changes)
    VALUES ($1,$2,$3,'booking',$4,$5)`, [booking.propertyId, actorId, action, booking.id, changes]);
}

export { transaction, findBooking, details, list, today, calendar, insertBooking, moveBooking, saveNights, audit };
