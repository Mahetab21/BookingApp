CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference TEXT NOT NULL UNIQUE,
    property_id UUID NOT NULL REFERENCES properties(id),
    room_type_id UUID NOT NULL,
    user_id UUID REFERENCES users(id),
    guest_name TEXT NOT NULL,
    guest_email TEXT NOT NULL,
    guest_count INTEGER NOT NULL CHECK (guest_count > 0),
    channel TEXT NOT NULL CHECK (channel IN ('online', 'phone', 'walk_in')),
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'checked_in', 'checked_out', 'no_show')),
    currency TEXT NOT NULL DEFAULT 'EGP',
    total_minor BIGINT NOT NULL CHECK (total_minor >= 0),
    cancel_by TIMESTAMPTZ NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    checked_in_at TIMESTAMPTZ,
    checked_out_at TIMESTAMPTZ,
    UNIQUE (property_id, id),
    FOREIGN KEY (property_id, room_type_id) REFERENCES room_types(property_id, id)
);
CREATE INDEX IF NOT EXISTS bookings_user_idx ON bookings(user_id, created_at);
