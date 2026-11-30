const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const pool = require('../dist/DB/connectionDB');
const reports = require('../dist/DB/repositories/report.repository');

test('hotel reports distinguish elapsed nights, repairs and local settlement dates', async t => {
  const client = await pool.connect();
  const property = randomUUID(), type = randomUUID(), room = randomUUID();
  const guest = randomUUID(), booking = randomUUID(), payment = randomUUID();
  const period = { from: '2025-01-01', to: '2025-01-05' };
  try {
    await client.query('BEGIN');
    // Read the fixtures through the same transaction as the report queries.
    t.mock.method(pool, 'query', client.query.bind(client));
    await client.query(`INSERT INTO properties (id,slug,name,city,address,timezone,check_in_time,check_out_time)
      VALUES ($1,$2,'Report test','Alexandria','Test address','Africa/Cairo','14:00','11:00')`, [property, property]);
    await client.query(`INSERT INTO room_types (id,property_id,name,capacity,base_price_minor)
      VALUES ($1,$2,'Double',2,90000)`, [type, property]);
    await client.query(`INSERT INTO rooms (id,property_id,room_type_id,number,sell_from,sell_until)
      VALUES ($1,$2,$3,'204','2025-01-01','2025-01-04')`, [room, property, type]);
    await client.query(`INSERT INTO users (id,name,email,password_hash)
      VALUES ($1,'Report guest',$2,'test')`, [guest, guest + '@example.test']);
    await client.query(`INSERT INTO bookings (id,reference,property_id,room_type_id,guest_name,guest_email,
      guest_count,channel,status,total_minor,cancel_by,created_by,checked_in_at,checked_out_at)
      VALUES ($1,$2,$3,$4,'Guest','guest@example.test',2,'online','checked_out',320000,now(),$5,
        '2025-01-01 16:00+02','2025-01-03 09:00+02')`, [booking, booking, property, type, guest]);
    await client.query(`INSERT INTO room_allocations (property_id,room_id,booking_id,kind,start_date,end_date)
      VALUES ($1,$2,$3,'booking','2024-12-31','2025-01-03'),
             ($1,$2,NULL,'maintenance','2025-01-03','2025-01-04')`, [property, room, booking]);
    await client.query(`INSERT INTO booking_nights (booking_id,stay_date,price_minor)
      VALUES ($1,'2024-12-31',60000),($1,'2025-01-01',90000),($1,'2025-01-02',110000),($1,'2025-01-03',60000)`, [booking]);
    await client.query(`INSERT INTO payments (id,booking_id,method,status,amount_minor,currency,paid_at)
      VALUES ($1,$2,'cash','paid',150000,'EGP','2024-12-31 22:00Z'),
             (gen_random_uuid(),$2,'card','paid',12000,'EGP','2025-01-04 22:00Z')`, [payment, booking]);
    await client.query(`INSERT INTO refunds (payment_id,amount_minor,status,completed_at)
      VALUES ($1,10000,'completed','2025-01-02 23:00Z'),($1,20000,'completed','2025-01-03 20:00Z'),
             ($1,1000,'pending',NULL)`, [payment]);

    assert.deepEqual(await reports.occupancy(property, period), {
      occupiedRoomNights: 2, availableRoomNights: 3, occupancyPercentage: 66.67
    });
    assert.deepEqual(await reports.revenue(property, period), {
      currency: 'EGP', roomRevenueMinor: 200000, collectedMinor: 150000,
      refundedMinor: 30000, netCollectedMinor: 120000
    });
    const repairNight = { from: '2025-01-03', to: '2025-01-04' };
    assert.deepEqual(await reports.occupancy(property, repairNight), {
      occupiedRoomNights: 0, availableRoomNights: 0, occupancyPercentage: 0
    });
    assert.equal((await reports.revenue(property, repairNight)).netCollectedMinor, -30000);
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await pool.end();
    }
  }
});
