CREATE UNIQUE INDEX IF NOT EXISTS rooms_property_id_id_idx ON rooms(property_id, id);

CREATE TABLE IF NOT EXISTS room_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id UUID NOT NULL,
    room_id UUID NOT NULL,
    booking_id UUID,
    kind TEXT NOT NULL CHECK (kind IN ('booking', 'maintenance')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL CHECK (end_date > start_date),
    active BOOLEAN NOT NULL DEFAULT true,
    reason TEXT,
    FOREIGN KEY (property_id, room_id) REFERENCES rooms(property_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS room_allocations_active_idx
    ON room_allocations(room_id, start_date, end_date) WHERE active;

CREATE EXTENSION IF NOT EXISTS btree_gist;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'room_allocations'::regclass AND conname = 'allocation_booking_fk') THEN
        ALTER TABLE room_allocations ADD CONSTRAINT allocation_booking_fk
            FOREIGN KEY (property_id, booking_id) REFERENCES bookings(property_id, id);
    END IF;
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'room_allocations'::regclass AND conname = 'allocation_no_overlap') THEN
        ALTER TABLE room_allocations ADD CONSTRAINT allocation_no_overlap
            EXCLUDE USING gist (room_id WITH =, daterange(start_date, end_date, '[)') WITH &&) WHERE (active);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS room_allocations_booking_idx ON room_allocations(booking_id) WHERE booking_id IS NOT NULL;
