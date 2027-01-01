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
  // A category is the project's own now, so clearing the projects leaves none — a project written
  // later opens with its own default list.
  assert.equal(await count(db, 'categories'), 0, 'no category outlives its project');
  const [kept] = await db.query<{ name: string }>('SELECT name FROM company WHERE id=1');
  // The sample office wrote its own company name; clearing the samples leaves that card alone.
  assert.match(kept.name, /هارون خپلواک/, 'clearing samples leaves the office card as it was');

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
    ['advances', 'پیش‌پرداخت‌ها'],
    ['revenue', 'عواید'],
    ['credits', 'اجراأت و جمع'],
    // The currency desk, the machine logbook and «حاضری و کارکرد» are gone from the interface. Their
    // tables and the rows already in them still exist and must still be read by a repair, so they are
    // not asserted as «sample sections» — a sample the office cannot open teaches nothing.
    ['contracts', 'قراردادها'],
    ['machinery', 'ماشینری'],
    ['payroll', 'معاشات و کرایه ماشینری'],
    ['projects', 'پروژه‌ها'],
    ['categories', 'دسته‌ها'],
    ['sarafi', 'تمویل‌کننده'],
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
    'credits',
    'payroll',
    'advances',
    'revenue',
    'machinery',
    'contracts',
  ])
    assert.ok(
      (await count(db, table)) > 25,
      `${table} is long enough to show a second page (has ${await count(db, table)})`,
    );

  // The slips must be arithmetic the office can follow, not invented numbers: the money is the figure
  // the party's own file carries — a worker's monthly salary, a machine's monthly hire — divided over
  // the month and multiplied by what was worked. A worker's month is the length of the month he was
  // paid for; a machine's is the 252 hours the office counts in a month. The counts and the money are
  // stored in hundredths alike, so the divisor carries the hundred too.
  const [wrongGross] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll
      WHERE gross <> CASE basis
        WHEN 'monthly' THEN round(wage * days / (month_days * 100.0))::bigint
        WHEN 'hourly' THEN round(wage * hours / (standard_hours * 100.0))::bigint
        ELSE wage END`,
  );
  assert.equal(wrongGross.n, 0, 'the gross is the file’s figure prorated by the days or the hours');
  const [wrongNet] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll
      WHERE net <> gross - deductions - tax + additions + topup`,
  );
  assert.equal(wrongNet.n, 0, 'net is gross less deductions and tax, plus additions and top-up');
  // Every wage is paid to an account of its own project, and its days stay inside the month it names:
  // a slip for 31 days in a thirty-day month would be a typo the form itself would refuse.
  const [stray] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll p
      WHERE p.party_account IS NULL
         OR NOT EXISTS (SELECT 1 FROM kahta k
                         WHERE k.id = p.party_account AND k.project_id = p.project_id)`,
  );
  assert.equal(stray.n, 0, 'a wage is paid into an account of its own project');
  const [overpaid] = await db.query<{ n: number }>(
    `SELECT COUNT(*)::integer AS n FROM payroll
      WHERE days > 31 * 100`,
  );
  assert.equal(overpaid.n, 0, 'no slip claims more days than any month has');

  // Three months of pay, so the month filter has something to filter.
  const [months] = await db.query<{ n: number }>(
    'SELECT COUNT(DISTINCT pay_month)::integer AS n FROM payroll',
  );
  assert.ok(months.n >= 3, 'payroll covers more than one month');
});
