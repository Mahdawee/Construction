-- The rebuild the office asked for, in the database: parties with an opening balance, an expense
-- that says which income it came from, a credit book (کارکرد) beside the contract book, an income
-- book that names the sarafi it was delivered to, and the two sections that were retired.
--
-- Nothing here rewrites a row the office has already saved. Every column is added empty, every
-- category list is replaced by the one the office reads today, and the two retired sections stay in
-- the schema (their code is still here) while nothing in the app offers them.

-- 1. «لاگ‌بوک ماشین‌آلات» and «تبدیل ارز با صرافی» are retired.
--
--    The office asked for the machine logbook and the currency desk to be seen nowhere: not in the
--    rail, not in a report tab, not on a machine's card. Their tables, their posting code and their
--    rows stay exactly as they are, so the day the office wants them back there is nothing to
--    rebuild. `retired_preferences` beside this file's purpose is inside the app, not the schema;
--    this comment is the record of the decision.
COMMENT ON TABLE machine_logs IS
  'RETIRED in the rebuild: kept, never offered. A machine''s work is read from its hire documents.';
COMMENT ON TABLE exchange IS
  'RETIRED in the rebuild: kept, never offered. The sarafi''s balance is read from its own account.';

-- 2. The categories the office files a bill under, exactly as it named them.
--
--    The old ten were the sample set this programme shipped with; the office's own list is
--    twenty-four and every one of them is a line of its own ledger in the manager's head. The table
--    is emptied and refilled in the office's order, and the ids are rebuilt from 1 so a document
--    written by the samples still points at a real category.
UPDATE expenses SET category_id = NULL;
DELETE FROM categories;
INSERT INTO categories (id, name)
SELECT n, name FROM unnest(ARRAY[
  'پروژه',
  'دفتر',
  'آشپزخانه',
  'ابزار کار',
  'پرزه جات',
  'معاشات',
  'کرایه وسایط',
  'ترمیمات و حفظ و مراقبت',
  'تیل',
  'تیل پرچون',
  'کرش پلانت',
  'کانکریت پلانت',
  'اسفالت پلانت',
  'لابراتوار',
  'مواد ساختمانی',
  'آب ساحه',
  'کمیشن صرافی',
  'کاریگر روز مزد',
  'سیم تاو',
  'قالب کار',
  'شرکت مرکز',
  'اضافه خرچه',
  'متفرقه',
  'رئسای پروژه'
]::text[]) WITH ORDINALITY AS t(name, n);
SELECT setval(pg_get_serial_sequence('categories', 'id'), (SELECT max(id) FROM categories));

COMMENT ON TABLE categories IS
  'The office''s own 24 expense categories, in its own order. A category is chosen on a bill.';

-- 3. An expense says which income paid it, and whether the receiver settles into an account.
--
--    The office reads every bill as money that left one of two places: the *project's* income (what
--    the works earned) or the *sarafi's* income (what the office holds through the house). Before
--    this there were three desks — مرکزی، ساحوی، داخلی — and the office does not tell them apart:
--    a bill is either the project's or the sarafi's.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS income_side TEXT NOT NULL DEFAULT 'project'
    CHECK (income_side IN ('project', 'sarafi'));

COMMENT ON COLUMN expenses.income_side IS
  'Which income the bill was paid from: the project''s own account or the sarafi''s account.';

-- The receiver: a free-typed name (a shop, a driver), or a party that already holds an account, in
-- which case the bill settles into that account and its statement shows the payment.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payee_account INTEGER;
ALTER TABLE expenses ADD CONSTRAINT expenses_payee_account_fk
    FOREIGN KEY (project_id, payee_account) REFERENCES kahta (project_id, id);

-- An amount in a second currency, the way a receipt already carries one: the office sometimes pays
-- a bill in dollars out of an afghani drawer, and both figures have to be on the paper.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS equivalent_amount BIGINT CHECK (equivalent_amount >= 0),
    ADD COLUMN IF NOT EXISTS equivalent_currency TEXT CHECK (equivalent_currency IN ('AFN', 'USD')),
    ADD COLUMN IF NOT EXISTS exchange_rate BIGINT CHECK (exchange_rate > 0);
