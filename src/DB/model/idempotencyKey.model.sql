CREATE TABLE IF NOT EXISTS idempotency_keys (
    actor_id UUID NOT NULL REFERENCES users(id),
    operation TEXT NOT NULL,
    key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    http_status INTEGER NOT NULL,
    response_body JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (actor_id, operation, key)
);
