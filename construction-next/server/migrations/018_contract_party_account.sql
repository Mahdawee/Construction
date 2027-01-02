-- A contract's side is a name and an account, not a row in a page that no longer exists.
--
-- `contracts` was built around two pages: «مشتریان» held the buyer a customer's contract was signed
-- with, and `account_id` held the kahta of a contractor's contract. Round 30 removed both pages, so
-- the two rules that pointed at them no longer describe anything the office can see:
--
--   * `customer_id` is a foreign key into `customers`, a table nothing writes any more. A customer's
--     contract could therefore only be saved by naming a row that does not exist — every sample and
--     every seeded demonstration office died on `contracts_check`.
--   * the check demanded `account_id IS NULL` for a customer's contract, which is the opposite of
--     what the ledger needs: the money of a buyer's contract moves through the buyer's own account,
--     and that account is the only place a statement can read it from.
--
-- Both kinds now keep their side the same way: `party_name` in words (the office's own typing) and
-- `account_id` pointing at that side's account, which `records.ts` makes on the first save. The
-- kind in `party_type` still says which book the money moves in.
--
-- `customer_id` is kept, nullable and unconstrained, so an office that has been working keeps the id
-- it already recorded; nothing reads it, and nothing writes it.

ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_project_id_customer_id_fkey;
ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_check;

-- Back-fill the words and the account from the two pages' leftovers, in the order the old rules used
-- them: a buyer's contract was the one with a `customer_id`, and that buyer's account was named after
-- them.
UPDATE contracts c
   SET account_id = b.account_id
  FROM customers b
 WHERE c.customer_id IS NOT NULL
   AND b.project_id = c.project_id
   AND b.id = c.customer_id
   AND c.account_id IS NULL;

UPDATE contracts c
   SET party_name = b.name
  FROM customers b
 WHERE c.party_name IS NULL
   AND b.project_id = c.project_id
   AND b.id = c.customer_id;

-- A contract whose money has to land somewhere must say where — the same rule for both kinds now.
ALTER TABLE contracts ADD CONSTRAINT contracts_account_check CHECK (account_id IS NOT NULL);

COMMENT ON COLUMN contracts.customer_id IS
  'Unused: the buyers page is gone and `party_name` carries the side. Kept so old rows keep their id.';