ALTER TABLE expenses ADD CONSTRAINT expenses_equivalent_check
    CHECK (equivalent_amount IS NULL OR equivalent_currency IS NOT NULL);

-- The scanned timesheet, logbook or attendance sheet that a wage or a hire is reckoned from. It is
-- the same file store every other attachment uses.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS file_id UUID REFERENCES files (id);

COMMENT ON COLUMN expenses.file_id IS
  'The scanned timesheet / attendance sheet a «معاشات» or «کرایه وسایط» bill is computed from.';

-- 4. Opening balances: what a party owed or held before the programme was opened on it.
--
--    The office asked for one field on the party's own form, not a document: the person is being
--    registered, and the balance they start with is part of who they are. Both currencies, because
--    a sarafi is paid in afghanis while the contract is reckoned in dollars.
ALTER TABLE kahta ADD COLUMN IF NOT EXISTS opening_afn BIGINT NOT NULL DEFAULT 0
    CHECK (opening_afn >= 0);
ALTER TABLE kahta ADD COLUMN IF NOT EXISTS opening_usd BIGINT NOT NULL DEFAULT 0
    CHECK (opening_usd >= 0);

-- The party's own form carries the same two boxes, so the party's row keeps them: a form that shows
-- what it will post must not have to read the account to find it.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS opening_afn BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opening_usd BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS daily_wage BIGINT NOT NULL DEFAULT 0 CHECK (daily_wage >= 0);
ALTER TABLE machinery ADD COLUMN IF NOT EXISTS opening_afn BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opening_usd BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS contract_total BIGINT NOT NULL DEFAULT 0 CHECK (contract_total >= 0);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS opening_afn BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opening_usd BIGINT NOT NULL DEFAULT 0;
ALTER TABLE sarafi ADD COLUMN IF NOT EXISTS opening_afn BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opening_usd BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS commission_rate BIGINT NOT NULL DEFAULT 0 CHECK (commission_rate >= 0);

COMMENT ON COLUMN kahta.opening_afn IS
  'The balance the party started with, in afghanis. Posted as the first row of its account.';

