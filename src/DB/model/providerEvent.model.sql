CREATE TABLE IF NOT EXISTS provider_events (
    provider_event_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
