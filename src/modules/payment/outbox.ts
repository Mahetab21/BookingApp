import type { PoolClient } from 'pg';
import type { Booking } from '../booking/booking.types';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  bookingId: string;
}

export async function enqueue(client: PoolClient, kind: string, key: string, payload: object, when?: Date) {
  await client.query(`INSERT INTO outbox_events(event_key,kind,payload,available_at)
    VALUES ($1,$2,$3,COALESCE($4,now())) ON CONFLICT (event_key) DO NOTHING`, [key, kind, payload, when]);
}

export function bookingMail(b: Booking, subject: string, text: string): Mail {
  return { bookingId: b.id, to: b.guestEmail, subject: subject + ' · ' + b.reference,
    text: 'Hello ' + b.guestName + ',\n\n' + text + '\nBooking reference: ' + b.reference };
}

export async function scheduleStayEmails(client: PoolClient, b: Booking, created: boolean) {
  const dates = b.checkIn + ' to ' + b.checkOut;
  if (created) {
    await enqueue(client, 'confirmation', 'confirmation/' + b.id,
      bookingMail(b, 'Booking confirmed', 'Your room is booked for ' + dates + '.'));
  }
  // Supersede the old schedule, including when a guest moves back to a previous date.
  await client.query(`UPDATE outbox_events SET status='skipped', processed_at=now()
    WHERE kind='reminder' AND status='pending' AND payload->>'bookingId'=$1`, [b.id]);
  const key = 'reminder/' + b.id + '/' + b.checkIn;
  const mail = bookingMail(b, 'Arrival reminder', 'Your check-in date is ' + b.checkIn + '.');
  await client.query(`INSERT INTO outbox_events(event_key,kind,payload,available_at)
    VALUES ($1,'reminder',$2,$3) ON CONFLICT (event_key) DO UPDATE
      SET status='pending', processed_at=NULL, payload=EXCLUDED.payload, available_at=EXCLUDED.available_at
      WHERE outbox_events.status='skipped'`, [key, mail, b.cancelBy]);
}
