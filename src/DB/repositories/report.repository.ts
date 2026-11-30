import pool from '../connectionDB';
import type { ReportRange, AuditFilters } from '../../modules/report/report.validation';

// Only elapsed nights count. A late arrival, early departure, or in-house
// guest must not earn revenue for every night on the original quote.
const stayedNights = `
  SELECT a.room_id, n.stay_date, n.price_minor
  FROM bookings b
  JOIN properties h ON h.id = b.property_id
  JOIN booking_nights n ON n.booking_id = b.id
  JOIN room_allocations a ON a.booking_id = b.id
  WHERE b.property_id = $1 AND b.status IN ('checked_in', 'checked_out')
    AND n.stay_date >= $2::date AND n.stay_date < $3::date
    AND n.stay_date >= (b.checked_in_at AT TIME ZONE h.timezone)::date
    AND n.stay_date < (COALESCE(b.checked_out_at, now()) AT TIME ZONE h.timezone)::date`;

export async function occupancy(propertyId: string, { from, to }: ReportRange) {
  const { rows } = await pool.query(`WITH stays AS (${stayedNights}),
    inventory AS (
      SELECT r.id, GREATEST(r.sell_from, $2::date) AS first_night,
             LEAST(COALESCE(r.sell_until, $3::date) + 1, $3::date) AS end_date
      FROM rooms r JOIN room_types t ON t.id = r.room_type_id
      WHERE r.property_id = $1 AND r.active AND t.active
    ), repairs AS (
      SELECT SUM(LEAST(a.end_date, i.end_date) - GREATEST(a.start_date, i.first_night)) AS nights
      FROM inventory i JOIN room_allocations a ON a.room_id = i.id
      WHERE a.kind = 'maintenance' AND a.active AND i.first_night < i.end_date
        AND a.start_date < i.end_date AND a.end_date > i.first_night
    ), totals AS (
      SELECT (SELECT count(*) FROM stays) AS occupied,
        COALESCE((SELECT SUM(GREATEST(0, end_date - first_night)) FROM inventory), 0)
        - COALESCE((SELECT nights FROM repairs), 0)
        -- A recorded stay still proves a room was in service if its settings changed later.
        + (SELECT count(*) FROM stays s WHERE NOT EXISTS (
            SELECT 1 FROM inventory i WHERE i.id = s.room_id
              AND s.stay_date >= i.first_night AND s.stay_date < i.end_date)) AS available
    )
    SELECT occupied::float8 AS "occupiedRoomNights", available::float8 AS "availableRoomNights",
      COALESCE(round(100.0 * occupied / NULLIF(available, 0), 2), 0)::float8 AS "occupancyPercentage"
    FROM totals`, [propertyId, from, to]);
  return rows[0];
}

export async function revenue(propertyId: string, { from, to }: ReportRange) {
  const { rows } = await pool.query(`WITH stays AS (${stayedNights}),
    period AS (
      SELECT $2::date::timestamp AT TIME ZONE timezone AS starts_at,
             $3::date::timestamp AT TIME ZONE timezone AS ends_at FROM properties WHERE id = $1
    ), totals AS (
      SELECT COALESCE((SELECT SUM(price_minor) FROM stays), 0) AS revenue,
        COALESCE((SELECT SUM(p.amount_minor) FROM payments p JOIN bookings b ON b.id = p.booking_id
          WHERE b.property_id = $1 AND p.status = 'paid'
            AND p.paid_at >= starts_at AND p.paid_at < ends_at), 0) AS collected,
        COALESCE((SELECT SUM(r.amount_minor) FROM refunds r JOIN payments p ON p.id = r.payment_id
          JOIN bookings b ON b.id = p.booking_id WHERE b.property_id = $1 AND r.status = 'completed'
            AND r.completed_at >= starts_at AND r.completed_at < ends_at), 0) AS refunded
      FROM period
    )
    SELECT revenue::float8 AS "roomRevenueMinor", collected::float8 AS "collectedMinor",
      refunded::float8 AS "refundedMinor", (collected - refunded)::float8 AS "netCollectedMinor"
    FROM totals`, [propertyId, from, to]);
  return { currency: 'EGP', ...rows[0] };
}

export async function auditEvents(propertyId: string, { from, to, limit, offset }: AuditFilters) {
  const { rows } = await pool.query(`
    SELECT e.id, e.property_id AS "propertyId", e.actor_id AS "actorId", e.action,
      e.target_type AS "targetType", e.target_id AS "targetId", e.changes, e.created_at AS "createdAt"
    FROM audit_events e JOIN properties h ON h.id = e.property_id
    WHERE e.property_id = $1
      AND ($2::date IS NULL OR e.created_at >= ($2::date::timestamp AT TIME ZONE h.timezone))
      AND ($3::date IS NULL OR e.created_at < ($3::date::timestamp AT TIME ZONE h.timezone))
    ORDER BY e.created_at DESC, e.id DESC LIMIT $4 OFFSET $5`, [propertyId, from, to, limit, offset]);
  return rows;
}
