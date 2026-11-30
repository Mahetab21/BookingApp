import pool from './connectionDB';
import { hashPassword } from '../utils/hash';
import { registerSchema } from '../modules/user/user.validation';

async function seedAdmin() {
  const result = registerSchema.safeParse({
    name: 'Group Admin', email: process.env.GROUP_ADMIN_EMAIL, password: process.env.GROUP_ADMIN_PASSWORD
  });
  if (!result.success) throw new Error('Set GROUP_ADMIN_EMAIL and GROUP_ADMIN_PASSWORD in config/.env (8–128 characters for the password).');

  const { name, email, password } = result.data;
  const { rowCount } = await pool.query(
    `INSERT INTO users (name, email, password_hash, is_group_admin) VALUES ($1, $2, $3, true)
     ON CONFLICT (email) DO NOTHING`, [name, email, await hashPassword(password)]
  );
  if (rowCount) return;
  const existing = await pool.query<{ is_group_admin: boolean }>(
    'SELECT is_group_admin FROM users WHERE email = $1', [email]
  );
  if (!existing.rows[0]?.is_group_admin) throw new Error('This email belongs to an existing guest. Choose a separate admin email.');
}

if (require.main === module) {
  seedAdmin()
    .then(() => console.log('Group admin is ready.'))
    .catch(error => { console.error('Admin setup failed:', error.message); process.exitCode = 1; })
    .finally(() => pool.end());
}

export = seedAdmin;
