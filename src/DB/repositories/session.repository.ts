import pool from '../connectionDB';

async function createSession(userId: string, refreshHash: string, expiresAt: Date) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO sessions (user_id, refresh_hash, expires_at) VALUES ($1, $2, $3) RETURNING id',
    [userId, refreshHash, expiresAt]
  );
  return rows[0];
}

async function rotateRefreshToken(previousHash: string, nextHash: string) {
  const { rows } = await pool.query<{ id: string; user_id: string; expires_at: Date }>(
    `UPDATE sessions SET refresh_hash = $1
     WHERE refresh_hash = $2 AND revoked_at IS NULL AND expires_at > now()
     RETURNING id, user_id, expires_at`,
    [nextHash, previousHash]
  );
  return rows.at(0);
}

async function revokeSession(refreshHash: string) {
  await pool.query(
    'UPDATE sessions SET revoked_at = now() WHERE refresh_hash = $1 AND revoked_at IS NULL',
    [refreshHash]
  );
}

export { createSession, rotateRefreshToken, revokeSession };
