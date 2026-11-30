CREATE TABLE IF NOT EXISTS housekeeping_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id UUID NOT NULL,
    room_id UUID NOT NULL,
    booking_id UUID NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    completed_by UUID REFERENCES users(id),
    FOREIGN KEY (property_id, room_id) REFERENCES rooms(property_id, id),
    FOREIGN KEY (property_id, booking_id) REFERENCES bookings(property_id, id),
    CHECK ((status = 'pending' AND completed_at IS NULL AND completed_by IS NULL)
        OR (status = 'completed' AND completed_at IS NOT NULL AND completed_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS housekeeping_pending_room_idx
    ON housekeeping_tasks(room_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS housekeeping_property_idx ON housekeeping_tasks(property_id, created_at);
