CREATE TABLE IF NOT EXISTS staff_assignments (
    property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('manager', 'receptionist', 'housekeeper')),
    PRIMARY KEY (property_id, user_id)
);

CREATE INDEX IF NOT EXISTS staff_assignments_user_idx ON staff_assignments(user_id);
