-- A sarafi (or vendor) is a party the office keeps money with, so its record carries the same
-- identifying details as a customer: an address, the licence/ID number the office is given, and an
-- e-mail. The columns are nullable, so an existing row keeps working unchanged.
ALTER TABLE sarafi ADD COLUMN address TEXT;
ALTER TABLE sarafi ADD COLUMN identity_no TEXT;
ALTER TABLE sarafi ADD COLUMN email TEXT;

-- The list is searched by phone and by licence number as well as by name, so both are indexed the
-- same way the name already is.
CREATE INDEX sarafi_phone ON sarafi (phone) WHERE archived_at IS NULL;
CREATE INDEX sarafi_identity ON sarafi (identity_no) WHERE archived_at IS NULL;