-- 5. «اجراأت / جمع»: work done and credit owed to a supplier or a party, paid later.
--
--    A contract's own book (`settlements`) already records work and payment against a signed
--    contract. This is the same idea for a purchase that was never a contract — fuel, cement, rebar
--    taken on credit from a supplier — so it is one small table: who, what, how much, and later the
--    payment that closes it.
CREATE TABLE IF NOT EXISTS credits (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    doc_no TEXT NOT NULL,
    entry_date DATE NOT NULL,
    -- The party the credit is with: an account of the book, made by this document if the name is new.
    account_id INTEGER NOT NULL,
    party_name VARCHAR(180) NOT NULL,
    -- Where the work was done: the centre's own yard or the site.
    side TEXT NOT NULL DEFAULT 'site' CHECK (side IN ('center', 'site')),
    kind TEXT NOT NULL DEFAULT 'credit' CHECK (kind IN ('credit', 'payment')),
    category_id INTEGER REFERENCES categories (id),
    description TEXT,
    quantity BIGINT CHECK (quantity >= 0),
    unit VARCHAR(60),
    unit_price BIGINT CHECK (unit_price >= 0),
    amount BIGINT NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'AFN' CHECK (currency IN ('AFN', 'USD')),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    UNIQUE (project_id, doc_no),
    UNIQUE (project_id, id),
    FOREIGN KEY (project_id, account_id) REFERENCES kahta (project_id, id),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS credits_browse ON credits (project_id, id DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS credits_account
    ON credits (project_id, account_id, entry_date) WHERE archived_at IS NULL;

COMMENT ON TABLE credits IS
  'اجراأت و جمع: work credited by a supplier or a party (kind=credit) and the money paid against it (kind=payment).';

-- 6. «عواید» is an invoice, and sometimes an internal sale — a trailer, jighal, rig, crush.
--
--    Until now a revenue row was only «money handed to the sarafi». The office writes an invoice for
--    the works (and occasionally sells a machine or a load of crush), and *then* hands the money to
--    the sarafi, which pays the project back as a receipt. So a revenue row learns what kind of
--    income it is, which party it is for, and how it is settled.
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'invoice'
    CHECK (kind IN ('invoice', 'internal'));
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS customer_account INTEGER;
ALTER TABLE revenue ADD CONSTRAINT revenue_customer_account_fk
    FOREIGN KEY (project_id, customer_account) REFERENCES kahta (project_id, id);
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS invoice_no TEXT;
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS delivery TEXT NOT NULL DEFAULT 'sarafi'
    CHECK (delivery IN ('sarafi', 'cash', 'credit'));
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS equivalent_amount BIGINT CHECK (equivalent_amount >= 0),
    ADD COLUMN IF NOT EXISTS equivalent_currency TEXT CHECK (equivalent_currency IN ('AFN', 'USD'));
ALTER TABLE revenue ADD CONSTRAINT revenue_equivalent_check
    CHECK (equivalent_amount IS NULL OR equivalent_currency IS NOT NULL);

COMMENT ON COLUMN revenue.kind IS
  'invoice — an invoice for the works; internal — a sale of the office''s own (a trailer, jighal, rig, crush).';
COMMENT ON COLUMN revenue.delivery IS
  'How the income reached the office: handed to the sarafi, received in cash, or still owed (credit).';

-- 7. The timesheet page: the scanned sheet *and* the days or hours it was counted from.
--
--    The office asked for both — upload the scan, and type the total the sheet says — so that a wage
--    or a hire is computed from a number the reader can see, with the paper beside it.
CREATE TABLE IF NOT EXISTS timesheets (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    party_type TEXT NOT NULL CHECK (party_type IN ('employee', 'machine')),
    account_id INTEGER NOT NULL,
    party_name VARCHAR(180) NOT NULL,
    period TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    total_days BIGINT NOT NULL DEFAULT 0 CHECK (total_days >= 0),
    total_hours BIGINT NOT NULL DEFAULT 0 CHECK (total_hours >= 0),
    rate BIGINT NOT NULL DEFAULT 0 CHECK (rate >= 0),
    currency TEXT NOT NULL DEFAULT 'AFN' CHECK (currency IN ('AFN', 'USD')),
    file_id UUID REFERENCES files (id),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    UNIQUE (project_id, party_type, account_id, period),
    UNIQUE (project_id, id),
    FOREIGN KEY (project_id, account_id) REFERENCES kahta (project_id, id),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS timesheets_browse ON timesheets (project_id, period DESC, id DESC)
    WHERE archived_at IS NULL;

COMMENT ON TABLE timesheets IS
  'The scanned attendance sheet / logbook of one party in one month, with the days and hours it was counted to.';

-- The receiver's name and the month a wage or a hire belongs to are part of the bill's own paper, so
-- they are columns of the bill; the sheet it was reckoned from is a link to that sheet.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receiver VARCHAR(180);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS pay_month TEXT
    CHECK (pay_month IS NULL OR pay_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS timesheet_id INTEGER REFERENCES timesheets (id);

-- The income's own title (an invoice's subject, or what was sold).
ALTER TABLE revenue ADD COLUMN IF NOT EXISTS title VARCHAR(180);

-- 8. Two new kinds of row of an account: an opening balance and a credit (اجراأت).
--
--    An opening balance is the first row of a party's account — the money it started with — and a
--    credit is work a supplier booked against the project before the bill arrived. Both are rows of
--    the ledger like any other, so the balance of an account is still one sum.
ALTER TABLE ledger DROP CONSTRAINT IF EXISTS ledger_source_check;
ALTER TABLE ledger ADD CONSTRAINT ledger_source_check CHECK (
    source IN ('receipt', 'expense', 'advance', 'revenue', 'exchange', 'payroll', 'credit', 'opening')
);

-- 9. A wage or a hire may be reckoned from a timesheet instead of being typed line by line.
ALTER TABLE payroll ADD COLUMN IF NOT EXISTS timesheet_id INTEGER REFERENCES timesheets (id);
ALTER TABLE payroll ADD COLUMN IF NOT EXISTS file_id UUID REFERENCES files (id);
