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
       AND NOT EXISTS (SELECT 1 FROM exchange x WHERE l.source='exchange' AND x.id=l.source_id)`,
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
  // and that is exactly the receipts that came from it, the revenue delivered to it, and both
  // sides of every exchange. Anything else means a document is posted twice or not at all.
  const sarafiDrift = await db.query<Row>(
    `SELECT k.code,c.currency,
       COALESCE((SELECT SUM(l.debit-l.credit) FROM ledger l WHERE l.project_id=k.project_id
         AND l.account_id=k.id AND l.currency=c.currency AND l.approval_status='approved'),0)::text AS ledger,
       ((SELECT COALESCE(SUM(v.amount),0) FROM revenue v WHERE v.project_id=k.project_id AND v.sarafi_id=k.owner_id AND v.archived_at IS NULL AND v.currency=c.currency)
      + (SELECT COALESCE(SUM(x.from_amount),0) FROM exchange x WHERE x.project_id=k.project_id AND x.sarafi_id=k.owner_id AND x.archived_at IS NULL AND x.from_currency=c.currency)
      - (SELECT COALESCE(SUM(r.amount),0) FROM receipts r WHERE r.project_id=k.project_id AND r.sarafi_id=k.owner_id AND r.archived_at IS NULL AND r.currency=c.currency)
      - (SELECT COALESCE(SUM(x.to_amount),0) FROM exchange x WHERE x.project_id=k.project_id AND x.sarafi_id=k.owner_id AND x.archived_at IS NULL AND x.to_currency=c.currency))::text AS documents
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
  const future = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM attendance WHERE entry_date > CURRENT_DATE`,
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

  // ── The payslip list is searched by the name it shows. ──────────────────────────────────────
  const [person] = await db.query<Row>(
    'SELECT id,name FROM employees WHERE project_id=4 ORDER BY id LIMIT 1',
  );
  const payslips = await db.transaction((sql) =>
    recordList(sql, modules.payroll, 4, { q: person.name, limit: '50' }),
  );
  assert.ok(payslips.rows.length > 0, `searching payroll for «${person.name}» found nothing`);
  assert.ok(
    payslips.rows.every((row) => row.employee_id === person.id),
    'the payroll search returned somebody else',
  );
  const leaves = await db.transaction((sql) =>
    recordList(sql, modules.leaves, 4, { q: person.name, limit: '50' }),
  );
  assert.ok(Array.isArray(leaves.rows));

  // ── Nobody is on the payroll before they were hired, and nobody who left loses their last month.
  //    Employment is a pair of dates; reading only today's status handed a December payslip to
  //    everyone hired the next spring, and dropped the final pay of everyone who had left. ──
  const offPayroll = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM payroll p JOIN employees e ON e.id=p.employee_id
      WHERE p.archived_at IS NULL AND (e.hire_date > (p.pay_month || '-01')::date + interval '1 month' - interval '1 day'
        OR (e.termination_date IS NOT NULL AND e.termination_date < (p.pay_month || '-01')::date))`,
  );
  assert.equal(offPayroll[0].n, 0, 'payslips for months a person was not employed');
  const months = await db.query<Row>(
    'SELECT DISTINCT pay_month FROM payroll WHERE archived_at IS NULL ORDER BY 1',
  );
  assert.ok(
    months.length >= 10,
    `the scenario must cover a year of payroll, found ${months.length} months`,
  );
  for (const { pay_month: month } of months) {
    const eligible = await db.query<Row>(
      `SELECT COUNT(*)::int AS n FROM employees WHERE project_id=4 AND archived_at IS NULL
        AND hire_date <= (($1 || '-01')::date + interval '1 month' - interval '1 day')
        AND (termination_date IS NULL OR termination_date >= ($1 || '-01')::date)`,
      [month],
    );
    const slips = await db.query<Row>(
      'SELECT COUNT(*)::int AS n FROM payroll WHERE project_id=4 AND pay_month=$1 AND archived_at IS NULL',
      [month],
    );
    assert.equal(slips[0].n, eligible[0].n, `payroll for ${month} does not match who was employed`);
  }
  // Whoever worked a day of their last month has a slip for it, even though they have already left.
  const leftOut = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM employees e
      WHERE e.status='terminated' AND e.archived_at IS NULL AND e.termination_date IS NOT NULL
        AND EXISTS (SELECT 1 FROM attendance a WHERE a.project_id=e.project_id AND a.employee_id=e.id AND a.entry_date <= e.termination_date)
        AND NOT EXISTS (SELECT 1 FROM payroll p WHERE p.project_id=e.project_id AND p.employee_id=e.id
          AND p.pay_month = to_char(e.termination_date,'YYYY-MM') AND p.archived_at IS NULL)`,
  );
  assert.equal(leftOut[0].n, 0, 'a person who worked in their last month has no payslip for it');

  // ── A mark or a leave outside the employment window is refused, and the scenario never writes one.
  //    A mark there would quietly become a paid day for a day nobody worked. ──
  const paidForNothing = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM attendance a JOIN employees e ON e.id=a.employee_id AND e.project_id=a.project_id
      WHERE a.entry_date < e.hire_date OR (e.termination_date IS NOT NULL AND a.entry_date > e.termination_date)`,
  );
  assert.equal(paidForNothing[0].n, 0, "attendance outside the employee's service");
  const leaveOutside = await db.query<Row>(
    `SELECT COUNT(*)::int AS n FROM leaves l JOIN employees e ON e.id=l.employee_id AND e.project_id=l.project_id
      WHERE l.start_date < e.hire_date OR (e.termination_date IS NOT NULL AND l.end_date > e.termination_date)`,
  );
  assert.equal(leaveOutside[0].n, 0, "leave outside the employee's service");

  // ── No document predates its project: the office cannot have paid a bill for a site that did not
  //    exist yet. ──
  for (const table of [
    'receipts',
    'expenses',
    'advances',
    'revenue',
    'exchange',
    'contracts',
    'attendance',
  ]) {
    const early = await db.query<Row>(
      `SELECT COUNT(*)::int AS n FROM ${table} t JOIN projects p ON p.id=t.project_id WHERE t.entry_date < p.start_date`,
    );
    assert.equal(early[0].n, 0, `${table} dated before its project started`);
  }
});
