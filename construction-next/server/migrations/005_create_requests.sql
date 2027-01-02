-- A retry after a lost response must not allocate a second financial document.
CREATE TABLE create_requests (
    user_id INTEGER NOT NULL REFERENCES users(id),
    request_id UUID NOT NULL,
    entity TEXT NOT NULL,
    project_id INTEGER REFERENCES projects(id),
    payload_hash TEXT NOT NULL,
    record_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, request_id)
);
