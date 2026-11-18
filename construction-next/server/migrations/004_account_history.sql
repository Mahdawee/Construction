CREATE INDEX advances_account_date ON advances (project_id, account_id, entry_date DESC, id DESC) WHERE archived_at IS NULL;
