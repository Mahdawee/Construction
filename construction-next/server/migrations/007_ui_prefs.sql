-- The office's own interface choices (language, calendar, theme, density, …). They used to live only
-- in the window's localStorage, which is keyed by the window's origin: a launch that could not reuse
-- the usual loopback port looked like a new machine and silently reset every setting. Keeping a copy
-- in the database makes the choice follow the installation, not the browser profile.
CREATE TABLE ui_prefs (
    "user" INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    prefs JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
