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
  assert.equal(await count(db, 'receipts'), 19);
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
  assert.equal(await count(db, 'receipts'), 19);
  // Twelve approved and two pending rows per project, plus the machine's rent in the first one.
  assert.equal(await count(db, 'expenses'), 25);
  assert.ok((await count(db, 'kahta')) >= 4, 'accounts of the sample office are there');
  // The samples address categories by their fixed ids, so filling twice must still work.
  await db.transaction((sql) => clearData(sql, { samples: true }));
  assert.equal(await count(db, 'projects'), 3);
  const [first] = await db.query<{ id: number }>('SELECT MIN(id) AS id FROM projects');
  assert.ok(first.id > 3, 'the second fill does not reuse ids that counters or activity may hold');
});
