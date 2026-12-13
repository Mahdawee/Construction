-- The wage and the hire as the office asked for them.
--
-- Two changes, both of them about a *figure* rather than a new book:
--
--   1. A party's opening balance is a **side**, not a sum. The worker whose account it is either owes
--      the office (the office paid him ahead) or the office owes him (a wage not yet paid), and the
--      same is true of a machine, a contractor and a sarafi house. Until now the balance was two
--      unsigned boxes, which could only ever say «the project is owed» — half of the real question.
--      The pair stays where it was (an account's own card, a sarafi's holding in afghanis and
--      dollars); the parties' own files keep the one signed figure they now ask for.
--
--   2. A machine's hire is one figure for a month, and a month is 252 hours. The daily and monthly
--      rates the old card kept were two prices for the same job; the office agreed one hire and a
--      duration, and the hours a machine ran are what the wage form is given. `units` is that
--      duration in months.
--
-- Nothing is rewritten: every column is added with a default, and the old columns stay where they are
-- so a slip or a card saved before this still reads.

-- 1. The signed opening balance, on the four parties that carry their own file.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS opening_side BIGINT NOT NULL DEFAULT 0;
ALTER TABLE machinery ADD COLUMN IF NOT EXISTS opening_side BIGINT NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS opening_side BIGINT NOT NULL DEFAULT 0;
ALTER TABLE sarafi ADD COLUMN IF NOT EXISTS opening_side BIGINT NOT NULL DEFAULT 0;

COMMENT ON COLUMN employees.opening_side IS
  'The balance the worker starts at, as a side of his account: + the office is owed, − the office owes.';
COMMENT ON COLUMN machinery.opening_side IS
  'The balance the machine starts at, as a side of its account: + the office is owed, − the office owes.';

-- 2. A machine's hire: one figure for a month, and how many months it was agreed for.
ALTER TABLE machinery ADD COLUMN IF NOT EXISTS hire_months INTEGER NOT NULL DEFAULT 1 CHECK (hire_months > 0);

COMMENT ON COLUMN machinery.monthly_rate IS
  'The hire the office agreed for one month (252 hours). A wage for the machine is this rate ÷ 252 × the hours it ran.';
COMMENT ON COLUMN machinery.hire_months IS
  'How many months the hire was agreed for. 1 for a machine hired month by month.';

-- 3. A slip records which figure it divided over which hours, so the paper can be read back.
--
--    `rate` is already the monthly wage (for a worker) or the monthly hire (for a machine); `days`
--    and `hours` are what it was divided by. The two columns below are the ones the reckoning itself
--    used, kept so a slip printed in a year still adds up to what it printed.
ALTER TABLE payroll ADD COLUMN IF NOT EXISTS wage BIGINT NOT NULL DEFAULT 0 CHECK (wage >= 0);
ALTER TABLE payroll ADD COLUMN IF NOT EXISTS standard_hours BIGINT NOT NULL DEFAULT 0
    CHECK (standard_hours >= 0);
ALTER TABLE payroll ADD COLUMN IF NOT EXISTS month_days INTEGER NOT NULL DEFAULT 0
    CHECK (month_days >= 0);

COMMENT ON COLUMN payroll.wage IS
  'The monthly wage (a worker) or the monthly hire (a machine) the slip was reckoned from.';
COMMENT ON COLUMN payroll.standard_hours IS
  'The 252 hours a month is reckoned at for a machine; 0 for a worker.';
COMMENT ON COLUMN payroll.month_days IS
  'The days the month had in the office calendar — the divisor of a worker''s share.';

COMMENT ON TABLE payroll IS
  'A wage paid to a worker for the days he was present, or a hire paid for a machine''s hours, in one month.';

-- 4. `basis` learns the two words the slip now uses: a worker's wage is his month's, a machine's is
--    its hours'. The three old values stay — a slip saved before this still reads them — and nothing
--    is rewritten.
ALTER TABLE payroll DROP CONSTRAINT IF EXISTS payroll_basis_check;
ALTER TABLE payroll ADD CONSTRAINT payroll_basis_check
    CHECK (basis IN ('monthly', 'hourly', 'daily', 'fixed'));

COMMENT ON COLUMN payroll.basis IS
    'How the money was reckoned: monthly (a worker''s wage by the days present), hourly (a machine''s hire by the hours run), or the two retired reckonings of an older slip.';
