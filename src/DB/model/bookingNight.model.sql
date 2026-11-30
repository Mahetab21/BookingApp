CREATE TABLE IF NOT EXISTS booking_nights (
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    stay_date DATE NOT NULL,
    price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
    PRIMARY KEY (booking_id, stay_date)
);
