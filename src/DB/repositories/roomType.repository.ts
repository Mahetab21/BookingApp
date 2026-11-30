import type { CreateRoomType, UpdateRoomType } from '../../modules/room/room.validation';
import pool from '../connectionDB';

export type RoomType = Required<CreateRoomType> & { id: string; propertyId: string };

const fields = `id, property_id AS "propertyId", name, description, capacity,
  base_price_minor AS "basePriceMinor", amenities, image_url AS "imageUrl", active`;

async function create(propertyId: string, data: CreateRoomType) {
  const { name, description = '', capacity, basePriceMinor, amenities = [], imageUrl, active = true } = data;
  const { rows } = await pool.query<RoomType>(
    `INSERT INTO room_types (property_id, name, description, capacity, base_price_minor, amenities, image_url, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${fields}`,
    [propertyId, name, description, capacity, basePriceMinor, amenities, imageUrl, active]
  );
  return rows.at(0);
}

async function list(propertyId: string) {
  const { rows } = await pool.query<RoomType>(`SELECT ${fields} FROM room_types WHERE property_id = $1 ORDER BY name, id`, [propertyId]);
  return rows;
}

async function update(propertyId: string, typeId: string, data: UpdateRoomType) {
  const { name, description, capacity, basePriceMinor, amenities, imageUrl, active } = data;
  const { rows } = await pool.query<RoomType>(
    `UPDATE room_types SET name = COALESCE($3, name), description = COALESCE($4, description),
       capacity = COALESCE($5, capacity), base_price_minor = COALESCE($6, base_price_minor),
       amenities = COALESCE($7, amenities), image_url = CASE WHEN $8 THEN $9 ELSE image_url END,
       active = COALESCE($10, active)
     WHERE property_id = $1 AND id = $2 RETURNING ${fields}`,
    [propertyId, typeId, name, description, capacity, basePriceMinor, amenities, imageUrl !== undefined, imageUrl, active]
  );
  return rows.at(0);
}

export { create, list, update };
