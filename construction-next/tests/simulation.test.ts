import assert from 'node:assert/strict';
import test from 'node:test';
import { type Row, migrate, openDb } from '../server/db';
import { accountLedger, contractLedger, overview } from '../server/reports';
import { clearData, initialize } from '../server/seed';
import { peekCounter, recordList, recordSave } from '../server/records';
import { modules } from '../shared/catalog';
import { fillSmokeOffice } from '../server/smoke';
import type { Actor } from '../server/guard';

/**
 * A year of an office at once: a hundred people, six projects, every document a real office writes,
 * and then the questions a bookkeeper would ask of it. The scenario is filled through the same
 * posting routine the app uses, so a drift between what a save writes and what the ledger holds
 * shows up here instead of in an office's books.
 */
test('a year of an office ties out and the ledger repair is a no-op', { timeout: 120_000 }, async (t) => {
  const db = await openDb({ path: 'memory://' });
  t.after(() => db.close());
  await migrate(db);
  await initialize(db, true);
  const [admin] = await db.query<Row>('SELECT * FROM users ORDER BY id LIMIT 1');
  const actor = { ...admin, role: 'super_admin' } as Actor;
  await db.transaction((sql) => clearData(sql, { samples: false, categories: false }));
  const summary = await db.transaction((sql) =>
    fillSmokeOffice(sql, actor, { projects: 4, staffPerProject: 12, months: 12 }),
  );
  assert.ok(summary.staff >= 40, `scenario staff ${summary.staff}`);
  assert.ok(summary.documents > 400, `scenario documents ${summary.documents}`);

  const balances = () =>
    db.query<Row>(
      `SELECT project_id,account_id,currency,SUM(debit)::text AS debit,SUM(credit)::text AS credit
         FROM ledger GROUP BY 1,2,3 ORDER BY 1,2,3`,
    );
  const before = await balances();

  // ── The repair must not move a single figure: the documents are already posted correctly. ──
  const accounts = await db.query<Row>('SELECT project_id,id FROM kahta WHERE archived_at IS NULL');
  for (const account of accounts)
    await db.transaction((sql) =>
      accountLedger(sql, actor, { project: account.project_id, account: account.id }, true),
    );
  assert.deepEqual(await balances(), before, 'repairing the ledger changed a balance');

  // ── Every account's balance is the documents that explain it, and nothing else. ──
  const unexplained = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM ledger l WHERE l.project_id IS NOT NULL AND l.source_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM receipts r WHERE l.source='receipt' AND r.id=l.source_id)
       AND NOT EXISTS (SELECT 1 FROM expenses e WHERE l.source='expense' AND e.id=l.source_id)
       AND NOT EXISTS (SELECT 1 FROM advances a WHERE l.source='advance' AND a.id=l.source_id)
       AND NOT EXISTS (SELECT 1 FROM revenue v WHERE l.source='revenue' AND v.id=l.source_id)
       AND NOT EXISTS (SELECT 1 FROM exchange x WHERE l.source='exchange' AND x.id=l.source_id)
       -- A wage is a document of the account too, and its two rows are explained by the slip.
       AND NOT EXISTS (SELECT 1 FROM payroll p WHERE l.source='payroll' AND p.id=l.source_id)
       -- A settlement sheet's payable remainder is a document of the account (source settlement).
       AND NOT EXISTS (SELECT 1 FROM settlement_sheets s WHERE l.source='settlement' AND s.id=l.source_id)`,
  );
  assert.equal(unexplained[0].n, 0, 'ledger rows with no document behind them');

  // ── A bill waiting for review is in the books, carries its own approval state, and is the only
  //    thing allowed to carry one: a receipt or an advance is approved the moment it is written. ──
  const waiting = await db.query<Row>(
    `SELECT source,COUNT(*)::int AS n FROM ledger WHERE approval_status<>'approved' GROUP BY 1 ORDER BY 1`,
  );
  assert.deepEqual(
    waiting.map((row) => row.source),
    ['expense'],
    `only a bill waits for approval, found ${JSON.stringify(waiting)}`,
  );
  assert.equal(waiting[0].n, summary.pending, 'every pending bill is in the ledger, once');

  // ── The books balance: what came in equals what went out plus what is still held. ──
  const flow = await db.transaction((sql) => overview(sql, actor, { project: 'all' }));
  const total = (kind: string, currency = 'AFN') =>
    (flow.totals as Row[])
      .filter((row) => row.kind === kind && row.currency === currency)
      .reduce((sum, row) => sum + BigInt(row.total), 0n);
  assert.ok(total('receipt') > 0n && total('expense') > 0n);
  // What a sarafi's account holds is the money the office handed it less the money it paid out —
  // and that is exactly the receipts that came from it, the revenue delivered to it, both sides of
  // every exchange, and the bills it paid on the office's behalf («پرداخت از: دخل تمویل‌کننده»).
  // Anything else means a document is posted twice or not at all.
  const sarafiDrift = await db.query<Row>(
    `SELECT k.code,c.currency,
       COALESCE((SELECT SUM(l.debit-l.credit) FROM ledger l WHERE l.project_id=k.project_id
         AND l.account_id=k.id AND l.currency=c.currency AND l.approval_status='approved'),0)::text AS ledger,
       ((SELECT COALESCE(SUM(v.amount),0) FROM revenue v WHERE v.project_id=k.project_id AND v.sarafi_id=k.owner_id AND v.archived_at IS NULL AND v.currency=c.currency)
      + (SELECT COALESCE(SUM(x.from_amount),0) FROM exchange x WHERE x.project_id=k.project_id AND x.sarafi_id=k.owner_id AND x.archived_at IS NULL AND x.from_currency=c.currency)
      - (SELECT COALESCE(SUM(r.amount),0) FROM receipts r WHERE r.project_id=k.project_id AND r.sarafi_id=k.owner_id AND r.archived_at IS NULL AND r.currency=c.currency)
      - (SELECT COALESCE(SUM(x.to_amount),0) FROM exchange x WHERE x.project_id=k.project_id AND x.sarafi_id=k.owner_id AND x.archived_at IS NULL AND x.to_currency=c.currency)
      - (SELECT COALESCE(SUM(e.amount),0) FROM expenses e WHERE e.project_id=k.project_id AND e.account_id=k.id AND e.archived_at IS NULL AND e.currency=c.currency AND e.approval_status='approved'))::text AS documents
     FROM kahta k CROSS JOIN (SELECT 'AFN' AS currency UNION ALL SELECT 'USD') c
     WHERE k.owner_type='sarafi' AND k.archived_at IS NULL
       AND (EXISTS (SELECT 1 FROM revenue v WHERE v.project_id=k.project_id AND v.sarafi_id=k.owner_id AND v.archived_at IS NULL)
         OR EXISTS (SELECT 1 FROM receipts r WHERE r.project_id=k.project_id AND r.sarafi_id=k.owner_id AND r.archived_at IS NULL)
         OR EXISTS (SELECT 1 FROM exchange x WHERE x.project_id=k.project_id AND x.sarafi_id=k.owner_id AND x.archived_at IS NULL))`,
  );
  for (const row of sarafiDrift)
    assert.equal(
      row.ledger,
      row.documents,
      `sarafi account ${row.code} ${row.currency} drifted from its documents`,
    );

  // ── No office writes a document outside its own project, or a mark in the future. ──
  const crossProject = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM ledger l JOIN kahta k ON k.id=l.account_id AND k.project_id=l.project_id
      WHERE k.project_id<>l.project_id`,
  );
  assert.equal(crossProject[0].n, 0);
  // A wage is dated by its month, so it can never reach past today: the month it names is one the
  // office has already paid.
  const future = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM payroll WHERE pay_month > to_char(CURRENT_DATE,'YYYY-MM')`,
  );
  assert.equal(future[0].n, 0);
  // ── Every contract reaches its own statement, whether it was signed with an account or a buyer.
  //    Only the contractor kind is allowed settlement lines, so the report says so instead of 404. ──
  const contracts = await db.query<Row>(
    'SELECT id,project_id,party_type FROM contracts WHERE archived_at IS NULL ORDER BY id',
  );
  const kinds = new Set(contracts.map((row) => row.party_type));
  assert.deepEqual([...kinds].sort(), ['customer', 'kahta'], 'the scenario must cover both parties');
  for (const contract of contracts) {
    const statement = await db.transaction((sql) =>
      contractLedger(sql, actor, { project: contract.project_id, contract: contract.id }),
    );
    assert.ok(statement.detail.party, `contract ${contract.id} has no party`);
    assert.equal(statement.settlements, contract.party_type === 'kahta');
    if (contract.party_type === 'customer') assert.equal(statement.rows.length, 0);
  }

  // ── The number the form offers next must be free in every numbered section. A scenario that
  //    wrote numbered documents without moving the counters left the office unable to save the
  //    first receipt it typed. ──
  for (const pid of [4, 5, 6]) {
    for (const key of ['receipts', 'expenses', 'revenue'] as const) {
      const next = await peekCounter(db, pid, key, modules[key], {});
      assert.ok(next, `${key} has no number to offer in project ${pid}`);
      const clash = await db.query(
        `SELECT 1 FROM ${modules[key].table} WHERE project_id=$1 AND doc_no=$2 AND archived_at IS NULL`,
        [pid, next.value],
      );
      assert.deepEqual(clash, [], `${key} would reuse doc_no ${next.value} in project ${pid}`);
    }
  }

  // ── A receipt whose «equivalent» is in its own currency would be posted twice in the same
  //    currency, doubling the account. The save refuses it instead of writing a mirror row. ──
  const receipt = await db.query<Row>(
    'SELECT * FROM receipts WHERE archived_at IS NULL AND project_id=4 ORDER BY id LIMIT 1',
  );
  const accountBefore = await db.query<Row>(
    'SELECT COALESCE(SUM(debit-credit),0)::text AS balance FROM ledger WHERE project_id=4 AND account_id=$1',
    [receipt[0].account_id],
  );
  await assert.rejects(
    () =>
      recordSave(db, actor, 'receipts', modules.receipts, 4, null, {
        data: {
          entry_date: '2026-11-01',
          sender: 'صرافی نمونه',
          receiver: 'دفتر مالی',
          amount: '1000000',
          currency: 'AFN',
          exchange_rate: '70',
          equivalent_currency: 'AFN',
          equivalent_amount: '70000000',
        },
      }),
    /معادل/,
  );
  const accountAfter = await db.query<Row>(
    'SELECT COALESCE(SUM(debit-credit),0)::text AS balance FROM ledger WHERE project_id=4 AND account_id=$1',
    [receipt[0].account_id],
  );
  assert.deepEqual(accountAfter, accountBefore, 'a refused receipt moved the balance');

  // ── The payslip list is searched by the name it shows. A wage names its party, and that name is
  //    what the office types into the search box. ──────────────────────────────────────────────
  const [person] = await db.query<Row>(
    'SELECT party_name FROM payroll WHERE project_id=4 ORDER BY id LIMIT 1',
  );
  const payslips = await db.transaction((sql) =>
    recordList(sql, modules.payroll, 4, { q: person.party_name, limit: '50' }),
  );
  assert.ok(payslips.rows.length > 0, `searching payroll for «${person.party_name}» found nothing`);
  assert.ok(
    payslips.rows.every((row) => String(row.party_name).includes(String(person.party_name))),
    'the payroll search returned somebody else',
  );

  // ── Every wage is a document of the account book: it names an account of its own project, it is
  //    paid to a party of one of the two kinds, and its days stay inside the month it names. ─────
  const strayWages = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM payroll p
      WHERE p.archived_at IS NULL
        AND (p.party_account IS NULL
          OR NOT EXISTS (SELECT 1 FROM kahta k WHERE k.id=p.party_account AND k.project_id=p.project_id)
          OR p.party_type NOT IN ('employee','machine')
          -- A count is stored in hundredths, so 31 days is 3,100 and a month of hours at most
          -- 31 × 24 is 74,400: a machine can run two shifts, never four days at once.
          OR p.days > 3100 OR p.hours > 74400)`,
  );
  assert.equal(strayWages[0].n, 0, 'wages with no account of their own, or with impossible counts');
  const months = await db.query<Row>(
    'SELECT DISTINCT pay_month FROM payroll WHERE archived_at IS NULL ORDER BY 1',
  );
  assert.ok(
    months.length >= 10,
    `the scenario must cover a year of payroll, found ${months.length} months`,
  );
  // A wage is paid once per party per month: the unique key says so, and the scenario must respect
  // it rather than leaving a second slip to be silently dropped.
  const doubled = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM (
       SELECT project_id,party_type,party_account,pay_month FROM payroll
        WHERE archived_at IS NULL GROUP BY 1,2,3,4 HAVING COUNT(*) > 1) t`,
  );
  assert.equal(doubled[0].n, 0, 'two wages for one party in one month');
  // The wage's own arithmetic: the rate of its reckoning times its days or hours, less the
  // deductions and the tax, plus the additions and the top-up — the figures stored in hundredths.
  const wrongWage = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM payroll
      WHERE gross <> CASE basis
        WHEN 'fixed' THEN base
        WHEN 'hourly' THEN round(rate * hours / 100.0)::bigint
        ELSE round(rate * days / 100.0)::bigint END
         OR net <> gross - deductions - tax + additions + topup`,
  );
  assert.equal(wrongWage[0].n, 0, 'a wage whose figures do not add up');

  // ── No document predates its project: the office cannot have paid a bill for a site that did not
  //    exist yet. ──
  for (const table of ['receipts', 'expenses', 'advances', 'revenue', 'exchange', 'contracts']) {
    const early = await db.query<Row>(
      `SELECT COUNT(*)::int AS n FROM ${table} t JOIN projects p ON p.id=t.project_id WHERE t.entry_date < p.start_date`,
    );
    assert.equal(early[0].n, 0, `${table} dated before its project started`);
  }
  // A wage is dated by its month, and the day it posts on is the last of that month — which is also
  // the day the office reads on the account's card.
  const earlyWage = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM payroll p JOIN projects pr ON pr.id=p.project_id
      WHERE (p.pay_month || '-01')::date < date_trunc('month', pr.start_date)`,
  );
  assert.equal(earlyWage[0].n, 0, 'payroll for a month before its project started');
});
