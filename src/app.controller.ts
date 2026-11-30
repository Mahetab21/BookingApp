import { tokenSecret } from './config/environment';
import express from 'express';
import pool from './DB/connectionDB';
import userRouter from './modules/user/user.controller';
import propertyRouter from './modules/property/property.controller';
import roomRouter from './modules/room/room.controller';
import bookingRouter from './modules/booking/booking.controller';
import { publicRouter } from './modules/availability/availability.controller';
import globalError from './middleware/globalError';
import paymentRouter from './modules/payment/payment.controller';
import { webhook } from './modules/payment/payment.service';
import { startWorker } from './modules/payment/worker';

const app = express();
app.disable('x-powered-by');
app.post('/api/v1/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), webhook);
app.use(express.json({ limit: '16kb' }));
app.get('/api/v1/health/ready', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await pool.query('SELECT 1');
    res.json({ ready: true });
  } catch {
    res.status(503).json({ ready: false });
  }
});
app.use('/api/v1', userRouter);
app.use('/api/v1', propertyRouter);
app.use('/api/v1', publicRouter);
app.use('/api/v1', paymentRouter);
app.use('/api/v1', bookingRouter);
app.use('/api/v1/staff/properties/:propertyId', roomRouter);
app.use(globalError);

async function bootstrap() {
  tokenSecret();
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, () => {
    console.log('BookingApp API listening on port', port);
    server.once('close', startWorker());
  });
  server.on('error', async error => {
    console.error('Server failed:', error.message);
    await pool.end();
    process.exitCode = 1;
  });
}

function start() {
  bootstrap().catch(async error => {
    console.error('Startup failed:', error.message);
    await pool.end();
    process.exitCode = 1;
  });
}

export { app, bootstrap, start };
