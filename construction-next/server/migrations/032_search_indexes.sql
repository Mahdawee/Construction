-- One search index per list, built from the very columns the catalog says that list is searched by.
--
-- The lists search with «ILIKE '%term%'» over those columns glued together by `chr(31)`, and a
-- trigram index serves that only when the index expression is *the same expression*, column for
-- column and in the same order. Eight lists had no index at all (advances, revenue, credits,
-- contracts, settlements, machine_logs, payroll, projects) and five had drifted: their index named
-- columns the catalog had since retired or renamed, so the planner could not use it and every search
-- scanned the table. This migration drops the drifted indexes and creates the exact ones.
--
-- The new indexes are named `…_trgm_search` rather than the old `…_search`, so a listing that
-- queries one of the new expressions is served by its own index and the old drifted ones are gone.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

DROP INDEX IF EXISTS receipts_search;
DROP INDEX IF EXISTS expenses_search;
DROP INDEX IF EXISTS customers_search;
DROP INDEX IF EXISTS employees_search;
DROP INDEX IF EXISTS machinery_search;
DROP INDEX IF EXISTS kahta_search;
DROP INDEX IF EXISTS sarafi_search;

CREATE INDEX IF NOT EXISTS receipts_trgm_search ON receipts USING gin ((
    coalesce(doc_no, '') || chr(31) ||
    coalesce(sender, '') || chr(31) ||
    coalesce(receiver, '') || chr(31) ||
    coalesce(transfer_no, '') || chr(31) ||
    coalesce(description, '') || chr(31) ||
    coalesce(invoice_no, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS expenses_trgm_search ON expenses USING gin ((
    coalesce(doc_no, '') || chr(31) ||
    coalesce(description, '') || chr(31) ||
    coalesce(payer, '') || chr(31) ||
    coalesce(receiver, '') || chr(31) ||
    coalesce(bill_no, '') || chr(31) ||
    coalesce(via, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS advances_trgm_search ON advances USING gin ((
    coalesce(payee, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS revenue_trgm_search ON revenue USING gin ((
    coalesce(doc_no, '') || chr(31) ||
    coalesce(title, '') || chr(31) ||
    coalesce(invoice_no, '') || chr(31) ||
    coalesce(submitter, '') || chr(31) ||
    coalesce(receiver, '') || chr(31) ||
    coalesce(description, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS credits_trgm_search ON credits USING gin ((
    coalesce(doc_no, '') || chr(31) ||
    coalesce(party_name, '') || chr(31) ||
    coalesce(description, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS exchange_trgm_search ON exchange USING gin ((
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS contracts_trgm_search ON contracts USING gin ((
    coalesce(doc_no, '') || chr(31) ||
    coalesce(title, '') || chr(31) ||
    coalesce(scope, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS settlements_trgm_search ON settlements USING gin ((
    coalesce(description, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS machine_logs_trgm_search ON machine_logs USING gin ((
    coalesce(driver, '') || chr(31) ||
    coalesce(destination, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS settlement_sheets_trgm_search ON settlement_sheets USING gin ((
    coalesce(party_name, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS payroll_trgm_search ON payroll USING gin ((
    coalesce(party_name, '') || chr(31) ||
    coalesce(note, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS projects_trgm_search ON projects USING gin ((
    coalesce(name, '') || chr(31) ||
    coalesce(location, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS categories_trgm_search ON categories USING gin ((
    coalesce(name, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS employees_trgm_search ON employees USING gin ((
    coalesce(name, '') || chr(31) ||
    coalesce(father_name, '') || chr(31) ||
    coalesce(position, '') || chr(31) ||
    coalesce(identity_no, '') || chr(31) ||
    coalesce(phone, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS kahta_trgm_search ON kahta USING gin ((
    coalesce(code, '') || chr(31) ||
    coalesce(name, '') || chr(31) ||
    coalesce(phone, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS machinery_trgm_search ON machinery USING gin ((
    coalesce(name, '') || chr(31) ||
    coalesce(machine_type, '') || chr(31) ||
    coalesce(serial_no, '') || chr(31) ||
    coalesce(model, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS sarafi_trgm_search ON sarafi USING gin ((
    coalesce(code, '') || chr(31) ||
    coalesce(name, '') || chr(31) ||
    coalesce(contact, '') || chr(31) ||
    coalesce(phone, '') || chr(31) ||
    coalesce(identity_no, '') || chr(31) ||
    coalesce(address, '') || chr(31) ||
    coalesce(email, '') || chr(31) ||
    coalesce(notes, '')
  ) gin_trgm_ops) WHERE archived_at IS NULL;
