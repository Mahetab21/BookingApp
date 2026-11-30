CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings(id),
    method TEXT NOT NULL CHECK (method IN ('cash','card')),
    status TEXT NOT NULL CHECK (status IN ('pending','paid','expired')),
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL,
    provider_ref TEXT UNIQUE,
    session_id TEXT UNIQUE,
    checkout_url TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at TIMESTAMPTZ,
    recorded_by UUID REFERENCES users(id),
    CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS payments_booking_idx ON payments(booking_id);
CREATE UNIQUE INDEX IF NOT EXISTS payments_open_card_idx ON payments(booking_id) WHERE status = 'pending';
