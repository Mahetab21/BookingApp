import type { StaffAssignmentInput } from '../../modules/property/property.validation';
import pool from '../connectionDB';

async function assign(propertyId: string, userId: string, role: StaffAssignmentInput['role']) {
  const { rows } = await pool.query<StaffAssignmentInput & { propertyId: string; userId: string }>(
    `INSERT INTO staff_assignments (property_id, user_id, role) VALUES ($1,$2,$3)
     ON CONFLICT (property_id,user_id) DO UPDATE SET role = EXCLUDED.role
     RETURNING property_id AS "propertyId", user_id AS "userId", role`, [propertyId, userId, role]
  );
  return rows.at(0);
}

async function listForCoworker(propertyId: string, userId: string) {
  const { rows } = await pool.query<StaffAssignmentInput & { userId: string; name: string }>(
    `SELECT s.user_id AS "userId", u.name, s.role FROM staff_assignments s JOIN users u ON u.id = s.user_id
     WHERE s.property_id = $1 AND EXISTS (
       SELECT 1 FROM staff_assignments WHERE property_id = $1 AND user_id = $2
     ) ORDER BY u.name, u.id`, [propertyId, userId]
  );
  return rows;
}

async function remove(propertyId: string, userId: string) {
  await pool.query('DELETE FROM staff_assignments WHERE property_id = $1 AND user_id = $2', [propertyId, userId]);
}

async function getRole(propertyId: string, userId: string) {
  const { rows } = await pool.query<StaffAssignmentInput>(
    'SELECT role FROM staff_assignments WHERE property_id = $1 AND user_id = $2', [propertyId, userId]
  );
  return rows[0]?.role;
}

export { assign, listForCoworker, remove, getRole };
