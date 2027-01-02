-- Separate demo and office databases even if a configured path points to the wrong folder.
CREATE TABLE app_installation (
    singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    instance_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    mode TEXT NOT NULL CHECK (mode IN ('office','demo')),
    demo_samples BOOLEAN NOT NULL DEFAULT false,
    CHECK (mode = 'demo' OR NOT demo_samples),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
