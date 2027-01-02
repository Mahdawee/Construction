-- Match browser keyset cursors and common financial filters without offset scans.
CREATE INDEX receipts_date_cursor ON receipts (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX expenses_date_cursor ON expenses (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX expenses_category_date ON expenses (project_id, category_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX expenses_account_date ON expenses (project_id, account_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX advances_date_cursor ON advances (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX revenue_date_cursor ON revenue (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX contracts_date_cursor ON contracts (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX settlements_date_cursor ON settlements (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX machine_logs_date_cursor ON machine_logs (project_id, entry_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX leaves_date_cursor ON leaves (project_id, start_date DESC NULLS LAST, id DESC) WHERE archived_at IS NULL;
CREATE INDEX payroll_month_cursor ON payroll (project_id, pay_month, id DESC) WHERE archived_at IS NULL;
DROP INDEX payroll_month;

-- Search across a fixed set of catalog columns. The delimiter is not a user-facing space.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX receipts_search ON receipts USING gin ((coalesce(doc_no,'') || chr(31) || coalesce(sender,'') || chr(31) || coalesce(receiver,'') || chr(31) || coalesce(transfer_no,'') || chr(31) || coalesce(description,'')) gin_trgm_ops) WHERE archived_at IS NULL;
CREATE INDEX expenses_search ON expenses USING gin ((coalesce(doc_no,'') || chr(31) || coalesce(description,'') || chr(31) || coalesce(payer,'') || chr(31) || coalesce(bill_no,'')) gin_trgm_ops) WHERE archived_at IS NULL;
CREATE INDEX customers_search ON customers USING gin ((coalesce(name,'') || chr(31) || coalesce(contact,'') || chr(31) || coalesce(phone,'') || chr(31) || coalesce(identity_no,'')) gin_trgm_ops) WHERE archived_at IS NULL;
CREATE INDEX employees_search ON employees USING gin ((coalesce(name,'') || chr(31) || coalesce(position,'') || chr(31) || coalesce(department,'') || chr(31) || coalesce(identity_no,'')) gin_trgm_ops) WHERE archived_at IS NULL;
CREATE INDEX machinery_search ON machinery USING gin ((coalesce(name,'') || chr(31) || coalesce(machine_type,'') || chr(31) || coalesce(serial_no,'') || chr(31) || coalesce(model,'')) gin_trgm_ops) WHERE archived_at IS NULL;
CREATE INDEX kahta_search ON kahta USING gin ((coalesce(code,'') || chr(31) || coalesce(name,'') || chr(31) || coalesce(phone,'')) gin_trgm_ops) WHERE archived_at IS NULL;
