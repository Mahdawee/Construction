-- An exchange was the one document that could not be edited or archived at all.
--
-- Every other module carries `version`, which a save and an archive read back and compare so that the
-- row the reader saw is still the row they are changing. This table had neither `version` nor
-- `updated_at`, so `readField` read `undefined` for its version and the check could never match: both
-- PATCH and DELETE answered «نسخهٔ رکورد معتبر نیست» to every request, and the only way to correct a
-- wrong deal with the sarafi was to leave it in the books. The two columns make an exchange a document
-- like any other — editable, archivable, and therefore also undoable.
ALTER TABLE exchange ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE exchange ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
