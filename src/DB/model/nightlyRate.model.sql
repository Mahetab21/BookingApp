CREATE TABLE IF NOT EXISTS nightly_rates (
    room_type_id UUID NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
    stay_date DATE NOT NULL,
    price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
    PRIMARY KEY (room_type_id, stay_date)
);
