import assert from 'node:assert/strict';
import test from 'node:test';
import { openDb, migrate, type Database, type Sql } from '../server/db';
import { clearData, fillSamples, initialize } from '../server/seed';

/**
 * The temporary screen in Settings has three buttons and each one must leave a different office:
 * «نصب نمونه» a filled ledger, «حذف نمونه» an empty ledger with the office's own card, «صفر کردن» a
 * blank installation. All three share `clearData`, so the three shapes are asserted here once.
 */
const count = async (sql: Sql, table: string) =>
  Number((await sql.query(`SELECT COUNT(*)::integer AS n FROM ${table}`))[0].n);

async function office(): Promise<{ db: Database; admin: number }> {
  const db = await openDb({ path: 'memory://' });
  await migrate(db);
  await initialize(db, false, { localSetup: true });
  await db.exec("INSERT INTO users(username,name,password_hash,role) VALUES('qa','QA','x','super_admin')");
  const [user] = await db.query<{ id: number }>("SELECT id FROM users WHERE username='qa'");
  return { db, admin: user.id };
}

test('the temporary data screen: fill, clear and reset leave three different offices', async (t) => {
  const { db, admin } = await office();
  t.after(() => db.close());

  // A first office, so «clear» is not trivially empty.
  await db.transaction((sql) => fillSamples(sql, admin));
  // The first pass writes nineteen hand-written receipts; the second pass adds ordinary volume on top
  // so every list pages. The exact total is asserted below, after a clean fill.
  assert.ok((await count(db, 'receipts')) >= 19);
  const projects = await count(db, 'projects');
  assert.equal(projects, 3);

  // «حذف نمونه»: every ledger is empty, the people and the company card stay.
  await db.transaction((sql) => clearData(sql, { samples: false }));
  for (const table of ['projects', 'receipts', 'expenses', 'kahta', 'contracts', 'machinery'])
    assert.equal(await count(db, table), 0, `${table} is emptied`);
  assert.equal(await count(db, 'users'), 1, 'the person who pressed the button keeps their account');
  assert.equal(await count(db, 'user_projects'), 0, 'no assignment points at a deleted project');
  assert.ok((await count(db, 'categories')) > 0, 'the category list survives');
  const [kept] = await db.query<{ name: string }>('SELECT name FROM company WHERE id=1');
  assert.match(kept.name, /بنیاد/, 'clearing samples leaves the office card as it was');

  // «صفر کردن»: the same empties, and the company card goes back to a blank form.
  await db.transaction((sql) => clearData(sql, { samples: false, company: true }));
  const [blank] = await db.query<{ name: string; address: string | null; file_id: string | null }>(
    'SELECT name,address,file_id FROM company WHERE id=1',
  );
  assert.equal(blank.address, null);
  assert.equal(blank.file_id, null);

  // «نصب نمونه» on an empty office writes the whole ledger again, with fresh ids.
  await db.transaction((sql) => clearData(sql, { samples: true }));
  assert.equal(await count(db, 'projects'), 3);
  // Nineteen hand-written receipts plus twenty-six ordinary ones.
  assert.equal(await count(db, 'receipts'), 45);
  // Twenty-five from the first pass, plus fifty-two ordinary ones less the two the passing run
  // leaves out of the loop.
  assert.equal(await count(db, 'expenses'), 51);
  assert.ok((await count(db, 'kahta')) >= 4, 'accounts of the sample office are there');
  // The samples address categories by their fixed ids, so filling twice must still work.
  await db.transaction((sql) => clearData(sql, { samples: true }));
  assert.equal(await count(db, 'projects'), 3);
  const [first] = await db.query<{ id: number }>('SELECT MIN(id) AS id FROM projects');
  assert.ok(first.id > 3, 'the second fill does not reuse ids that counters or activity may hold');
});

