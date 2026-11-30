CREATE UNIQUE INDEX IF NOT EXISTS room_types_property_id_id_idx ON room_types(property_id, id);

CREATE TABLE IF NOT EXISTS rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    room_type_id UUID NOT NULL,
    number TEXT NOT NULL CHECK (length(trim(number)) > 0),
    housekeeping_status TEXT NOT NULL DEFAULT 'clean' CHECK (housekeeping_status IN ('clean', 'dirty')),
    sell_from DATE NOT NULL,
    sell_until DATE,
    active BOOLEAN NOT NULL DEFAULT true,
    UNIQUE (property_id, number),
    FOREIGN KEY (property_id, room_type_id) REFERENCES room_types(property_id, id),
    CONSTRAINT rooms_sell_dates CHECK (sell_until IS NULL OR sell_until >= sell_from)
);
