import type { CreateProperty, UpdateProperty, StaffAssignmentInput } from '../../modules/property/property.validation';
import type { RoomType } from './roomType.repository';
import pool from '../connectionDB';

type Property = CreateProperty & { id: string; published: boolean };

const fields = `p.id, p.slug, p.name, p.city, p.address, p.timezone,
  to_char(p.check_in_time, 'HH24:MI') AS "checkInTime",
  to_char(p.check_out_time, 'HH24:MI') AS "checkOutTime", p.published`;

async function create({ slug, name, city, address, timezone, checkInTime, checkOutTime }: CreateProperty) {
  const { rows } = await pool.query<Property>(
    `INSERT INTO properties AS p (slug, name, city, address, timezone, check_in_time, check_out_time)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (slug) DO NOTHING RETURNING ${fields}`,
    [slug, name, city, address, timezone, checkInTime, checkOutTime]
  );
  return rows.at(0);
}

async function updateAsManager(propertyId: string, userId: string, changes: UpdateProperty) {
  const { slug, name, city, address, timezone, checkInTime, checkOutTime, published } = changes;
  const { rows } = await pool.query<Property>(
    `UPDATE properties AS p SET slug = COALESCE($3, p.slug), name = COALESCE($4, p.name),
       city = COALESCE($5, p.city), address = COALESCE($6, p.address), timezone = COALESCE($7, p.timezone),
       check_in_time = COALESCE($8, p.check_in_time), check_out_time = COALESCE($9, p.check_out_time),
       published = COALESCE($10, p.published)
     WHERE p.id = $1 AND EXISTS (
       SELECT 1 FROM staff_assignments WHERE property_id = p.id AND user_id = $2 AND role = 'manager'
     ) RETURNING ${fields}`,
    [propertyId, userId, slug, name, city, address, timezone, checkInTime, checkOutTime, published]
  );
  return rows.at(0);
}

async function listForEmployee(userId: string) {
  const { rows } = await pool.query<Property & StaffAssignmentInput>(
    `SELECT ${fields}, s.role FROM properties p JOIN staff_assignments s ON s.property_id = p.id
     WHERE s.user_id = $1 ORDER BY p.name, p.id`, [userId]
  );
  return rows;
}

async function listPublished(city?: string) {
  const { rows } = await pool.query<Property>(
    `SELECT ${fields} FROM properties p
     WHERE p.published AND ($1::text IS NULL OR lower(p.city) = lower($1)) ORDER BY p.name, p.id`, [city]
  );
  return rows;
}

async function findPublished(propertyId: string) {
  const { rows } = await pool.query<Property & { roomTypes: Omit<RoomType, 'propertyId' | 'active'>[] }>(
    `SELECT ${fields}, COALESCE((
       SELECT json_agg(t ORDER BY t.name, t.id) FROM (
         SELECT id, name, description, capacity, base_price_minor AS "basePriceMinor", amenities,
                image_url AS "imageUrl" FROM room_types WHERE property_id = p.id AND active
       ) t
     ), '[]'::json) AS "roomTypes"
     FROM properties p WHERE p.id = $1 AND p.published`, [propertyId]
  );
  return rows.at(0);
}

export { create, updateAsManager, listForEmployee, listPublished, findPublished };
