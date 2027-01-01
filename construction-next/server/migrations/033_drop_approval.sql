-- The review queue («در انتظار تأیید») is gone from the programme: a bill is a bill the moment it
-- is saved, and every movement of the ledger counts. The four review columns of a bill — its state,
-- who reviewed it, when, and the reviewer's note — and the state copied onto every ledger row are
-- dropped, with the two indexes that were built on the bill's state.
--
-- A bill that was left «در انتظار» keeps its row and its money: with no state left to hide it
-- behind, the ledger it posted is the ledger the reports now read, which is what «حذف سیستم تأیید»
-- means for the books already written.
ALTER TABLE expenses
    DROP COLUMN IF EXISTS approval_status,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS approval_note;

ALTER TABLE ledger DROP COLUMN IF EXISTS approval_status;
