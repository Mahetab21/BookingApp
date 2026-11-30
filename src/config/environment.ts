import { existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const envFile = [path.join(root, 'config/.env'), path.join(root, '.env')].find(existsSync);
if (envFile) process.loadEnvFile(envFile);

function tokenSecret() {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('Set ACCESS_TOKEN_SECRET in .env to at least 32 random bytes.');
  }
  return secret;
}

export { tokenSecret };
