CREATE TABLE IF NOT EXISTS properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    city TEXT NOT NULL CHECK (length(trim(city)) > 0),
    address TEXT NOT NULL CHECK (length(trim(address)) > 0),
    timezone TEXT NOT NULL,
    check_in_time TIME NOT NULL,
    check_out_time TIME NOT NULL,
    published BOOLEAN NOT NULL DEFAULT false
);
