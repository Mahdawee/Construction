-- Rented vehicles on the payroll sheet, and one live slip per party per month.
--
-- Two changes, both about the wage sheet «معاشات و کرایه ماشین‌ها»:
--
--   1. A **rented vehicle** («موتر های کرایه‌ای») is a third kind of slip beside a worker's wage and a
--      machine's hire. There is no second book for it: a truck the office hired is a row of
--      `machinery` (its type is «موتر باربری», «پیکاپ», …) whose hire is the same monthly figure
--      counted over the standard 252 hours. The slip only needs the word, so `party_type` learns the
--      third value. Every existing slip keeps its own value, its money and its month.
--
--   2. The UNIQUE key `020` put on `(project_id, party_type, party_account, pay_month)` carried no
--      `WHERE archived_at IS NULL`, so a slip that was **archived and then written again** for the
--      same party and month was refused by the database with the generic «این کد، نمبر یا نام قبلاً
--      ثبت شده است.» — a sentence about codes and names that pointed at nothing the office could see.
--      An archived slip belongs to the history, not to the month. The constraint is replaced by a
--      partial unique index over the live slips only (`payroll_live_month`). The guard now also names
--      the duplicate itself: an existing slip for that party and month is reported as such, with the
--      party's name, instead of a sentence about codes.
--
-- Nothing is rewritten: every existing row keeps its columns, and the money columns are untouched.

-- 1. A rented vehicle is a third kind of payroll party. The CHECK was created inline by `020`, so it
--    is dropped first under the name PostgreSQL gave it and re-added with the widened list.
ALTER TABLE payroll DROP CONSTRAINT IF EXISTS payroll_party_type_check;
ALTER TABLE payroll ADD CONSTRAINT payroll_party_type_check
    CHECK (party_type IN ('employee', 'machine', 'rented_vehicle'));

COMMENT ON COLUMN payroll.party_type IS
  'Who the slip pays: employee (a worker''s wage by the days present), machine (a machine''s hire by the hours run), or rented_vehicle (a rented truck''s hire, read from the machinery row like a machine).';

-- 2. One live slip per party per month; an archived slip no longer holds the month it was filed for.
ALTER TABLE payroll DROP CONSTRAINT IF EXISTS payroll_project_id_party_type_party_account_pay_month_key;
CREATE UNIQUE INDEX IF NOT EXISTS payroll_live_month
    ON payroll (project_id, party_type, party_account, pay_month)
    WHERE archived_at IS NULL;

COMMENT ON INDEX payroll_live_month IS
  'One live payslip for one party in one month. An archived slip keeps its row and stops holding the month.';

-- 3. A machine's type and plate are optional business-wise (the columns were already nullable); the
--    form no longer demands them. The comments record that on the columns themselves so a later
--    migration does not put a NOT NULL back by "restoring" a rule the office dropped.
COMMENT ON COLUMN machinery.machine_type IS
  'What the machine is (تراکتور، لودر، موتر باربری …). Optional: a machine saved without a type is known by its name.';
COMMENT ON COLUMN machinery.serial_no IS
  'The plate or serial number. Optional.';
