-- A party named on a document, instead of a row in a second page.
--
-- The office removed two sections: «کهاته‌ها» (the parties page) and «مشتریان» (the buyers page). What
-- those pages held is still needed by the money: a receipt, an expense, an advance and a contract all
-- name the side the money moved with, and the ledger books it against that side's account.
--
-- Two small columns replace the two pages, and nothing else moves:
--
--   * `advances.payee` — who received the money. The row already had `account_id`, and that column now
--     points at the desk the money came out of (the project's own «دفتر مرکزی», «دفتر ساحه» or
--     «مصارف اداری»), which is the account the cash movement belongs to. The person is a name.
--
--   * `contracts.party_name` — the side the contract was signed with. `party_type` still says which
--     book it is (a contractor's work and payments, or a buyer whose money is the project's receipts),
--     and `account_id` still points at that side's account, so every existing statement keeps its rows.
--
-- Both are nullable and are back-filled where the old pages left a name behind, so an office that has
-- been working keeps reading the same names it typed. New saves always write them.

ALTER TABLE advances ADD COLUMN payee VARCHAR(180);

UPDATE advances a
   SET payee = k.name
  FROM kahta k
 WHERE k.project_id = a.project_id AND k.id = a.account_id AND a.payee IS NULL;

COMMENT ON COLUMN advances.payee IS
  'Who received the advance. The parties page is gone; the name is kept on the document.';

ALTER TABLE contracts ADD COLUMN party_name VARCHAR(180);

-- The account the contract already points at names its side. A buyer's contract points at the buyer's
-- own account, which the buyers page created and named after them, so one statement covers both kinds.
UPDATE contracts c
   SET party_name = k.name
  FROM kahta k
 WHERE k.project_id = c.project_id AND k.id = c.account_id AND c.party_name IS NULL;

COMMENT ON COLUMN contracts.party_name IS
  'The side the contract was signed with; `party_type` says which book its money moves in.';

-- The parties page also answered «which account belongs to this worker / machine / contractor». That
-- link is `owner_type`/`owner_id` on the account, which the app already keeps; the page was only a
-- screen over it. Nothing is dropped here: the rows stay, because the ledger depends on them.
