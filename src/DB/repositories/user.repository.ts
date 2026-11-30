import pool from '../connectionDB';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  isGroupAdmin: boolean;
  createdAt: Date;
}

const profileFields = 'id, name, email, is_group_admin AS "isGroupAdmin", created_at AS "createdAt"';

async function createUser(name: string, email: string, passwordHash: string) {
  const { rows } = await pool.query<UserProfile>(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING ${profileFields}`,
    [name, email, passwordHash]
  );
  return rows.at(0);
}

async function findByEmail(email: string) {
  const { rows } = await pool.query<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = $1', [email]);
  return rows.at(0);
}

async function findByActiveSession(userId: string, sessionId: string) {
  const { rows } = await pool.query<UserProfile>(
    `SELECT ${profileFields} FROM users WHERE id = $1 AND EXISTS (
       SELECT 1 FROM sessions WHERE id = $2 AND user_id = users.id
       AND revoked_at IS NULL AND expires_at > now()
     )`, [userId, sessionId]
  );
  return rows.at(0);
}

async function updateName(userId: string, name: string) {
  const { rows } = await pool.query<UserProfile>(
    `UPDATE users SET name = $1 WHERE id = $2 RETURNING ${profileFields}`, [name, userId]
  );
  return rows.at(0);
}

export { createUser, findByEmail, findByActiveSession, updateName };
