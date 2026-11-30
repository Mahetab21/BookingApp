import '../config/environment';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const pool = new Pool({ connectionTimeoutMillis: 5000 });
pool.on('error', error => console.error('Idle database connection lost:', error.message));

async function setupDatabase() {
  const modelDir = path.join(__dirname, 'model');
  const models = ['user', 'session', 'property', 'staffAssignment', 'roomType', 'room', 'nightlyRate',
    'booking', 'roomAllocation', 'bookingNight', 'auditEvent', 'idempotencyKey', 'housekeepingTask',
    'payment', 'refund', 'providerEvent', 'outboxEvent'];
  const definitions = await Promise.all(models.map(name =>
    fs.readFile(path.join(modelDir, name + '.model.sql'), 'utf8')
  ));
  await pool.query('BEGIN;\n' + definitions.join('\n') + '\nCOMMIT;');
}

if (require.main === module) {
  setupDatabase()
    .then(() => console.log('BookingApp tables are ready.'))
    .catch(error => {
      console.error('Database setup failed:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

export = pool;