test('the sample office covers every section, and the lists are long enough to page', async (t) => {
  const { db, admin } = await office();
  t.after(() => db.close());
  await db.transaction((sql) => fillSamples(sql, admin));

  // Every module the app can list. A section with no rows cannot be tried at all: the screen shows
  // its empty state and the reader learns nothing about what the page does. This is the contract the
  // samples exist for, so it is asserted section by section rather than as a total.
  const sections: [string, string][] = [
    ['receipts', 'رسیدها'],
    ['expenses', 'مصارف'],
    ['kahta', 'حساب‌ها'],
    ['advances', 'پیش‌پرداخت‌ها'],
    ['revenue', 'عواید'],
    ['exchange', 'صرافی'],
    ['customers', 'مشتریان'],
    ['contracts', 'قراردادها'],
    ['settlements', 'تسویه‌ها'],
    ['machinery', 'ماشین‌آلات'],
    ['machine_logs', 'لوگ‌بوک'],
    ['employees', 'کارمندان'],
    ['leaves', 'رخصتی‌ها'],
    ['payroll', 'معاش'],
    ['projects', 'پروژه‌ها'],
    ['categories', 'دسته‌ها'],
    ['sarafi', 'صرافی'],
  ];
  for (const [table, label] of sections)
    assert.ok(await count(db, table), `${label} (${table}) has sample rows`);

  // The smallest page the app offers is 25. A list of six never shows a second page, so the counter,
  // the jump box and the cursor were never exercised by the samples at all.
  //
  // Fourteen more sections used to sit between one and seven rows — advances, revenue, machinery,
  // contracts, customers, projects, exchange — so the pager appeared with a single page and the
  // status and ownership filters beside it had nothing to choose between. A reader who is shown a
  // pager on a list of three concludes the pager is broken, which is exactly what happened: the
  // report was «pagination does not work». Every section that offers a pager now has enough rows to
  // reach a second page.
  for (const table of [
    'receipts',
    'expenses',
    'machine_logs',
    'attendance',
    'payroll',
    'employees',
    'advances',
    'revenue',
    'machinery',
    'contracts',
    'customers',
    'kahta',
  ])
    assert.ok(
      (await count(db, table)) > 25,
      `${table} is long enough to show a second page (has ${await count(db, table)})`,
    );

  // The slips must be arithmetic the office can follow, not invented numbers: the gross is the salary
  // prorated over the days actually paid, and the net is that gross with the deductions taken and the
  // additions put back. The divisor is the length of the month in the slip, so it is computed here the
  // same way the generator does rather than assumed to be thirty.
  const [wrongGross] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll p
      WHERE p.paid_days > 0
        AND p.gross <> round(p.salary::numeric * p.paid_days
              / extract(day FROM (date_trunc('month', (p.pay_month || '-01')::date) + interval '1 month - 1 day')))::bigint`,
  );
  assert.equal(wrongGross.n, 0, 'gross is the salary prorated over the days paid');
  const [wrongNet] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll
      WHERE net <> gross - deductions - tax - advance + additions + topup`,
  );
  assert.equal(wrongNet.n, 0, 'net is gross less deductions and plus additions');
  // And the slips must follow the attendance: a worker marked present — or on paid leave — on n days in
  // a month has a slip for n days. Two legitimate exceptions, both of which the generator is supposed to make, so the
  // query allows exactly those and nothing else:
  //   • someone hired mid-month is not paid for the days before they started;
  //   • someone who has left is not paid past their last day.
  const [unpaid] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll p
       JOIN employees e ON e.id = p.employee_id
      WHERE p.paid_days <> LEAST(
              (SELECT COUNT(*) FROM attendance a
                WHERE a.employee_id = p.employee_id AND a.status IN ('present','leave')
                  AND to_char(a.entry_date,'YYYY-MM') = p.pay_month),
              -- The days of the month that fall inside the person's employment.
              (SELECT COUNT(*) FROM generate_series(
                        make_date(substr(p.pay_month,1,4)::int, substr(p.pay_month,6,2)::int, 1),
                        (date_trunc('month', (p.pay_month || '-01')::date) + interval '1 month - 1 day')::date,
                        interval '1 day') AS d(day)
                WHERE (e.hire_date IS NULL OR d.day >= e.hire_date)
                  AND (e.termination_date IS NULL OR d.day <= e.termination_date)))`,
  );
  assert.equal(unpaid.n, 0, 'paid days are the days the attendance records, inside the employment');

  // Three months of pay, so the month filter has something to filter.
  const [months] = await db.query<{ n: number }>(
    'SELECT COUNT(DISTINCT pay_month)::integer AS n FROM payroll',
  );
  assert.ok(months.n >= 3, 'payroll covers more than one month');
});
