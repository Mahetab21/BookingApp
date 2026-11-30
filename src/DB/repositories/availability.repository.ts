import type { PoolClient } from 'pg';
import type { AvailabilitySearch, QuoteInput, RateRange, RateParams } from '../../modules/availability/availability.validation';
import type { RoomCandidate, Night } from '../../modules/booking/booking.types';
import pool from '../connectionDB';

type InventoryCriteria = AvailabilitySearch & Partial<Pick<QuoteInput, 'roomTypeId' | 'bookingId'>>;
type NightlyPrice = Night & { isOverride: boolean };
interface AvailableType {
  propertyId: string; propertyName: string; city: string;
  roomTypeId: string; roomTypeName: string; capacity: number; basePriceMinor: number; availableRooms: number;
}

// sell_until is the last sellable night. Allocation end dates are checkout dates.
const inventory = `
  FROM properties p
  JOIN room_types t ON t.property_id = p.id
  JOIN rooms r ON r.room_type_id = t.id AND r.property_id = p.id
  WHERE p.published AND t.active AND r.active AND t.capacity >= $3
    AND r.sell_from <= $1::date AND (r.sell_until IS NULL OR r.sell_until >= $2::date - 1)
    AND ($4::uuid IS NULL OR p.id = $4)
    AND ($5::text IS NULL OR lower(p.city) = lower($5))
    AND ($6::uuid IS NULL OR t.id = $6)
    AND NOT EXISTS (
      SELECT 1 FROM room_allocations a WHERE a.room_id = r.id AND a.active
        AND a.start_date < $2::date AND a.end_date > $1::date
        AND ($7::uuid IS NULL OR a.booking_id IS DISTINCT FROM $7)
    )`;

const availableTypes = `
  SELECT p.id AS "propertyId", p.name AS "propertyName", p.city,
         t.id AS "roomTypeId", t.name AS "roomTypeName", t.capacity,
         t.base_price_minor AS "basePriceMinor", count(*)::int AS "availableRooms"
  ${inventory} GROUP BY p.id, t.id`;

function criteria({ checkIn, checkOut, guestCount, propertyId, city, roomTypeId, bookingId }: InventoryCriteria) {
  return [checkIn, checkOut, guestCount, propertyId, city, roomTypeId, bookingId];
}

async function reserveCandidate(client: PoolClient, stay: QuoteInput) {
  // Sequence writers of this room type. The next statement sees the preceding
  // writer's commit, even when both requests originally saw the same last room.
  await client.query('SELECT id FROM room_types WHERE id = $1 FOR NO KEY UPDATE', [stay.roomTypeId]);
  const { rows } = await client.query<RoomCandidate>(`
    SELECT r.id, (($1::date + p.check_in_time) AT TIME ZONE p.timezone) - interval '24 hours' AS "cancelBy"
    ${inventory} AND $1::date >= (now() AT TIME ZONE p.timezone)::date
    ORDER BY r.number, r.id LIMIT 1 FOR SHARE OF p, r`, criteria(stay));
  return rows.at(0);
}

async function search(data: AvailabilitySearch) {
  const { rows } = await pool.query<AvailableType>(availableTypes + ' ORDER BY p.name, p.id, t.name, t.id', criteria(data));
  return rows;
}

// Integer offsets keep calendar dates independent of timezone and DST.
const rateCalendar = `
  SELECT to_char($1::date + d.offset_days, 'YYYY-MM-DD') AS "stayDate",
         COALESCE(n.price_minor, t."basePriceMinor") AS "priceMinor",
         (n.price_minor IS NOT NULL) AS "isOverride"
  FROM target t
  CROSS JOIN generate_series(0, ($2::date - $1::date) - 1) AS d(offset_days)
  LEFT JOIN nightly_rates n ON n.room_type_id = t."roomTypeId" AND n.stay_date = $1::date + d.offset_days
  ORDER BY d.offset_days`;

async function quoteNights(data: QuoteInput) {
  const { rows } = await pool.query<NightlyPrice>(`WITH target AS (${availableTypes}) ${rateCalendar}`, criteria(data));
  return rows;
}

async function listRates(propertyId: string, typeId: string, { from, to }: RateRange) {
  const { rows } = await pool.query<NightlyPrice>(
    `WITH target AS (
       SELECT id AS "roomTypeId", base_price_minor AS "basePriceMinor" FROM room_types
       WHERE property_id = $3 AND id = $4
     ) ${rateCalendar}`, [from, to, propertyId, typeId]
  );
  return rows;
}

async function setRate({ propertyId, typeId, date }: RateParams, priceMinor: number) {
  const { rows } = await pool.query<Night>(
    `INSERT INTO nightly_rates (room_type_id, stay_date, price_minor)
     SELECT id, $3::date, $4::int FROM room_types WHERE property_id = $1 AND id = $2
     ON CONFLICT (room_type_id, stay_date) DO UPDATE SET price_minor = EXCLUDED.price_minor
     RETURNING to_char(stay_date, 'YYYY-MM-DD') AS "stayDate", price_minor AS "priceMinor"`,
    [propertyId, typeId, date, priceMinor]
  );
  return rows.at(0);
}

async function removeRate({ propertyId, typeId, date }: RateParams) {
  const { rowCount } = await pool.query(
    `WITH target AS (SELECT id FROM room_types WHERE property_id = $1 AND id = $2),
       removed AS (DELETE FROM nightly_rates USING target
                   WHERE room_type_id = target.id AND stay_date = $3::date)
     SELECT id FROM target`, [propertyId, typeId, date]
  );
  return (rowCount ?? 0) > 0;
}

export { search, quoteNights, listRates, setRate, removeRate, reserveCandidate };
