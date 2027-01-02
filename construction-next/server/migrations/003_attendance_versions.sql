-- Attendance is updated in batches, but a stale edit must not overwrite another user.
ALTER TABLE attendance ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);
