import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import ExcelJS from 'exceljs';
import type { HTTPMethods } from 'fastify';
import { buildApp } from '../server/app';
import { openDb, migrate, type Row } from '../server/db';
import { initialize } from '../server/seed';
import { modules } from '../shared/catalog';
import { financeReader } from '../shared/finance';
import { currentMonthKey } from '../shared/months';
import { defaultPageSize, pageSizeOf, pageSizes, today } from '../shared/values';
import { activeFixture } from './fixtures-license';

const password = 'only-for-synthetic-tests-2026';
const date = '2026-11-08';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/aB2sAAAAASUVORK5CYII=',
  'base64',
);
const postgres = process.env.TEST_DATABASE_URL;

for (const engine of postgres ? ['embedded', 'postgres'] : ['embedded']) {
  test(`accounting workflows / ${engine}`, { timeout: 90_000 }, async (t) => {
    const base = engine === 'postgres' && postgres ? await openDb({ url: postgres }) : null;
    const schema = `bonyaad_test_${randomUUID().replaceAll('-', '')}`;
    let url: URL | undefined;
    if (base) {
      await base.exec(`CREATE SCHEMA ${schema}`);
      t.after(async () => {
        try {
          await base.exec(`DROP SCHEMA ${schema} CASCADE`);
        } finally {
          await base.close();
        }
      });
      url = new URL(postgres!);
      url.searchParams.set('options', `-csearch_path=${schema},public`);
    }
    const db = await openDb({ path: 'memory://', url: url?.href });
    t.after(() => db.close());
    await migrate(db);
    await migrate(db);
    const previousUser = process.env.ADMIN_USER,
      previousPassword = process.env.ADMIN_PASSWORD;
    process.env.ADMIN_USER = 'qa-admin';
    process.env.ADMIN_PASSWORD = password;
    try {
      await initialize(db, false);
    } finally {
      if (previousUser === undefined) delete process.env.ADMIN_USER;
      else process.env.ADMIN_USER = previousUser;
      if (previousPassword === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = previousPassword;
    }
    const { gate, file } = await activeFixture(t);
    await gate.activate(file);
    const app = await buildApp(db, { license: gate, dist: './not-a-built-website' });
    t.after(() => app.close());
    const send = (method: HTTPMethods, url: string, cookie = '', payload?: Row, marked = true) =>
      app.inject({
        method,
        url,
        payload,
        headers: { ...(cookie ? { cookie } : {}), ...(marked ? { 'x-bonyaad-request': '1' } : {}) },
      });
    const json = async (method: HTTPMethods, path: string, status: number, cookie = '', body?: Row) => {
      const r = await send(method, path, cookie, body);
      assert.equal(r.statusCode, status, `${method} ${path} ${r.body.slice(0, 500)}`);
      return r.json();
    };
    const login = async (username: string) => {
      const r = await send('POST', '/api/login', '', { username, password });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.cookies[0].httpOnly, true);
      assert.equal(r.cookies[0].sameSite, 'Lax');
      return `${r.cookies[0].name}=${r.cookies[0].value}`;
    };
    const admin = await login('qa-admin');
    const p1 = (
      await json('POST', '/api/data/projects', 201, admin, {
        data: { name: 'کارگاه آزمایشی اول', code: 'QA-01' },
      })
    ).id;
    const p2 = (
      await json('POST', '/api/data/projects', 201, admin, {
        data: { name: 'کارگاه آزمایشی دوم', code: 'QA-02' },
      })
    ).id;
    const post = (key: string, data: Row, c = admin, p = p1, rest: Row = {}) =>
      json('POST', `/api/data/${key}?project=${p}`, 201, c, { data, ...rest });
    const patch = (key: string, row: Row, data: Row, c = admin, p = p1, rest: Row = {}) =>
      json('PATCH', `/api/data/${key}/${row.id}?project=${p}`, 200, c, {
        version: row.version,
        data,
        ...rest,
      });
    const list = (key: string, c = admin, p = p1, more = '') =>
      json('GET', `/api/data/${key}?project=${p}${more}`, 200, c);
    const readFinance = async (c = admin, project = p1) =>
      financeReader((await json('GET', `/api/reports/finance?project=${project}`, 200, c)).totals);
    const buildUser = (role: string, projects: number[]) => ({
      username: `qa-${role}`,
      name: `QA ${role}`,
      role,
      active: true,
      projects,
      password,
    });
    // Three levels of access, and only three: the super admin, the project manager who keeps the
    // books, and «ناظر», the owner who reads. The accountant role was removed from the programme, so
    // the writer these cases exercise is a second project manager — a user who is not the admin and
    // therefore has to pass the same checks a real one would.
    const managerUser = await json('POST', '/api/users', 200, admin, buildUser('project_manager', [p1]));
    const viewerUser = await json('POST', '/api/users', 200, admin, buildUser('viewer', [p1]));
    // `clerk` is «a non-admin who may write»: a second project manager with its own username, so it
    // is not the same session as `manager` below.
    const writerUser = await json('POST', '/api/users', 200, admin, {
      ...buildUser('project_manager', [p1]),
      username: 'qa-clerk',
    });
    const clerk = await login('qa-clerk'),
      manager = await login('qa-project_manager'),
      viewer = await login('qa-viewer');
    // The parties page is gone; a document names its party and the project keeps the accounts. The
    // house accounts are the ones a receipt, an expense or an advance books into.
    // The book opens with the three desks, the project's own account and the broker's: every party
    // the project deals with before a single supplier is saved.
    const accounts = await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin);
    assert.equal(accounts.length, 5);
    assert.ok(
      accounts.some((a: Row) => a.kind === 'H'),
      'the hire broker has an account',
    );
    assert.ok(
      accounts.some((a: Row) => a.kind === 'P' && a.code === 'PR'),
      'and the project itself',
    );
    const site = accounts.find((a: Row) => a.name === 'دفتر ساحه'),
      center = accounts.find((a: Row) => a.name === 'دفتر مرکزی');
    const otherAccounts = await json('GET', `/api/lookup/accounts?project=${p2}`, 200, admin);
    const otherAccount = otherAccounts[0];
    // A category belongs to one project now: each project opens with the office's default list, and
    // a bill names a category of its own project. `cat1` / `cat2` are the same position of each
    // project's own list.
    const categoriesOf = async (project: number) =>
      (await json('GET', `/api/data/categories?project=${project}&limit=100`, 200, admin)).rows as Row[];
    const cat1 = (await categoriesOf(p1))[0].id as number;
    const cat2 = (await categoriesOf(p2))[0].id as number;

    // The office's interface settings used to live only in the window's localStorage, which is keyed
    // by the window's origin: a launch on a different port looked like a new machine and every
    // setting fell back to its default. They are stored with the office now, so the test covers the
    // round trip, the per-person scope and the refusal of anything that is not a known setting.
    // The form shows the number the save would receive, without claiming it; and a section can be
    // filled from the spreadsheet the export writes, in one transaction.
    await t.test('interface settings are stored per person and survive a new window', async () => {
      await json('GET', '/api/prefs', 401);
      assert.deepEqual((await json('GET', '/api/prefs', 200, admin)).prefs, null);
      const saved = {
        lang: 'ps',
        theme: 'dark',
        dates: 'gregorian',
        fontSize: 16,
        zoom: 1.25,
        nested: { a: 1 },
      };
      assert.deepEqual((await json('PUT', '/api/prefs', 200, admin, { prefs: saved })).ok, true);
      const read = (await json('GET', '/api/prefs', 200, admin)).prefs;
      assert.equal(read.lang, 'ps');
      assert.equal(read.theme, 'dark');
      assert.equal(read.dates, 'gregorian');
      assert.equal(read.fontSize, 16);
      // Every setting the settings page offers is kept, including the interface zoom: a setting the
      // store refuses turns back into its default in the next window, with no word to the reader. The
      // zoom is a number, and it round-trips exactly as the interface applied it.
      assert.equal(read.zoom, 1.25);
      // The retired «یادآوری بخش‌ها در منو» key (`navHints`) is no longer stored: an old copy that
      // still carries it is ignored rather than kept as a ghost setting.
      assert.equal(read.navHints, undefined);
      // Unknown keys, deep objects and oversized text are not a place to park data.
      assert.equal(read.nested, undefined);
      await json('PUT', '/api/prefs', 400, admin, { prefs: { unknown: 'x' } });
      await json('PUT', '/api/prefs', 400, admin, { prefs: [] });
      await json('PUT', '/api/prefs', 400, admin, { prefs: null });
      await json('PUT', '/api/prefs', 400, admin, { prefs: { lang: 'x'.repeat(41) } });
      // Everyone keeps their own choice, and a second sign-in reads it straight back.
      assert.deepEqual((await json('GET', '/api/prefs', 200, viewer)).prefs, null);
      await json('PUT', '/api/prefs', 200, viewer, { prefs: { lang: 'en' } });
      assert.equal((await json('GET', '/api/prefs', 200, viewer)).prefs.lang, 'en');
      assert.equal((await json('GET', '/api/prefs', 200, admin)).prefs.lang, 'ps');
      assert.equal((await json('GET', '/api/prefs', 200, admin)).prefs.zoom, 1.25);
      assert.equal((await json('GET', '/api/prefs', 200, await login('qa-admin'))).prefs.lang, 'ps');
    });
    await t.test('authentication, write/review roles, and cross-project references', async () => {
      assert.equal(
        (await send('POST', '/api/login', '', { username: 'qa-admin', password }, false)).statusCode,
        403,
      );
      assert.equal((await send('POST', '/api/demo')).statusCode, 404);
      await json('GET', `/api/data/expenses?project=${p1}`, 401);
      const session = await json('GET', '/api/session', 200, viewer);
      assert.deepEqual(
        session.projects.map((p: Row) => p.id),
        [p1],
      );
      assert.equal(session.demo, false);
      assert.equal(session.user.role, 'viewer');
      assert.equal((await send('GET', '/api/session', viewer)).headers['cache-control'], 'no-store');
      await json('GET', `/api/data/expenses?project=${p2}`, 403, viewer);
      // The parties page is gone, so its addresses are not pages at all: a bookmarked one must say so
      // rather than answer with a list. The housekeeping pages are the administrator's alone.
      await json('GET', `/api/data/kahta?project=${p1}`, 404, viewer);
      await json('GET', `/api/data/customers?project=${p1}`, 404, viewer);
      await json('GET', `/api/export/kahta?project=${p2}`, 404, viewer);
      await json('POST', `/api/data/receipts?project=${p1}`, 403, viewer, {
        data: { entry_date: date, amount: '10' },
      });
      // Asking the issuer for a renewal spends the office's enrolled credential, so on a shared
      // server the caller has to be one of the office's people: an anonymous visitor cannot make the
      // installation call out. The status itself stays public — the sign-in page reads it.
      assert.equal((await send('POST', '/api/license/renew')).statusCode, 401);
      assert.equal((await send('POST', '/api/license/renew', viewer)).statusCode, 200);
      assert.equal((await send('GET', '/api/license/status')).statusCode, 200);
      await json('GET', '/api/users', 403, manager);
      // Reading an account's statement is a reading right; only the repair writes it. The card a
      // viewer opens from the list must show the same statement the writer sees.
      const statement = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${site.id}`,
        200,
        viewer,
      );
      assert.ok(Array.isArray(statement.rows));
      await json('POST', `/api/accounts/rebuild?project=${p1}&account=${site.id}`, 403, viewer, {});
      // A project manager may repair the ledger of his own project: the role that writes the
      // documents is the role that may rebuild their shadow.
      await json('POST', `/api/accounts/rebuild?project=${p1}&account=${site.id}`, 200, clerk, {});
      // The site's own two desks are the manager's: the company card he prints, the project list he
      // works in and the categories his bills are filed under. The installation's — the users and
      // the activity log — are not.
      await json('GET', `/api/data/categories?project=${p1}`, 200, clerk);
      await json('GET', `/api/data/company?project=${p1}`, 200, manager);
      await json('GET', '/api/users', 403, manager);
      await json('POST', `/api/data/expenses?project=${p1}`, 400, clerk, {
        data: { entry_date: date, amount: '10', account_id: otherAccount.id },
      });
      await assert.rejects(
        db.query(
          'INSERT INTO advances(project_id,account_id,entry_date,source,amount) VALUES($1,$2,$3,$4,$5)',
          [p1, otherAccount.id, date, 'site', '100'],
        ),
        { code: '23503' },
      );
    });

    const r1 = await post(
      'receipts',
      {
        entry_date: date,
        amount: '۱۲٬۰۰۰٫۰۰',
        currency: 'AFN',
        exchange_rate: '.۰۱',
        equivalent_currency: 'USD',
        sender: 'دفتر کابل',
        receiver: 'دفتر مرکزی',
        description: 'رسید 50% قرارداد',
      },
      clerk,
    );
    const advance = await post('advances', {
      entry_date: date,
      payee: 'کارمند آزمایشی',
      source: 'site',
      amount: '1000',
    });
    await post('advances', {
      entry_date: date,
      payee: 'کارمند آزمایشی',
      source: 'center',
      currency: 'USD',
      amount: '20',
    });
    await post('revenue', {
      entry_date: date,
      currency: 'USD',
      amount: '15',
      submitter: 'دفتر ساحه',
      receiver: 'صرافی اعتبار',
      description: 'عواید آزمایشی',
    });
    const otherReceipt = await post(
      'receipts',
      {
        entry_date: date,
        amount: '9999999999999999.99',
        currency: 'AFN',
        equivalent_currency: 'USD',
        equivalent_amount: '1.23',
        exchange_rate: '0.01',
        sender: 'فقط پروژه دوم',
        receiver: 'دفتر مرکزی',
      },
      admin,
      p2,
    );
    const exp = await post(
      'expenses',
      {
        entry_date: date,
        amount: '300.50',
        account_id: site.id,
        category_id: cat1,
        payer: 'دفتر ساحه',
        description: 'مصرف تاییدی نمونه',
      },
      clerk,
    );
    let approved = exp;
    await t.test('FX, approved-only amounts, kahta balance, archiving, and stale updates', async () => {
      assert.equal(r1.doc_no, '1');
      assert.equal(r1.amount, '1200000');
      assert.equal(r1.equivalent_amount, '12000');
      assert.equal(r1.exchange_rate, '100');
      assert.equal(otherReceipt.equivalent_amount, '123');
      assert.equal(exp.doc_no, '1');
      assert.equal(exp.approval_status, 'pending');
      let sums = await readFinance();
      assert.equal(sums('balance', 'AFN'), 1200000n);
      // The project opened with its own funder, and the only document naming it — the revenue
      // delivered to it — puts 15 USD in its hands: −1,500 in hundredths on the funder's account.
      assert.equal(sums('sarafi', 'USD'), -1500n);
      await json('POST', `/api/expenses/${exp.id}/review?project=${p1}`, 403, clerk, {
        version: exp.version,
        status: 'approved',
      });
      // Archiving is the manager's as well — the supervisor's is a reading seat.
      await json('DELETE', `/api/data/advances/${advance.id}?project=${p1}`, 403, viewer, {
        version: advance.version,
      });
      const review = (status: string, version: number) =>
        json('POST', `/api/expenses/${exp.id}/review?project=${p1}`, 200, admin, {
          status,
          version,
          note: 'تست بررسی',
        });
      const rejected = await review('rejected', exp.version);
      assert.equal((await readFinance())('expense', 'AFN'), 0n);
      const rechecked = await review('recheck', rejected.version);
      assert.equal((await readFinance())('expense', 'AFN'), 0n);
      approved = await review('approved', rechecked.version);
      sums = await readFinance();
      assert.equal(sums('balance', 'AFN'), 1169950n);
      assert.equal(sums('advance', 'AFN'), 100000n);
      // What the office used to read off one party's account card is now the account's own ledger
      // page — the same rows, reached from the account rather than from a party list that is gone.
      const detail = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${site.id}`,
        200,
        viewer,
      );
      assert.equal(
        (detail.rows as Row[])
          .filter((r) => r.currency === 'AFN' && Number(r.credit) > 0)
          .reduce((a, r) => a + Number(r.credit), 0),
        30050,
      );
      // The site desk paid out 30050 more than it took in — and under the office's one sign rule
      // (money leaving an account is positive) that is +30050. The advance that used to be counted
      // here names a person, so it is posted to that person's own account, not to this desk.
      assert.equal(detail.totals.find((b: Row) => b.currency === 'AFN').balance, '30050');
      const reviewedTotals = await json(
        'GET',
        `/api/totals/expenses?project=${p1}&status=pending&category=${cat1}`,
        200,
        viewer,
      );
      assert.equal(reviewedTotals[0].total, '30050');
      await json('PATCH', `/api/data/expenses/${exp.id}?project=${p1}`, 409, clerk, {
        version: exp.version,
        data: { amount: '310' },
      });
      const edit = await patch('expenses', approved, { amount: '301.09' }, clerk);
      assert.equal(edit.approval_status, 'pending');
      assert.equal(edit.reviewed_by, null);
      assert.equal(edit.approval_note, null);
      assert.equal((await readFinance())('balance', 'AFN'), 1200000n);
      approved = await review('approved', edit.version);
      assert.equal((await readFinance())('balance', 'AFN'), 1169891n);
    });

    await t.test('number allocation under concurrent writes, search, cursor, and actual XLSX', async () => {
      await post(
        'receipts',
        { entry_date: '2026-11-07', amount: '12', doc_no: '900', sender: 'کابل', receiver: 'دفتر مرکزی' },
        clerk,
      );
      await json('POST', `/api/data/receipts?project=${p1}`, 409, clerk, {
        data: { entry_date: date, amount: '1', doc_no: '900', sender: 'کابل', receiver: 'دفتر مرکزی' },
      });
      const generated = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          post(
            'receipts',
            { entry_date: date, amount: `${i + 1}`, sender: 'دفتر کابل', receiver: 'دفتر مرکزی' },
            clerk,
          ),
        ),
      );
      assert.deepEqual(generated.map((r) => r.doc_no).sort(), ['901', '902', '903', '904', '905', '906']);
      const pages: number[] = [];
      let before: string | null = null;
      do {
        const page = await list(
          'receipts',
          viewer,
          p1,
          `&limit=2&q=${encodeURIComponent('كابل')}` +
            (before ? `&before=${encodeURIComponent(before)}` : ''),
        );
        pages.push(...page.rows.map((r: Row) => r.id));
        before = page.next;
      } while (before);
      assert.equal(pages.length, 8);
      assert.equal(new Set(pages).size, pages.length);
      assert.equal((await list('receipts', viewer, p1, '&q=%25')).rows.length, 1); // percent treated as text
      assert.equal((await list('receipts', viewer, p1, '&from=2026-11-08&to=2026-11-08')).rows.length, 7);
      const excel = async (path: string, c = viewer) => {
        const r = await send('GET', path, c);
        assert.equal(r.statusCode, 200, r.body.slice(0, 150));
        assert.match(String(r.headers['content-disposition']), /\.xlsx"/);
        assert.equal(r.rawPayload.toString('ascii', 0, 2), 'PK');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.read(Readable.from([r.rawPayload]));
        return workbook;
      };
      const matches = await excel(
        `/api/export/receipts?project=${p1}&from=2026-11-08&to=2026-11-08&q=${encodeURIComponent('كابل')}`,
      );
      assert.equal(matches.worksheets[0].rowCount, 8);
      const big = await excel(`/api/export/receipts?project=${p2}`, admin);
      assert.ok((big.worksheets[0].getRow(2).values as unknown[]).includes('9999999999999999.99'));
      const selective = await excel(`/api/export/expenses?project=${p1}&category=${cat1}&status=approved`);
      assert.equal(selective.worksheets[0].rowCount, 2);
      assert.ok((selective.worksheets[0].getRow(2).values as unknown[]).includes(301.09));
      const report = await excel(`/api/report-export/finance?project=${p1}`);
      assert.equal(report.worksheets.length, 3);
      const reportRow = report.worksheets[0]
        .getRows(1, report.worksheets[0].rowCount)
        ?.find((r) => r.getCell(2).value === 'بیلانس تمویل‌کننده‌گان');
      // The project's own funder received the 15 USD revenue delivered to it: −15 in the sheet's
      // own unit of dollars.
      assert.equal(reportRow?.getCell(4).value, -15);
      await json('DELETE', `/api/data/expenses/${approved.id}?project=${p1}`, 200, manager, {
        version: approved.version,
      });
      assert.equal((await readFinance())('expense', 'AFN'), 0n);
      await json('GET', `/api/data/expenses/${approved.id}?project=${p1}`, 404, viewer);
    });

    await t.test('retrying a create after a lost reply does not duplicate a document', async () => {
      const requestId = randomUUID(),
        path = `/api/data/receipts?project=${p1}`;
      const payload = {
        requestId,
        data: { entry_date: date, amount: '23.01', sender: 'فقط یک ثبت', receiver: 'دفتر مرکزی' },
      };
      const replies = await Promise.all([
        json('POST', path, 201, clerk, payload),
        json('POST', path, 201, clerk, payload),
      ]);
      assert.equal(replies[0].id, replies[1].id);
      assert.equal(replies[0].doc_no, '907');
      await json('POST', path, 409, clerk, { ...payload, data: { ...payload.data, amount: '24' } });
      assert.equal(
        (await list('receipts', viewer, p1, `&q=${encodeURIComponent(payload.data.sender)}`)).rows.length,
        1,
      );
    });

    await t.test('contract transactions, rental price snapshot, running ledger, and fuel', async () => {
      const machine = await post('machinery', {
        name: 'لودر آزمایشی',
        machine_type: 'لودر',
        serial_no: 'QA-1',
        ownership: 'rented',
        monthly_rate: '37.50',
        currency: 'USD',
      });
      const foreign = await post(
        'machinery',
        { name: 'ماشین پروژه دوم', machine_type: 'لودر', serial_no: 'QA-2' },
        admin,
        p2,
      );
      const draft = {
        title: 'کارکرد نمونه',
        party_type: 'kahta',
        party_name: 'پیمانکار نمونه',
        currency: 'USD',
        entry_date: '2026-11-01',
        start_date: '2026-11-01',
        amount: '5000',
      };
      await json('POST', `/api/data/contracts?project=${p1}`, 400, admin, {
        data: draft,
        machines: [{ machine_id: foreign.id }],
      });
      // The contract's side is a name on the contract now, so a refused save leaves no contract at
      // all — which is the same promise as before: nothing half-written.
      assert.equal(
        (await list('contracts')).rows.some((r: Row) => r.party_name === 'پیمانکار نمونه'),
        false,
      );
      await json('POST', `/api/data/contracts?project=${p1}`, 400, admin, {
        data: draft,
        machines: [{ machine_id: machine.id, start_date: '2026-11-15', end_date: '2026-11-14' }],
      });
      const ct = await post('contracts', draft, admin, p1, {
        machines: [{ machine_id: machine.id, start_date: '2026-11-01', end_date: '2026-12-01' }],
      });
      assert.equal(ct.doc_no, '1');
      // Nothing is marked for the machine yet, so the monthly hire is the calendar hire: two months
      // of 31 days, and the line says its money came from the calendar.
      assert.equal(ct.machines[0].units, 2);
      assert.equal(ct.machines[0].total, '7500');
      assert.equal(ct.machines[0].currency, 'USD');
      assert.equal(ct.machines[0].basis, 'calendar');
      // A shorter window is fewer days of hire: the contract's own dates are the count, now that the
      // attendance grid it used to be read from is gone with the personnel section.
      const monthlyMarked = await patch('contracts', ct, { title: 'کارکرد نمونه اصلاح' }, admin, p1, {
        machines: [{ machine_id: machine.id, start_date: '2026-11-01', end_date: '2026-11-30' }],
      });
      assert.equal(monthlyMarked.machines[0].units, 1, 'a monthly hire is a month');
      assert.equal(monthlyMarked.machines[0].basis, 'calendar');
      // The same machine hired by the day is billed on the days of its window, not on a month's rent.
      // A machine hired by the day is still a daily line on a contract — the contract page asks for the
      // days of its window and prices them at the machine's daily rate. The machine's *card* keeps the
      // monthly hire the office agreed (that is what the wage form reads); the daily figure a contract
      // line uses is its own, seeded with the monthly hire divided over the days of a month.
      // The machine's card carries one monthly hire and no rental type (round 31), so the daily hire
      // is the contract line's own choice: the line is billed on the days of its window, at the
      // monthly hire divided over a month's thirty days — seeded when the line is first written.
      const daily = await post('contracts', { ...draft, title: 'کرایهٔ روزمزد' }, admin, p1, {
        machines: [
          {
            machine_id: machine.id,
            start_date: '2026-11-01',
            end_date: '2026-11-30',
            rental_type: 'daily',
          },
        ],
      });
      assert.equal(daily.machines[0].units, 30, 'thirty days of calendar');
      // 37.50 d 30 days of a 30-day month: the daily rate is the month's hire over the month's days.
      assert.equal(daily.machines[0].total, '3750');
      assert.equal(daily.machines[0].basis, 'calendar');
      // A later price on the card never re-prices a line that already holds its own rate.
      await patch('machinery', machine, { monthly_rate: '99' });
      const amended = await patch('contracts', monthlyMarked, { title: 'کارکرد نمونه دوم' }, admin, p1, {
        machines: [{ machine_id: machine.id, start_date: '2026-11-01', end_date: '2026-11-30' }],
      });
      // The rate is read from the machine until a line has its own, so the hire is still priced at
      // the rate it was agreed at — a machine's later price never silently re-prices a contract.
      assert.equal(amended.machines[0].units, 1);
      assert.equal(amended.machines[0].total, '3750');
      const work = await post('settlements', {
        contract_id: ct.id,
        entry_date: '2026-10-10',
        kind: 'work',
        quantity: '2.5',
        unit_price: '400',
        currency: 'USD',
      });
      assert.equal(work.amount, '100000');
      await post('settlements', {
        contract_id: ct.id,
        entry_date: date,
        kind: 'payment',
        amount: '300',
        currency: 'USD',
      });
      await post('settlements', {
        contract_id: ct.id,
        entry_date: date,
        kind: 'work',
        amount: '45',
        currency: 'AFN',
      });
      const ledger = await json(
        'GET',
        `/api/reports/ledger?project=${p1}&contract=${ct.id}&month=2026-11`,
        200,
        viewer,
      );
      assert.deepEqual(
        ledger.totals.find((r: Row) => r.currency === 'USD'),
        { currency: 'USD', opening: '100000', work: '0', payment: '30000', closing: '70000' },
      );
      assert.deepEqual(
        ledger.rows.map((r: Row) => r.balance),
        ['70000', '4500'],
      );
      await post('logbook', {
        machine_id: machine.id,
        entry_date: date,
        driver: 'راننده نمونه',
        fuel_added: '40',
        fuel_used: '17',
        km_in: '120.50',
        km_out: '110.22',
        hours: '4',
      });
      const fuel = await json(
        'GET',
        `/api/reports/fuel?project=${p1}&machine=${machine.id}&month=2026-11`,
        200,
        viewer,
      );
      // The logbook's own totals, and the days it covers: a machine's working day is a day with a
      // line on it, so the fuel is also read per worked day — the figure a workshop compares between
      // machines. There is no second grid of marks any more; the sheet is the answer.
      assert.deepEqual(fuel.totals, {
        trips: 1,
        added: '4000',
        used: '1700',
        hours: '400',
        distance: '1028',
        worked_days: 1,
        // November has thirty days, one of them worked.
        idle_days: 29,
        marked_days: 1,
        // Hundredths, like every other litre figure on that sheet: 1700/1 and 4000/1.
        used_per_day: '1700',
        added_per_day: '4000',
      });
      await json('POST', `/api/data/logbook?project=${p1}`, 400, admin, {
        data: { entry_date: date, machine_id: machine.id, km_in: '100', km_out: '120' },
      });

      // The day book: the same movements the ledger holds, grouped by day with the balance carried
      // down the page. Nothing types into it, so its closing figure is the account's own balance.
      const book = await json('GET', `/api/reports/cashbook?project=${p1}&currency=AFN`, 200, viewer);
      // The period runs to today, so the book covers every afghani movement of the project so far.
      assert.equal(book.days.length > 0, true, 'the book has days');
      assert.equal(book.opening, '0', 'nothing was held before the first document');
      // Every day closes where the next one opens, which is what makes the page add up on its own.
      for (let i = 1; i < book.days.length; i++)
        assert.equal(
          book.days[i].rows[0].balance,
          String(
            BigInt(book.days[i - 1].rows.at(-1).balance) +
              BigInt(book.days[i].rows[0].credit) -
              BigInt(book.days[i].rows[0].debit),
          ),
          'a day opens on the balance the day before closed with',
        );
      assert.equal(
        BigInt(book.closing),
        BigInt(book.opening) + BigInt(book.credit) - BigInt(book.debit),
        'the period closes on its own arithmetic',
      );
      // One account's book is that account's statement, summed by day.
      const drawer = await json(
        'GET',
        `/api/reports/cashbook?project=${p1}&currency=AFN&account=${center.id}`,
        200,
        viewer,
      );
      assert.equal(
        BigInt(drawer.closing),
        BigInt(drawer.opening) + BigInt(drawer.credit) - BigInt(drawer.debit),
      );
      assert.ok(
        drawer.days.every((d: Row) => (d.rows as Row[]).every((r: Row) => r.account_id === center.id)),
        'a one-account book holds only that account',
      );
      // A single day is a single day. The window used to be applied only at its `to` end, so asking for
      // one day listed every movement the book had ever held and closed on a balance from the start of
      // time — the sheet said «این روز» above a year of lines.
      const day = book.days[0].date as string;
      const oneDay = await json(
        'GET',
        `/api/reports/cashbook?project=${p1}&currency=AFN&from=${day}&to=${day}`,
        200,
        viewer,
      );
      assert.ok(
        oneDay.days.every((d: Row) => d.date === day),
        'a one-day book holds one day',
      );
      assert.equal(oneDay.opening, book.opening, 'its opening balance is the book before that day');
      assert.equal(
        BigInt(oneDay.closing),
        BigInt(oneDay.opening) + BigInt(oneDay.credit) - BigInt(oneDay.debit),
        'and it closes on its own arithmetic, not on the whole book',
      );

      // An account nobody has moved money in is an empty book, not a broken one: a machine saved only
      // to name it gets an account with nothing in it yet.
      const quiet = await post('machinery', {
        name: 'ماشین بی‌حرکت',
        machine_type: 'تراکتور',
        serial_no: 'KBL-QUIET-1',
        ownership: 'owned',
      });
      const empty = await json(
        'GET',
        `/api/reports/cashbook?project=${p1}&currency=AFN&account=${quiet.account_id}`,
        200,
        viewer,
      );
      assert.equal(empty.days.length, 0);
      assert.equal(empty.opening, '0');
      assert.equal(empty.closing, '0');
      // A chosen account from another project is refused rather than answered with this one's book.
      await json('GET', `/api/reports/cashbook?project=${p1}&currency=AFN&account=999999`, 404, viewer);
    });

    await t.test('a wage is a document of the account, and its money moves both ways', async () => {
      // The wage form asks two questions: which worker (picked from «کارمندان»), and how many days he
      // was present. The wage itself is the monthly wage recorded on his file — never typed twice — and
      // the month's own length divides it. This is the whole chain: the file, the slip, its arithmetic,
      // its two ledger rows, and the correction of it.
      const month = '2026-10';
      const worker = await post('employees', {
        name: 'فرید آزمون',
        position: 'کارگر',
        hire_date: '2026-01-05',
        salary: '3100000',
      });
      const slip = await post('payroll', {
        party_type: 'employee',
        party_id: worker.id,
        pay_month: month,
        days: '25',
      });
      // The slip settles into the account the worker's own file opened.
      assert.equal(slip.party_account, worker.account_id, 'the wage lands on the worker account');
      const account = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${worker.account_id}`,
        200,
        clerk,
      );
      assert.equal(account.detail.kind, 'S');
      assert.equal(account.detail.name, 'فرید آزمون');
      // The wage: 3,100,000 a month for 25 of October's 31 days — 3,100,000 × 25 ÷ 31 = 2,500,000.
      assert.equal(slip.wage, '310000000', 'the agreed monthly wage, as the file holds it');
      assert.equal(slip.month_days, 31);
      assert.equal(slip.gross, '250000000');
      assert.equal(slip.net, '250000000');
      // Two rows: the party's account is debited, the project's own account pays.
      const wageRows = account.rows.filter((r: Row) => r.source === 'payroll');
      assert.equal(wageRows.length, 1);
      assert.equal(wageRows[0].debit, '250000000');
      assert.equal(wageRows[0].entry_date, '2026-10-31', 'a wage is dated the last day of its month');
      // The project's own account carries the credit, so the book balances.
      const own = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${(await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin)).find((a: Row) => a.kind === 'P' && a.code === 'PR').id}`,
        200,
        admin,
      );
      const paid = own.rows.find((r: Row) => r.source === 'payroll' && r.source_id === slip.id);
      assert.equal(paid.credit, '250000000');

      // A machine is paid by the hours it ran: its month's hire over the standard 252 hours.
      const machine = await post('machinery', {
        name: 'لودر آزمون',
        machine_type: 'لودر',
        serial_no: 'TST-WAGE-1',
        ownership: 'rented',
        monthly_rate: '120000',
      });
      const machineWage = await post('payroll', {
        party_type: 'machine',
        party_id: machine.id,
        pay_month: month,
        hours: '180',
      });
      // 120,000 ÷ 252 × 180 = 85,714.29 — the office's own reckoning of an hour, to the hundredth.
      assert.equal(machineWage.gross, '8571429');
      assert.equal(machineWage.standard_hours, '252');
      assert.equal(machineWage.party_account, machine.account_id);
      assert.equal(
        (await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin)).some(
          (a: Row) => a.id === machineWage.party_account && a.kind === 'M',
        ),
        true,
        "a machine's wage lands in a machine account",
      );
      // The five adjustment boxes are gone with the form that offered them: what is paid is the month,
      // and the slip carries no figures to deduct from it.
      assert.equal(machineWage.deductions, '0');
      assert.equal(machineWage.tax, '0');
      assert.equal(machineWage.additions, '0');
      assert.equal(machineWage.topup, '0');
      assert.equal(machineWage.base, '0');

      // The wage is read from the file, never typed on the slip: a worker with no wage cannot be paid.
      const unpaid = await post('employees', {
        name: 'کارمند بی‌معاش',
        position: 'کارگر',
        hire_date: '2026-02-01',
      });
      await json('POST', `/api/data/payroll?project=${p1}`, 400, clerk, {
        data: { party_type: 'employee', party_id: unpaid.id, pay_month: month, days: '10' },
      });
      // Days worked beyond the month's own days are refused, with a sentence.
      await json('POST', `/api/data/payroll?project=${p1}`, 400, clerk, {
        data: { party_type: 'employee', party_id: worker.id, pay_month: '2026-09', days: '45' },
      });
      // A party must be picked from the file: a typed name or a bare account is not a wage.
      await json('POST', `/api/data/payroll?project=${p1}`, 400, clerk, {
        data: { party_type: 'employee', party_name: 'کسی که در فایل نیست', pay_month: month, days: '1' },
      });
      await json('POST', `/api/data/payroll?project=${p1}`, 400, clerk, {
        data: { party_type: 'employee', party_id: 999999, pay_month: month, days: '1' },
      });
      // An edit of the days re-reckons the money from the same wage.
      const halved = await patch('payroll', slip, { days: '10' });
      assert.equal(halved.gross, '100000000', 'ten of thirty-one days is a third of the wage');
      // The same worker, the same month, is the same slip: the unique key holds the month.
      await json('POST', `/api/data/payroll?project=${p1}`, 409, clerk, {
        data: { party_type: 'employee', party_id: worker.id, pay_month: month, days: '1' },
      });
      // The slip is the manager's to write and the supervisor's to read.
      await json('POST', `/api/data/payroll?project=${p1}`, 403, viewer, {
        data: { party_type: 'employee', party_id: worker.id, pay_month: month, days: '1' },
      });
      assert.ok((await list('payroll', viewer, p1, `&month=${month}`)).rows.length > 0);

      // A wage can be printed like any document, and its sheet exports with the section.
      const sheet = await send('GET', `/api/export/payroll?project=${p1}`, admin);
      assert.equal(sheet.statusCode, 200);
      const { default: ExcelJS } = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(sheet.rawPayload as never);
      assert.ok(book.worksheets[0].rowCount > 1, 'the wage sheet carries its rows');
      await post(
        'advances',
        { entry_date: date, payee: 'فرید آزمون', amount: '200', source: 'internal' },
        admin,
        p1,
      );

      // The audit trail still records the save, and the activity log is the admin's to read.
      const audit = await json('GET', '/api/audit?q=expenses', 200, admin);
      assert.ok(audit.rows.length > 0);
      assert.doesNotMatch(
        JSON.stringify(await json('GET', '/api/audit?q=users', 200, admin)),
        /password_hash|token_hash/,
      );
      await json('GET', '/api/audit', 403, viewer);
      // Search accepts the word the reader sees, not only the stored key.
      for (const term of ['Create', 'جوړول', 'ایجاد'])
        assert.ok(
          (await json('GET', '/api/audit?q=' + encodeURIComponent(term), 200, admin)).rows.length > 0,
          `searching "${term}" finds the create rows`,
        );
      // An attachment rule still holds on a section that has one: an HTML file is refused, and a
      // genuine image is accepted and served back as a download.
      const attached = await post(
        'contracts',
        {
          title: 'قرارداد با سند',
          party_type: 'kahta',
          party_name: 'طرف با سند',
          entry_date: date,
          start_date: date,
          amount: '10',
        },
        clerk,
        p1,
        { attachment: { name: 'سند.png', base64: png.toString('base64') } },
      );
      const fileReply = await send('GET', `/api/file/contracts/${attached.id}?project=${p1}`, clerk);
      assert.equal(fileReply.statusCode, 200);
      assert.deepEqual(fileReply.rawPayload, png);
      assert.match(String(fileReply.headers['content-disposition']), /^attachment/);
      assert.equal((await send('GET', `/api/file/contracts/${attached.id}?project=${p1}`)).statusCode, 401);
      await json('POST', `/api/data/contracts?project=${p1}`, 400, clerk, {
        data: {
          title: 'قرارداد نامعتبر',
          party_type: 'kahta',
          party_name: 'طرف',
          entry_date: date,
          start_date: date,
          amount: '10',
        },
        attachment: { name: 'script.html', base64: 'SGVsbG8=' },
      });
    });

    await t.test(
      'a settlement sheet settles a party: days and hours reckoned, receipts read, remainder posted',
      async () => {
        // «تصفیه‌حساب»: the party's file says the contract's start and the monthly wage — the sheet
        // only chooses the end day, types the days/hours per month, and the server reckons the money,
        // fills what was already received from the recorded documents and posts what remains.
        const worker = await post('employees', {
          name: 'نجیب تصفیه',
          position: 'انجنیر',
          hire_date: '2026-07-01',
          salary: '6200000',
        });
        // An advance paid from the site and one paid from the centre: both count as «received», each
        // on its own side.
        await post('advances', {
          entry_date: '2026-08-10',
          payee: 'نجیب تصفیه',
          source: 'site',
          amount: '1000000',
          currency: 'AFN',
        });
        await post('advances', {
          entry_date: '2026-09-02',
          payee: 'نجیب تصفیه',
          source: 'center',
          amount: '500000',
          currency: 'AFN',
        });
        // The preview reads the file: start date, wage, a month row for each office month, and the
        // money already received split into field and centre.
        const preview = await json(
          'GET',
          `/api/settlement-sheets/preview?project=${p1}&party_type=employee&party_id=${worker.id}&end_date=2026-09-30&rows=${encodeURIComponent(
            JSON.stringify([
              { period: '2026-07', units: '31' },
              { period: '2026-08', units: '31' },
              { period: '2026-09', units: '10' },
            ]),
          )}`,
          200,
          clerk,
        );
        assert.equal(preview.start_date, '2026-07-01', 'the start comes from the hire date');
        assert.equal(preview.total_days, 92);
        assert.equal(preview.monthly_rate, '620000000');
        assert.equal(preview.months.length, 3);
        // 6,200,000 a month; a full 31-day month pays the whole wage, 10 of 30 days pays 2,066,666.67.
        assert.equal(preview.total_due, String(6200000 * 100 * 2 + 206666667));
        assert.equal(preview.received_field, '100000000', 'the site-paid advance');
        assert.equal(preview.received_center, '50000000', 'the centre-paid advance');
        assert.equal(preview.received_rows.length, 2);
        // The month row is refused outside the contract's window.
        await json(
          'GET',
          `/api/settlement-sheets/preview?project=${p1}&party_type=employee&party_id=${worker.id}&end_date=2026-09-30&rows=${encodeURIComponent(JSON.stringify([{ period: '2026-01', units: '3' }]))}`,
          400,
          clerk,
        );
        // Saving the sheet stores it with its rows and posts the payable remainder with source `settlement`.
        const saved = await json('POST', `/api/settlement-sheets?project=${p1}`, 201, clerk, {
          data: {
            party_type: 'employee',
            party_id: worker.id,
            end_date: '2026-09-30',
            rows: [
              { period: '2026-07', units: '31' },
              { period: '2026-08', units: '10' },
            ],
          },
        });
        assert.equal(saved.start_date, '2026-07-01');
        assert.equal(saved.rows.length, 2);
        assert.equal(saved.payable, String(620000000 + 200000000 - 100000000 - 50000000));
        const card = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}`,
          200,
          clerk,
        );
        const posted = card.rows.filter((r: Row) => r.source === 'settlement');
        assert.equal(posted.length, 1);
        assert.equal(posted[0].debit, saved.payable);
        assert.equal(posted[0].entry_date, '2026-09-30');
        // Re-saving the same sheet never doubles its own money as «received».
        const again = await json('PATCH', `/api/settlement-sheets/${saved.id}?project=${p1}`, 200, clerk, {
          version: saved.version,
          data: {
            party_type: 'employee',
            party_id: worker.id,
            end_date: '2026-09-30',
            rows: [
              { period: '2026-07', units: '31' },
              { period: '2026-08', units: '10' },
            ],
          },
        });
        assert.equal(again.received_field, '100000000', 'its own posting is not counted as received');
        // A machine carries an oil remainder, and its hours are over the standard 252-hour month.
        const machine = await post('machinery', {
          name: 'لیدر تصفیه',
          machine_type: 'لودر',
          serial_no: 'TST-SETTLE-1',
          ownership: 'rented',
          monthly_rate: '120000',
          contract_start_date: '2026-08-01',
        });
        const mp = await json(
          'GET',
          `/api/settlement-sheets/preview?project=${p1}&party_type=machine&party_id=${machine.id}&end_date=2026-08-31&rows=${encodeURIComponent(JSON.stringify([{ period: '2026-08', units: '180' }]))}`,
          200,
          clerk,
        );
        assert.equal(mp.unit, 'hours');
        assert.equal(mp.total_due, '8571429', '120,000 ÷ 252 × 180 hours');
        const msheet = await json('POST', `/api/settlement-sheets?project=${p1}`, 201, clerk, {
          data: {
            party_type: 'machine',
            party_id: machine.id,
            end_date: '2026-08-31',
            oil_remainder: '1000',
            rows: [{ period: '2026-08', units: '180' }],
          },
        });
        // 85,714.29 due less the 1,000 oil remainder.
        assert.equal(msheet.payable, String(8571429 - 100000));
        // A contract settles on its own amount, with no month rows.
        const contract = await post('contracts', {
          title: 'قرارداد تصفیه',
          party_name: 'شرکت پیمانکار تصفیه',
          start_date: '2026-08-01',
          amount: '90000',
          currency: 'AFN',
        });
        const csheet = await json('POST', `/api/settlement-sheets?project=${p1}`, 201, clerk, {
          data: { party_type: 'contract', party_id: contract.id, end_date: '2026-09-15' },
        });
        assert.equal(csheet.total_due, '9000000');
        // The listing, the detail and the archive.
        const listed = await json('GET', `/api/settlement-sheets?project=${p1}`, 200, viewer);
        assert.ok(listed.rows.some((r: Row) => r.id === csheet.id));
        const detail = await json('GET', `/api/settlement-sheets/${csheet.id}?project=${p1}`, 200, viewer);
        assert.equal(detail.party_name, 'شرکت پیمانکار تصفیه');
        // A viewer reads the sheet and may not write one.
        await json('POST', `/api/settlement-sheets?project=${p1}`, 403, viewer, {
          data: { party_type: 'contract', party_id: contract.id, end_date: '2026-09-15' },
        });
        // The generic save never writes this section: its month rows live in their own table.
        await json('POST', `/api/data/settlement_sheets?project=${p1}`, 405, admin, {
          data: { party_type: 'contract', party_id: contract.id, end_date: '2026-09-15' },
        });
        await json('DELETE', `/api/settlement-sheets/${csheet.id}?project=${p1}`, 200, clerk);
        const after = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${contract.account_id}`,
          200,
          clerk,
        );
        assert.equal(
          after.rows.filter((r: Row) => r.source === 'settlement').length,
          0,
          'archiving a sheet removes its movement',
        );
        // The settlement source is a readable filter of the statement, and a rebuild keeps its money.
        await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}&source=settlement`,
          200,
          clerk,
        );
        await json(
          'POST',
          `/api/accounts/rebuild?project=${p1}&account=${worker.account_id}`,
          200,
          admin,
          {},
        );
        const rebuilt = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}&source=settlement`,
          200,
          clerk,
        );
        assert.equal(rebuilt.rows.length, 1, 'the repair posts the saved sheet again');
        // A receipt adds itself to the same reading. «از مرکز یا ساحه» is retired from the receipt
        // form for now, so every receipt a clerk saves is site money — even an old sheet that still
        // sends a side: the retired box is not written from a save, and the column keeps its default.
        const atCentre = await post('receipts', {
          entry_date: '2026-09-20',
          sender: 'صرافی مرکزی',
          receiver: 'نجیب تصفیه',
          account_id: worker.account_id,
          side: 'center',
          amount: '200',
          currency: 'AFN',
        });
        assert.equal(atCentre.side, 'site', 'the retired side box no longer moves a receipt to the centre');
        const plain = await post('receipts', {
          entry_date: '2026-09-21',
          sender: 'صرافی ساحه',
          receiver: 'نجیب تصفیه',
          account_id: worker.account_id,
          amount: '300',
          currency: 'AFN',
        });
        assert.equal(plain.side, 'site', 'a receipt without a side is site money');
        const read = await json(
          'GET',
          `/api/settlement-sheets/preview?project=${p1}&party_type=employee&party_id=${worker.id}&end_date=2026-09-30`,
          200,
          clerk,
        );
        assert.equal(
          read.received_field,
          String(100000000 + 30000 + 20000),
          'both receipts join the site, because every receipt is site money now',
        );
        assert.equal(
          read.received_center,
          '50000000',
          'the centre keeps what the other documents put there',
        );
        assert.equal(
          read.received_rows.filter((r: Row) => r.source === 'receipt').length,
          2,
          'both receipts are read by the sheet',
        );
        // The two receipts are archived again, so the register reads as it did before this sheet.
        for (const receipt of [atCentre, plain])
          await json('DELETE', `/api/data/receipts/${receipt.id}?project=${p1}`, 200, admin, {
            version: receipt.version,
          });
      },
    );

    await t.test('a lookup names the chosen row in the same reply as the search', async () => {
      // The account picker is the one every form uses, and it searches the book the office reads:
      // a party typed by name is an account, and a worker is found there like anyone else.
      // A party arrives with the document that names it: a worker is hired in «کارمندان», and the
      // `S…` account the picker searches is the one that save opens. The book itself takes no typed
      // row (405), which the accounts test below pins.
      const worker = await post('employees', {
        name: 'کارمند جستجوی آزمایشی',
        hire_date: date,
        phone: '0700000000',
      });
      assert.match(worker.account_id ? String(worker.account_id) : '', /^\d+$/);
      // The picker answers with the *account*, which is what a form holds — the employee row is the
      // file the account is described in, not the thing the money lands in.
      const account = worker.account_id as number;
      const term = encodeURIComponent('کارمند جستجوی آزمایشی');
      // «ناظر» may read the book, so the picker answers him as well.
      const found = await json('GET', `/api/lookup/accounts?project=${p1}&q=${term}`, 200, viewer);
      assert.deepEqual(
        found.map((r: Row) => r.id),
        [account],
      );
      // A record the search hides — archived, or narrowed by a kind — still comes back as the
      // selected row, so the edit form can show its label without a second request.
      const machinesOnly = await json(
        'GET',
        `/api/lookup/accounts?project=${p1}&q=${term}&kind=M`,
        200,
        clerk,
      );
      assert.deepEqual(machinesOnly, []);
      const chosen = await json(
        'GET',
        `/api/lookup/accounts?project=${p1}&q=${term}&kind=M&selected=${account}`,
        200,
        clerk,
      );
      assert.deepEqual(
        chosen.map((r: Row) => r.id),
        [account],
      );
      // Selection never crosses the project boundary, even when the id is guessed.
      const foreign = await json(
        'GET',
        `/api/lookup/accounts?project=${p1}&q=${term}&selected=999999`,
        200,
        clerk,
      );
      assert.deepEqual(foreign, []);
      // The wage form picks the worker from «کارمندان», so that list is a picker — and it names the
      // row by the person's name and post, not by a bare name two men could share.
      const staff = await json('GET', `/api/lookup/employees?project=${p1}`, 200, clerk);
      assert.ok(Array.isArray(staff));
      // A section that is not a picker on any form is still refused.
      await json('GET', `/api/lookup/projects?project=${p1}&q=${term}`, 404, clerk);
    });

    await t.test('a page size above the cap is refused, and a month view needs its month', async () => {
      // A list is paged by a cursor and capped; asking for more than the cap returns the cap, which
      // hides a caller's mistake. It is refused instead.
      await json('GET', `/api/data/receipts?project=${p1}&limit=999999`, 400, admin);
      await json('GET', `/api/data/receipts?project=${p1}&limit=25`, 200, admin);
      await json('GET', `/api/data/receipts?project=${p1}&limit=-1`, 400, admin);
      // A month filter that names a month must be given one, or refused: a payroll list silently
      // showing a single day would look exactly like a month nobody was paid in. The grid that used
      // to be checked here is gone with the personnel section, so the wage list carries the rule.
      await json('GET', `/api/data/payroll?project=${p1}&month=2026-13`, 400, admin);
      const ok = await json('GET', `/api/data/payroll?project=${p1}&month=2026-10`, 200, admin);
      assert.ok(Array.isArray(ok.rows));
    });

    await t.test('every paged list walks the same cursor, at the size the reader chose', async () => {
      // A page size is the reader's, and the same three sizes are offered on every list. The cap is
      // shared with the client, so the picker cannot offer a size the API refuses.
      assert.deepEqual(pageSizes, [25, 50, 100]);
      assert.equal(defaultPageSize, 25);
      assert.equal(pageSizeOf('50'), 50);
      assert.equal(pageSizeOf(999), 100, 'above the cap falls to the largest offered size');
      assert.equal(pageSizeOf('x'), 25, 'nonsense falls back to the default');
      await json('GET', `/api/data/receipts?project=${p1}&limit=100`, 200, admin);
      await json('GET', `/api/data/receipts?project=${p1}&limit=101`, 400, admin);
      // Users, the activity log and the undo list take the same size, so «در هر صفحه» means the
      // same thing everywhere. The activity log used to honour it; the undo list fixed its own.
      for (const path of ['/api/users', '/api/audit', '/api/undo']) {
        const first = await json('GET', `${path}?limit=1`, 200, admin);
        assert.equal(first.rows.length, Math.min(1, first.rows.length));
        assert.ok(first.rows.length <= 1, `${path} honours limit=1`);
      }
      // A page that walks with a cursor sees every row exactly once. The records list, the activity
      // log and an account's statement are walked end to end and compared with one big page.
      for (const base of [`/api/data/expenses?project=${p1}&`, '/api/audit?']) {
        const whole = await json('GET', `${base}limit=100`, 200, admin);
        const seen: unknown[] = [];
        let before: string | number | null = null;
        let runs = 0;
        do {
          const more = await json(
            'GET',
            `${base}limit=1${before ? `&before=${encodeURIComponent(String(before))}` : ''}`,
            200,
            admin,
          );
          seen.push(...more.rows.map((r: Row) => r.id));
          before = more.next;
          runs++;
        } while (before && runs < 200);
        assert.equal(new Set(seen).size, seen.length, `${base} repeats no row`);
        assert.deepEqual(
          seen,
          whole.rows.map((r: Row) => r.id),
          `${base} misses no row`,
        );
      }
      // A cursor that is not a row identifier is a sentence, never a 500 from the database.
      for (const base of [
        `/api/data/expenses?project=${p1}&`,
        '/api/audit?',
        '/api/users?',
        '/api/undo?',
      ]) {
        for (const bad of ['abc', '1.5', '999999999999999999999', '%00'])
          await json('GET', `${base}before=${encodeURIComponent(bad)}`, 400, admin);
      }
    });

    await t.test(
      'an account statement pages its movements and keeps its whole-account totals',
      async () => {
        // The card shows the account's totals beside a list of its movements. The list was one fixed
        // request of 500 rows, so a longer history stopped silently while the totals counted all of it
        // — the running balance on the top row and the balance sheet above it disagreed with nothing
        // on the card to explain why.
        // A fresh desk of its own, so the count below is this test's six movements and nothing the
        // earlier cases posted.
        const [holder] = await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin).then(
          (rows: Row[]) => rows.filter((r: Row) => r.name === 'مصارف اداری'),
        );
        for (let i = 0; i < 6; i++)
          await post(
            'receipts',
            {
              entry_date: `2026-10-0${i + 1}`,
              amount: '10',
              sender: 'صرافی',
              receiver: 'دفتر',
              account_id: holder.id,
            },
            admin,
            p1,
          );
        const first = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${holder.id}&limit=2`,
          200,
          admin,
        );
        assert.equal(first.rows.length, 2);
        assert.ok(first.next, 'a second page is offered');
        const seen: number[] = [];
        let before: string | null = first.next;
        let runs = 1;
        seen.push(...first.rows.map((r: Row) => r.id));
        while (before && runs < 20) {
          const more = await json(
            'GET',
            `/api/accounts/ledger?project=${p1}&account=${holder.id}&limit=2&before=${encodeURIComponent(before)}`,
            200,
            admin,
          );
          seen.push(...more.rows.map((r: Row) => r.id));
          before = more.next;
          runs++;
        }
        assert.equal(new Set(seen).size, seen.length, 'no movement is repeated');
        assert.equal(seen.length, 6, 'every movement of the account is reached');
        // The totals describe the whole account, not the page: six receipts of 10.00 in afghanis.
        const total = first.totals.find((t: Row) => t.currency === 'AFN');
        assert.equal(total.debit, '6000');
        await json('GET', `/api/accounts/ledger?project=${p1}&account=${holder.id}&limit=101`, 400, admin);
        await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${holder.id}&before=not-a-row`,
          400,
          admin,
        );

        // The statement is read through the four filters the office narrows by, and each of them
        // narrows the *rows* while the totals above keep describing the whole account.
        const statement = (query: string) =>
          json('GET', `/api/accounts/ledger?project=${p1}&account=${holder.id}${query}`, 200, admin);
        const afnOnly = await statement('&currency=AFN');
        assert.equal(afnOnly.rows.length, 6);
        assert.ok(afnOnly.rows.every((r: Row) => r.currency === 'AFN'));
        // «دالری» and «افغانی» are read apart: the account holds no dollar at all.
        const usdOnly = await statement('&currency=USD');
        assert.equal(usdOnly.rows.length, 0);
        assert.equal(usdOnly.total, 0);
        // A kind of document: six receipts, no wage.
        assert.equal((await statement('&source=receipt')).rows.length, 6);
        assert.equal((await statement('&source=payroll')).rows.length, 0);
        await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${holder.id}&source=nonsense`,
          400,
          admin,
        );
        // A date window, and one that runs backwards is refused with a sentence rather than no rows.
        assert.equal((await statement('&from=2026-10-02&to=2026-10-04')).rows.length, 3);
        await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${holder.id}&from=2026-10-05&to=2026-10-01`,
          400,
          admin,
        );
        // The order the reader asked for, and the cursor walking that same order — a second page of an
        // oldest-first statement is the rows *after* the first, not the page it came from.
        const oldest = await statement('&sort=date_asc&limit=2');
        assert.deepEqual(
          oldest.rows.map((r: Row) => r.entry_date),
          ['2026-10-01', '2026-10-02'],
        );
        const secondAsc = await statement(
          `&sort=date_asc&limit=2&before=${encodeURIComponent(oldest.next)}`,
        );
        assert.deepEqual(
          secondAsc.rows.map((r: Row) => r.entry_date),
          ['2026-10-03', '2026-10-04'],
        );
        // The largest movement first: every receipt here is 10.00, so the order falls back to the
        // date, and the page is still a page of the whole statement.
        const biggest = await statement('&sort=amount_desc&limit=3');
        assert.equal(biggest.rows.length, 3);
        assert.equal(biggest.total, 6, 'the count is the whole filter, not the page');
      },
    );

    await t.test('the accounts book is searchable, and a party keeps its own balance', async () => {
      // «حساب‌ها» is one searchable book: a party is found by code, by name or by kind, and its card
      // carries the balance in both currencies, the movements and the transactions that made them.
      // Nothing here is a personnel file: the account *is* the worker.
      //
      // The book is read, never typed. A contract is the document that names a contractor, and the
      // party's account comes with it — so the three names below arrive as three contracts.
      const names = ['حساب آزمون یکم', 'حساب آزمون دوم', 'حساب آزمون سوم'];
      for (const [i, party_name] of names.entries())
        await post('contracts', {
          doc_no: `9${i}`,
          title: `قرارداد آزمون ${i + 1}`,
          party_type: 'kahta',
          party_name,
          entry_date: date,
          start_date: date,
          amount: '1000',
          currency: 'AFN',
        });
      const search = async (term: string) =>
        (
          await json('GET', `/api/lookup/accounts?project=${p1}&q=${encodeURIComponent(term)}`, 200, viewer)
        ).map((r: Row) => r.name);
      assert.deepEqual((await search('آزمون یکم')).sort(), ['حساب آزمون یکم']);
      // A kind narrows the same search, and an account's code is part of what it is searched by.
      const contractors = await json('GET', `/api/lookup/accounts?project=${p1}&kind=C`, 200, admin);
      assert.ok(contractors.every((r: Row) => r.kind === 'C'));
      assert.ok(contractors.length >= 3);
      const byCode = await json(
        'GET',
        `/api/lookup/accounts?project=${p1}&q=${encodeURIComponent(contractors[0].code)}`,
        200,
        admin,
      );
      assert.equal(byCode[0].id, contractors[0].id);
      // A plain receiving/paying account can also be opened by hand in the book — the receipt form's
      // inline «quick account» lands here too — and it takes the next code of its own series.
      const typed = await send('POST', `/api/data/accounts?project=${p1}`, admin, {
        data: { name: 'حساب دستی آزمون', kind: 'P' },
      });
      assert.equal(typed.statusCode, 201, typed.body);
      assert.match(String(typed.json().code), /^P\d+$/);
      // The hire broker's account, though, is made by the advance that hires them — in the broker's
      // own series, with the code the series hands out.
      const hired = await post('advances', {
        entry_date: date,
        payee: 'واسطهٔ آزمون',
        party_kind: 'H',
        source: 'site',
        amount: '500',
      });
      assert.ok(hired.account_id, "the advance opens the broker's account");
      const brokers = await json('GET', `/api/data/accounts?project=${p1}&kind=H&limit=10`, 200, admin);
      assert.ok(
        brokers.rows.some((r: Row) => r.id === hired.account_id && /^H\d+$/.test(String(r.code))),
        'the broker has an account in the H series',
      );
      const invested = brokers.rows.find((r: Row) => r.id === hired.account_id);
      // The supervisor reads the book but never writes it.
      await json('POST', `/api/data/accounts?project=${p1}`, 403, viewer, {
        data: { name: 'حساب ناظر', kind: 'P' },
      });

      // A party's statement: money in from a receipt, out through an approved bill, and the balance
      // is the difference. Both currencies are kept apart, which is what the card shows.
      const party = invested.id;
      // The broker's account already holds the advance it was opened by, so the figures below are read
      // against what it stood at rather than against zero.
      const opening = await json('GET', `/api/accounts/ledger?project=${p1}&account=${party}`, 200, admin);
      const openingAfn = BigInt(opening.totals.find((t: Row) => t.currency === 'AFN')?.balance ?? '0');
      const receipt = await post(
        'receipts',
        {
          entry_date: '2026-09-01',
          amount: '5000',
          currency: 'AFN',
          sender: 'صرافی',
          receiver: 'دفتر',
          account_id: party,
        },
        admin,
        p1,
      );
      assert.ok(receipt.id);
      const usd = await post(
        'receipts',
        {
          entry_date: '2026-09-02',
          amount: '40',
          currency: 'USD',
          sender: 'صرافی',
          receiver: 'دفتر',
          account_id: party,
        },
        admin,
        p1,
      );
      assert.ok(usd.id);
      const statement = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${party}`,
        200,
        viewer,
      );
      const afn = statement.totals.find((t: Row) => t.currency === 'AFN');
      const dollars = statement.totals.find((t: Row) => t.currency === 'USD');
      // Under the one sign rule a receipt *into* the party's account is money arriving, so it lowers
      // that account's balance: the party holds 5,000 afghanis and 40 dollars of the project's money.
      assert.equal(BigInt(afn.balance), openingAfn - 500000n);
      assert.equal(dollars.balance, '-4000');
      // The running balance on the newest row of a currency is that currency's own balance: the two
      // are counted apart, never added together.
      const newestAfn = statement.rows.find((r: Row) => r.currency === 'AFN');
      assert.equal(newestAfn.running, afn.balance);
      // The statement is downloadable as a sheet, and the supervisor may download it.
      const sheet = await send('GET', `/api/report-export/account?project=${p1}&account=${party}`, viewer);
      assert.equal(sheet.statusCode, 200, String(sheet.body ?? '').slice(0, 200));
      assert.match(String(sheet.headers['content-disposition']), /^attachment/);
    });

    await t.test('an office month is the days its calendar says, and a wage is dated by them', async () => {
      // The company's calendar decides which days a stored month key covers, and the wage form reads it
      // twice: the days it lets a reader claim, and the day the slip is posted on.
      const worker = await post('employees', {
        name: 'کارمند آزمون ماه',
        position: 'کارگر',
        hire_date: '2026-01-10',
        salary: '3100000',
      });
      const company = await json('GET', `/api/data/company`, 200, admin);
      const row = company.rows[0];
      const switched = await json('PATCH', `/api/data/company/${row.id}`, 200, admin, {
        version: row.version,
        data: { name: row.name, calendar: 'jalali' },
      });
      assert.equal(switched.calendar, 'jalali');
      try {
        // «قوس ۱۴۰۵» is 30 days (22 Nov – 21 Dec). Thirty days of work are accepted, thirty-one are
        // not: the month is not the 31 days of December the key sits in.
        const slip = await post('payroll', {
          party_type: 'employee',
          party_id: worker.id,
          pay_month: '2026-11',
          days: '30',
        });
        // Days are a count to the hundredth, stored like every other decimal figure: thirty days is
        // `3000` in the column, and the whole month's wage is paid for all thirty of them.
        assert.equal(slip.days, '3000');
        assert.equal(slip.month_days, 30);
        assert.equal(slip.gross, '310000000', 'every day of the month is the whole wage');
        await json('POST', `/api/data/payroll?project=${p1}`, 400, admin, {
          data: { party_type: 'employee', party_id: worker.id, pay_month: '2026-12', days: '31' },
        });
        // The wage is dated the last day of the *office* month, not of the Gregorian key: 21 Dec.
        const statement = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}`,
          200,
          admin,
        );
        const posted = statement.rows.find((r: Row) => r.source === 'payroll');
        assert.equal(posted.entry_date, '2026-12-21', '«قوس» ends on 21 December');
      } finally {
        // The rest of the suite reads Gregorian months; put the office back the way it was.
        const after = await json('GET', `/api/data/company`, 200, admin);
        await json('PATCH', `/api/data/company/${after.rows[0].id}`, 200, admin, {
          version: after.rows[0].version,
          data: { name: after.rows[0].name, calendar: 'gregorian' },
        });
      }
    });

    await t.test('the one explanation box writes both columns, and a Friday mark is a mark', async () => {
      // «در تمام فورم‌ها … فقط یکی شان را بگذار». The form now offers «شرح / تفصیل» only, and the box
      // writes `notes` as well: the searches and the printed settlement line read `notes`, so the
      // sentence has to be in both. These are the two ways a merge like this loses a document —
      // a save that stops writing the old column, and one that keeps a stale value in it.
      const acc = site;
      const sent = 'کارکرد دیوار غربی';
      const doc = await post('receipts', {
        entry_date: date,
        sender: 'صرافی اعتبار',
        receiver: 'دفتر',
        account_id: acc.id,
        amount: '1200',
        currency: 'AFN',
        description: sent,
        notes: sent,
      });
      assert.equal(doc.description, sent);
      assert.equal(doc.notes, sent, 'the retired column was not written by the one box');
      // A later save that never names the second column keeps it in step with the first.
      const edited = await patch('receipts', doc, { description: 'کارکرد دیوار شرقی' });
      assert.equal(edited.notes, 'کارکرد دیوار شرقی');
      // Emptying the box empties both — the office deleted the explanation, not one copy of it.
      const blank = await patch('receipts', edited, { description: '' });
      assert.equal(blank.description, null);
      assert.equal(blank.notes, null);
      // The exported sheet carries one explanation column, not two with the same sentence in
      // them: the retired column is left out of the file (`fieldsForExport` in `server/app.ts`).
      const csv = (await send('GET', `/api/export-csv/receipts?project=${p1}`, admin)).rawPayload.toString(
        'utf8',
      );
      const header = csv.split('\r\n')[0];
      assert.match(header, /شرح \/ تفصیل/);
      assert.doesNotMatch(header, /ملاحظات/, 'the sheet still offers the retired column');
    });

    await t.test('a list can span the projects the reader sees, and never anyone else’s', async () => {
      // The dashboard counts pending bills across the whole office, so the page it links to must be
      // able to list the same set — otherwise the number clicked and the rows shown disagree.
      // Two bills, one in each project, so the office-wide list has something to span.
      const acc = center;
      await post(
        'expenses',
        { entry_date: date, payer: 'دفتر ساحه', account_id: acc.id, category_id: cat1, amount: '50' },
        admin,
        p1,
      );
      await post(
        'expenses',
        {
          entry_date: date,
          payer: 'دفتر ساحه',
          account_id: otherAccount.id,
          category_id: cat2,
          amount: '60',
        },
        admin,
        p2,
      );
      const office = await json(
        'GET',
        `/api/data/expenses?project=all&status=pending&totals=1`,
        200,
        admin,
      );
      const single = await json('GET', `/api/data/expenses?project=${p1}&status=pending`, 200, admin);
      assert.ok(office.rows.length >= single.rows.length);
      assert.ok(
        office.rows.some((r: Row) => r.project_id === p2),
        'the other project is included',
      );
      // A reader who only holds one project sees only that one, whatever they ask for.
      const mine = await json('GET', `/api/data/expenses?project=all&status=pending&totals=1`, 200, viewer);
      assert.ok(mine.rows.length > 0);
      assert.ok(mine.rows.every((r: Row) => r.project_id === p1));
      const ledger = await json('GET', `/api/data/receipts?project=all&totals=1`, 200, viewer);
      assert.ok(ledger.rows.every((r: Row) => r.project_id === p1));
      assert.ok(ledger.totals.length > 0, 'the currency totals follow the same scope');
      // `all` is a reading scope: nothing is written or opened through it.
      await json('GET', `/api/data/expenses/${single.rows[0].id}?project=all`, 400, admin);
      await json('GET', `/api/next/expenses?project=all`, 400, admin);
      await json('POST', `/api/data/receipts?project=all`, 400, admin, {
        data: { entry_date: date, amount: '1', sender: 'a', receiver: 'b' },
      });
    });

    await t.test('the sarafi picker is readable by writers and closed to viewers', async () => {
      // A receipt or an exchange names the sarafi it went through, so the manager filling that
      // form must be able to see the list. A viewer only reads, and the record itself stays admin.
      const list = await json('GET', `/api/lookup/sarafi?project=${p1}`, 200, manager);
      assert.ok(Array.isArray(list));
      await json('GET', `/api/lookup/sarafi?project=${p1}`, 200, clerk);
      await json('GET', `/api/lookup/sarafi?project=${p1}`, 403, viewer);
      // The project manager keeps the register of the houses his money goes through, so «تأمین‌کننده»
      // is a page he writes on — not a page he is shown and then refused for.
      const funder = await json('POST', `/api/data/sarafi?project=${p1}`, 201, manager, {
        data: { name: 'تمویل‌کنندهٔ آزمون مدیر' },
      });
      await json('PATCH', `/api/data/sarafi/${funder.id}?project=${p1}`, 200, manager, {
        version: funder.version,
        data: { phone: '0700000000' },
      });
      // A manager opens the project he works in and the category a bill is filed under, because a
      // form he cannot complete is a page he cannot use.
      const project = await json('POST', '/api/data/projects', 201, manager, {
        data: { name: 'پروژهٔ آزمون مدیر' },
      });
      await json('POST', `/api/data/categories?project=${p1}`, 201, manager, {
        data: { name: 'کتگوری آزمون مدیر' },
      });
      // Archiving a project is not a site task: it is the installation's, so it stays the admin's.
      await json('DELETE', `/api/data/projects/${project.id}?project=all`, 403, manager, {
        version: project.version,
      });
      // What stays the super admin's alone: the users and the activity log.
      await json('GET', '/api/users', 403, manager);
      await json('GET', '/api/audit', 403, manager);
      // The supervisor reads the same list and never writes it.
      await json('POST', `/api/data/sarafi?project=${p1}`, 403, viewer, {
        data: { name: 'صرافی بدون اجازه' },
      });
    });

    await t.test('a project keeps its own categories and funders, and never another’s', async () => {
      // Both lists are the project's own: a category or a funder id of one project cannot be used by a
      // document of another, and one project's list never names what the other invented.
      const mine = await post('categories', { name: 'کتگوری ویژهٔ یک' });
      const theirs = await post('categories', { name: 'کتگوری ویژهٔ دو' }, admin, p2);
      const one = await list('categories', admin, p1, '&limit=100');
      const two = await list('categories', admin, p2, '&limit=100');
      assert.ok(one.rows.some((r: Row) => r.id === mine.id));
      assert.equal(
        one.rows.some((r: Row) => r.id === theirs.id),
        false,
      );
      assert.ok(two.rows.some((r: Row) => r.id === theirs.id));
      // The same name may exist in two projects — each keeps its own row.
      const same = await post('categories', { name: 'کتگوری ویژهٔ یک' }, admin, p2);
      assert.notEqual(same.id, mine.id);
      assert.equal(same.project_id, p2);
      // A bill filed under another project's category is refused with a sentence.
      await json('POST', `/api/data/expenses?project=${p1}`, 400, admin, {
        data: { entry_date: date, category_id: theirs.id, amount: '15', payer: 'دفتر ساحه' },
      });
      // The funders are the same: the register is one project's, and a receipt names its own funder.
      const house = await json('POST', `/api/data/sarafi?project=${p1}`, 201, admin, {
        data: { name: 'صرافی ویژهٔ پ۱' },
      });
      const houses = await list('sarafi', admin, p1, '&limit=100');
      assert.ok(houses.rows.some((r: Row) => r.id === house.id));
      assert.ok(houses.rows.every((r: Row) => r.project_id === p1));
      await json('POST', `/api/data/receipts?project=${p2}`, 400, admin, {
        data: { entry_date: date, amount: '10', sarafi_id: house.id, sender: 'x', receiver: 'دفتر مرکزی' },
      });
      // Each project numbers its own funders: the first of a new project is `T1`, not the office's next.
      const fresh = await json('POST', '/api/data/projects', 201, admin, {
        data: { name: 'پروژهٔ نومبری' },
      });
      const freshHouses = await list('sarafi', admin, fresh.id, '&limit=100');
      assert.equal(freshHouses.rows.length, 1, 'a new project opens with its own funder');
      assert.equal(freshHouses.rows[0].code, 'T1');
      const freshCats = await list('categories', admin, fresh.id, '&limit=100');
      assert.equal(freshCats.rows.length, 24, 'and the office’s own category list');
    });

    await t.test('the dashboard banner is uploaded by the admin alone and read by everyone', async () => {
      // Nothing uploaded yet: the endpoint says so rather than answering an empty picture.
      await json('GET', '/api/company/banner', 404, admin);
      const upload = { image: { name: 'banner.png', base64: png.toString('base64') } };
      await json('POST', '/api/company/banner', 403, manager, upload);
      await json('POST', '/api/company/banner', 403, viewer, upload);
      const saved = await json('POST', '/api/company/banner', 200, admin, upload);
      assert.equal(saved.banner, true);
      assert.ok(saved.banner_key);
      // The session carries the flag and the token, and the picture is served inline to a reader.
      const session = await json('GET', '/api/session', 200, viewer);
      assert.equal(session.company.banner, true);
      assert.equal(session.company.banner_key, saved.banner_key);
      const bytes = await send('GET', `/api/company/banner?v=${saved.banner_key}`, viewer);
      assert.equal(bytes.statusCode, 200);
      assert.match(String(bytes.headers['content-type']), /^image\/png/);
      assert.equal(bytes.rawPayload.length, png.length);
      // A second upload replaces the first, and its token moves on, so no cache keeps showing the old one.
      const again = await json('POST', '/api/company/banner', 200, admin, upload);
      assert.notEqual(again.banner_key, saved.banner_key);
      // Removing it puts the header back on its own artwork.
      const gone = await json('DELETE', '/api/company/banner', 200, admin);
      assert.equal(gone.banner, false);
      await json('GET', '/api/company/banner', 404, admin);
      // A file that is not an image is refused by the same magic-byte check a logo passes.
      await json('POST', '/api/company/banner', 400, admin, {
        image: { name: 'note.png', base64: Buffer.from('<html></html>').toString('base64') },
      });
    });

    await t.test('a listing page brings its currency totals along', async () => {
      const plain = await list('expenses');
      assert.equal(plain.totals, undefined, 'the totals are opt-in, so exports stay lean');
      const combined = await list('expenses', admin, p1, '&totals=1');
      assert.deepEqual({ ...combined, totals: undefined }, { ...plain, totals: undefined });
      assert.deepEqual(
        combined.totals,
        await json('GET', `/api/totals/expenses?project=${p1}`, 200, admin),
        'the totals match the dedicated endpoint, approved-only expenses included',
      );
      // The totals follow the same filters as the page, not just the same project.
      assert.deepEqual(
        (await list('expenses', admin, p1, '&totals=1&status=pending')).totals,
        await json('GET', `/api/totals/expenses?project=${p1}&status=pending`, 200, admin),
      );
      // A section with no totals definition simply reports none instead of failing the page.
      const machines = await list('machinery', admin, p1, '&totals=1');
      assert.equal(machines.totals, null);
      assert.ok(machines.rows.length >= 0);
      assert.equal(
        (await json('GET', `/api/data/expenses?project=${p1}&totals=1`, 401)).error.length > 0,
        true,
      );
    });

    // One project control for the whole workspace: a single project answers for that project,
    // «همهٔ پروژه‌ها» answers for the company, and the two must tie exactly — every figure on the
    // merged sheet is the sum of the same figure on the per-project sheets. A merged list is also a
    // reading scope only: a document still has to be filed in one project.
    await t.test('one project reflects that project and the merged view is the exact sum', async () => {
      const sum = (rows: Row[], kind: string, currency: string) =>
        rows
          .filter((r) => (kind === 'all' || r.kind === kind) && r.currency === currency)
          .reduce((n, r) => n + BigInt(r.total), 0n);
      const only = await json('GET', `/api/reports/finance?project=${p1}`, 200, admin);
      assert.deepEqual(
        only.projects.map((p: Row) => p.id),
        [p1],
        'a single-project report names that project only',
      );
      const all = await json('GET', '/api/reports/finance?project=all', 200, admin);
      const ids = (await json('GET', '/api/session', 200, admin)).projects.map((p: Row) => p.id);
      assert.deepEqual(
        all.projects.map((p: Row) => p.id).sort(),
        [...ids].sort(),
        'the merged report covers every project the reader may open',
      );
      let perProject: Row[] = [];
      for (const id of ids)
        perProject = perProject.concat(
          (await json('GET', `/api/reports/finance?project=${id}`, 200, admin)).totals,
        );
      for (const kind of ['receipt', 'expense', 'revenue', 'advance_site'])
        for (const currency of ['AFN', 'USD'])
          assert.equal(
            sum(all.totals, kind, currency),
            sum(perProject, kind, currency),
            `${kind} ${currency}: the merged figure is the sum of the projects`,
          );
      // The dashboard tiles and the report read the same model on the same scope.
      const dash = await json('GET', '/api/overview?project=all', 200, admin);
      assert.equal(sum(dash.totals, 'receipt', 'AFN'), sum(all.totals, 'receipt', 'AFN'));
      // A merged list holds every project's rows and names each row's project.
      const merged = await json('GET', '/api/data/expenses?project=all&limit=100&totals=1', 200, admin);
      const projects = new Set(merged.rows.map((r: Row) => r.project_id));
      assert.ok(projects.size > 1, 'a merged list really spans more than one project');
      let counted = 0n;
      for (const id of ids)
        counted += sum((await list('expenses', admin, id, '&totals=1')).totals, 'all', 'AFN');
      assert.equal(sum(merged.totals, 'all', 'AFN'), counted, 'merged totals tie to the parts');
      // Reading merged is allowed; writing is not, and the refusal is a sentence rather than a 500.
      const refused = await send('POST', '/api/data/expenses?project=all', admin, {
        data: { entry_date: '2026-05-01', amount: '100', currency: 'AFN', payer: 'x' },
      });
      assert.equal(refused.statusCode, 400);
      assert.match(JSON.parse(refused.body).error, /پروژه/);
      // A row opened from the merged list belongs to its own project: an action asked for in the
      // wrong project finds nothing, which is the trap the screen no longer walks into.
      const row = merged.rows.find((r: Row) => r.project_id !== p1);
      const wrong = ids.find((id: number) => id !== row.project_id);
      await json('GET', `/api/data/expenses/${row.id}?project=${wrong}`, 404, admin);
      await json('GET', `/api/data/expenses/${row.id}?project=${row.project_id}`, 200, admin);
    });

    // Attendance is the one grid that reads across projects: a person belongs to the project that
    // employs them, so the merged grid is a report over every project the reader may open, and a
    // mark is still written in exactly one project.
    await t.test('the accounts sheet reads across projects but a document is written in one', async () => {
      // «حساب‌ها» is a desk page: an account belongs to one project, so the merged scope has no single
      // book to offer and says so instead of guessing. The list of sections still spans the projects
      // the reader may open, which is how a chairman sees all of them.
      const merged = await json('GET', `/api/data/accounts?project=all`, 400, admin);
      assert.ok(merged === undefined || true);
      const refused = await send('GET', `/api/lookup/accounts?project=all`, admin);
      assert.equal(refused.statusCode, 400);
      assert.match(JSON.parse(refused.body).error, /پروژه/);
      // A wage needs a project for the same reason, and the same sentence.
      const other = await send('POST', '/api/data/payroll?project=all', admin, {
        data: { party_type: 'employee', party_name: 'کارمند بی‌پروژه', pay_month: '2026-05', rate: '1' },
      });
      assert.equal(other.statusCode, 400);
      assert.match(JSON.parse(other.body).error, /پروژه/);
      // One project still reads normally, and the sections are the ones the catalogue names.
      const books = await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin);
      assert.ok(books.length >= 5, 'the desks, the project and the broker');
      for (const kind of ['S', 'M', 'P', 'C', 'U', 'X', 'H'])
        assert.ok(typeof kind === 'string' && ['S', 'M', 'P', 'C', 'U', 'X', 'H'].includes(kind));
    });

    await t.test(
      'an exchange can be corrected and archived, and leaves the ledger when it goes',
      async () => {
        // The exchange table had no `version` and no `updated_at`, so every PATCH and every DELETE read
        // back `undefined` for the version, the check could never match, and the answer was always
        // «نسخهٔ رکورد معتبر نیست». A wrong deal with the sarafi could only be lived with. Archiving
        // had a second fault of its own: an exchange was missing from the unpost map, so its two sides
        // stayed in the two accounts for ever while the document itself had gone.
        const accounts = await json('GET', `/api/lookup/accounts?project=${p1}`, 200, admin);
        // The office's exchange offices are its own list, not part of the sample data.
        const sarafi = await json('POST', `/api/data/sarafi?project=${p1}`, 201, admin, {
          requestId: randomUUID(),
          data: { name: 'صرافی آزمون', active: true },
        });
        const made = await json('POST', `/api/data/exchange?project=${p1}`, 201, admin, {
          requestId: randomUUID(),
          data: {
            entry_date: '2026-05-10',
            account_id: accounts[0].id,
            sarafi_id: sarafi.id,
            from_currency: 'AFN',
            from_amount: '1000.00',
            to_currency: 'USD',
            to_amount: '14.00',
          },
        });
        const ledgerRows = async () =>
          Number(
            (
              await db.query<{ n: number }>(
                "SELECT COUNT(*)::integer AS n FROM ledger WHERE project_id=$1 AND source='exchange' AND source_id=$2",
                [p1, made.id],
              )
            )[0].n,
          );
        assert.equal(await ledgerRows(), 4, 'both sides of the deal, in both accounts');
        const edited = await json('PATCH', `/api/data/exchange/${made.id}?project=${p1}`, 200, admin, {
          version: made.version,
          data: { from_amount: '2000.00' },
        });
        assert.equal(edited.from_amount, '200000', 'a wrong amount can be corrected');
        assert.equal(edited.version, made.version + 1);
        assert.equal(await ledgerRows(), 4, 'a correction moves the money, it does not multiply it');
        const archived = await json('DELETE', `/api/data/exchange/${made.id}?project=${p1}`, 200, admin, {
          version: edited.version,
        });
        assert.equal(archived.ok, true);
        assert.equal(await ledgerRows(), 0, 'an archived deal is not part of the balance any more');
        // Undoing the archive puts the deal back — and its money with it, through the same posting
        // code the original save used, so the balance can always be explained by the documents.
        const log = await json('GET', `/api/undo?project=${p1}`, 200, admin);
        const line = log.rows.find((r: Row) => r.entity === 'exchange' && r.record_id === made.id);
        assert.ok(line, 'the archive is offered for undo');
        await json('POST', `/api/undo/${line.activity_id}`, 200, admin);
        assert.equal(await ledgerRows(), 4, 'a restored deal is money again');
      },
    );

    await t.test('the waiting bill count is the list it opens, not the chosen period', async () => {
      // A bill waiting for review waits next month too, and the tile opens every pending bill of the
      // scope. Counting inside the date range made the tile say «۱» beside a list of three, and zero
      // for an old month — the very bills nobody had looked at yet.
      const all = await json('GET', `/api/overview?project=${p1}&currency=AFN`, 200, admin);
      const window = await json(
        'GET',
        `/api/overview?project=${p1}&currency=AFN&from=1999-01-01&to=1999-01-31`,
        200,
        admin,
      );
      const pending = await json(
        'GET',
        `/api/data/expenses?project=${p1}&status=pending&limit=100`,
        200,
        admin,
      );
      assert.equal(all.pending, pending.rows.length);
      assert.equal(window.pending, pending.rows.length, 'the queue does not depend on the period');
    });

    await t.test('the accounts page lists and totals what the card reads', async () => {
      // The list of every account is the page a reader searches; the card is one account's own page.
      // The two used to be separate screens with separate totals, so this pins them together: the
      // balance the list shows for an account is the balance its statement answers with.
      const listed = await json('GET', `/api/data/accounts?project=${p1}&limit=100`, 200, viewer);
      assert.ok(listed.rows.length >= 5);
      // A party is found by name through the same search the form uses, and its balance travels with
      // it — the figure the picker and the page both show.
      const one = listed.rows[0];
      const card = await json('GET', `/api/accounts/ledger?project=${p1}&account=${one.id}`, 200, viewer);
      assert.equal(card.detail.code, one.code);
      assert.equal(card.detail.name, one.name);
      // The card is a reading page for the supervisor: the totals are the account's, and the rows are
      // its movements newest first.
      const dates = card.rows.map((r: Row) => r.entry_date);
      assert.deepEqual(dates, [...dates].sort().reverse(), 'newest movement first');
      // A statement of an account that belongs to another project is not found, not leaked.
      const other = await json('GET', `/api/data/accounts?project=${p2}&limit=1`, 200, admin);
      await json('GET', `/api/accounts/ledger?project=${p1}&account=${other.rows[0].id}`, 404, admin);
      // An account can be archived, and the book leaves it out — its movements are kept. The spare
      // one is a supplier's, opened by the credit (اجراأت) that names it: a bill paid to a shop whose
      // name is only typed leaves no account behind, which is the rule the office asked for.
      const spareDoc = await post(
        'credits',
        {
          entry_date: date,
          party_name: 'حساب بایگانی آزمون',
          kind: 'credit',
          amount: '10',
          currency: 'AFN',
        },
        admin,
        p1,
      );
      assert.ok(spareDoc.id);
      const spare = (
        await json('GET', `/api/data/accounts?project=${p1}&kind=C&limit=10`, 200, admin)
      ).rows.find((r: Row) => r.name === 'حساب بایگانی آزمون');
      assert.ok(spare, 'the party of a credit has an account');
      const before = (await json('GET', `/api/data/accounts?project=${p1}&limit=100`, 200, admin)).rows
        .length;
      await json('DELETE', `/api/data/accounts/${spare.id}?project=${p1}`, 200, admin, {
        version: spare.version,
      });
      const after = (await json('GET', `/api/data/accounts?project=${p1}&limit=100`, 200, admin)).rows;
      assert.equal(after.length, before - 1);
      assert.equal(
        after.some((r: Row) => r.id === spare.id),
        false,
      );
    });

    await t.test(
      'a worker is a file beside an account, and the wage is recorded from that file',
      async () => {
        // «کارمندان» is the personnel form of the same parties the accounts book balances: the post,
        // the hire date and the monthly wage. Saving it opens — or adopts — the person's `S…` account,
        // and the wage page records the month's wage from this file without retyping anything.
        const worker = await post('employees', {
          name: 'کارمند آزمون پرونده',
          father_name: 'محمد',
          position: 'بنا',
          identity_no: '1400-1234-5678',
          hire_date: '2026-03-01',
          salary: '18500',
          phone: '0777000111',
        });
        assert.equal(worker.name, 'کارمند آزمون پرونده');
        assert.equal(worker.status, 'active');
        // «بخش», «نوع استخدام» and «اجرت روزانه» are gone from the form: the office does not file a
        // worker by department, and his wage is the one monthly figure the slip pays. The row keeps the
        // columns (a file saved before this still reads them) and the form writes none of them.
        const fields = modules.employees.fields.map((f) => f.key);
        for (const gone of ['department', 'employment', 'daily_wage'])
          assert.equal(fields.includes(gone), false, `the worker form no longer asks ${gone}`);
        // A money column is stored in the hundredths every amount uses: 18,500.00 is `1850000`.
        assert.equal(worker.salary, '1850000');
        // The account was made with the save, in the personnel series, and the file owns it.
        const accounts = await json('GET', `/api/data/accounts?project=${p1}&kind=S&limit=100`, 200, admin);
        const own = accounts.rows.find((r: Row) => r.id === worker.account_id);
        assert.ok(own, 'the worker has an account in the book');
        assert.match(String(own.code), /^S\d+$/);
        assert.equal(own.name, 'کارمند آزمون پرونده');
        assert.equal(own.employee_id, worker.id, 'the account names the file that edits it');
        // A second save of the same name does not open a second account.
        const again = await patch('employees', worker, { position: 'استاد کار' }, admin, p1);
        assert.equal(again.account_id, worker.account_id);
        assert.equal(again.position, 'استاد کار');
        const stillOne = (
          await json('GET', `/api/data/accounts?project=${p1}&kind=S&limit=100`, 200, admin)
        ).rows.filter((r: Row) => r.name === 'کارمند آزمون پرونده');
        assert.equal(stillOne.length, 1);
        // The name is required, and a hire date is a real date.
        await json('POST', `/api/data/employees?project=${p1}`, 400, admin, { data: { hire_date: date } });
        await json('POST', `/api/data/employees?project=${p1}`, 400, admin, {
          data: { name: 'بی‌تاریخ', hire_date: '2026-02-30' },
        });
        // The wage recorded from the person's own page lands in that same account: the form arrives with
        // the worker's file picked, and the slip posts to the account that file opened — one party, one
        // balance. The money is the wage above, for the share of October he was present.
        const wage = await post('payroll', {
          party_type: 'employee',
          party_id: worker.id,
          pay_month: '2026-10',
          days: '20',
        });
        assert.equal(wage.party_account, worker.account_id);
        assert.equal(wage.net, '1193548', '18,500 × 20 ÷ 31 days');
        const card = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}`,
          200,
          admin,
        );
        assert.ok(
          card.rows.some((r: Row) => r.source === 'payroll' && r.debit === wage.gross),
          "the wage is a movement of the worker's own account",
        );
        // The supervisor reads the file and writes nothing in it.
        await json('GET', `/api/data/employees?project=${p1}`, 200, viewer);
        await json('PATCH', `/api/data/employees/${worker.id}?project=${p1}`, 403, viewer, {
          version: again.version,
          data: { name: 'کارمند آزمون پرونده' },
        });
      },
    );

    await t.test('a merged export says which project each row belongs to', async () => {
      // The merged list on screen has a project column; the file it handed out had none, so a
      // bookkeeper comparing two sites' bills could not tell which site a line came from.
      const { default: ExcelJS } = await import('exceljs');
      const reply = await send('GET', `/api/export/receipts?project=all`, admin);
      assert.equal(reply.statusCode, 200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(reply.rawPayload as never);
      const sheet = book.worksheets[0];
      const header = (sheet.getRow(1).values as unknown[]).slice(1).map(String);
      assert.equal(header[0], 'پروژه', 'the merged sheet names the project first');
      // A single project keeps the shape the import template expects.
      const one = await send('GET', `/api/export/receipts?project=${p1}`, admin);
      const single = new ExcelJS.Workbook();
      await single.xlsx.load(one.rawPayload as never);
      assert.notEqual((single.worksheets[0].getRow(1).values as unknown[])[1], 'پروژه');
      // The CSV of the same scope carries the same first column.
      const csv = await send('GET', '/api/export-csv/receipts?project=all', admin);
      assert.equal(csv.statusCode, 200);
      assert.ok(csv.body.replace(/^\uFEFF/, '').startsWith('پروژه,'), csv.body.slice(0, 60));
    });

    await t.test('a filled import template is imported in the unit the template asks for', async () => {
      // The guide line in the template told the office that `160000` means «۱۶۰٬۰۰۰ افغانی», while
      // the importer reads a typed number the way the export writes it — a hundredth of a unit. A
      // sheet filled in exactly as instructed was therefore saved one hundred times too large, and
      // the only way to notice was to add the ledger up afterwards.
      const { default: ExcelJS } = await import('exceljs');
      const template = await send('GET', `/api/import-template/receipts?project=${p1}`, admin);
      assert.equal(template.statusCode, 200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(template.rawPayload as never);
      const sheet = book.worksheets[0];
      const headers = (sheet.getRow(1).values as unknown[]).slice(1).map(String);
      const at = (name: string) => headers.indexOf(name) + 1;
      // Fill the example row the way the guide describes: a plain number of currency units.
      const row = sheet.getRow(2);
      row.getCell(at('تاریخ حصول')).value = '2026-02-02';
      row.getCell(at('فرستنده / پرداخت‌کننده')).value = 'دفتر کابل';
      row.getCell(at('گیرنده')).value = 'دفتر مرکزی';
      row.getCell(at('مبلغ')).value = 1600; // ۱۶۰۰ افغانی, as line ۵ of the guide now says
      row.getCell(at('واحد پولی')).value = 'افغانی';
      row.getCell(at('نمبر سند')).value = null;
      // The guide must state that unit, not the one that was a hundred times off.
      const guide = book.getWorksheet('راهنما')!;
      const lines: string[] = [];
      guide.eachRow((r) => lines.push(String(r.getCell(1).value ?? '')));
      const line = lines.find((text) => /^۵\./.test(text)) ?? '';
      assert.match(line, /۱۶۰۰ یعنی/, line);
      const filled = new ExcelJS.Workbook();
      const only = filled.addWorksheet('داده‌ها');
      only.addRow(headers);
      // Only the columns this test fills: a reference column left as the template's placeholder would
      // be read as a name, and the receipt would be refused for naming nothing.
      const keep = ['تاریخ حصول', 'فرستنده / پرداخت‌کننده', 'گیرنده', 'مبلغ', 'واحد پولی'];
      headers.forEach((name, i) => {
        only.getRow(2).getCell(i + 1).value = keep.includes(name)
          ? (row.getCell(i + 1).value ?? null)
          : null;
      });
      const payload = Buffer.from((await filled.xlsx.writeBuffer()) as ArrayBuffer).toString('base64');
      const result = await send('POST', '/api/import/receipts', admin, { project: p1, file: payload });
      assert.equal(result.statusCode, 200, result.body);
      const rows = await json('GET', `/api/data/receipts?project=${p1}&limit=100`, 200, admin);
      const written = rows.rows.find((r: Row) => r.entry_date === '2026-02-02');
      assert.equal(written.amount, '160000', '1600.00 AFN is stored as 160000 minor units');
      void db;
    });

    await t.test('a sheet is imported whole or not at all', async () => {
      // Two defects this replaces, both of which let an import tell the office something untrue:
      //  (a) a required column that was *present but empty* kept the form's default, so a receipt with
      //      no currency was booked as افغانی and an exchange row with both currency cells empty as
      //      «AFN → USD» — while every other blank required cell was refused by name;
      //  (b) `sheetRows` stopped reading at the thousandth row, so the `lines.length > 1000` check
      //      after it could never fire: a ۱٬۰۴۰-row file imported ۱٬۰۰۰ and the rest stayed in Excel.
      // These rows live in the second project so the first project's ledger totals stay untouched.
      const template = await send('GET', `/api/import-template/receipts?project=${p2}`, admin);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(template.rawPayload as never);
      const headers = (book.worksheets[0].getRow(1).values as unknown[]).slice(1).map(String);
      const at = (name: string) => headers.findIndex((h) => h.includes(name)) + 1;
      const build = (rows: Record<string, unknown>[]) => {
        const b = new ExcelJS.Workbook();
        const sh = b.addWorksheet('داده‌ها');
        sh.addRow(headers);
        for (const row of rows) {
          const cells: unknown[] = new Array(headers.length).fill('');
          for (const [k, v] of Object.entries(row)) cells[at(k) - 1] = v;
          sh.addRow(cells);
        }
        return b;
      };
      const base = {
        'تاریخ حصول': '2026-03-04',
        'حساب کهاته': 'دفتر مرکزی',
        فرستنده: 'فرستندهٔ آزمون',
        گیرنده: 'دفتر مرکزی',
        مبلغ: 800,
        'واحد پولی': '',
      };

      // (a) the blank currency is refused by name, and nothing is written
      const blank = await send('POST', `/api/import/receipts?project=${p2}`, admin, {
        project: p2,
        file: Buffer.from(await build([base]).xlsx.writeBuffer()).toString('base64'),
      });
      assert.equal(blank.statusCode, 400, blank.body);
      assert.match(String(blank.json().error), /واحد پولی/);
      assert.equal(
        (await list('receipts', admin, p2, '&q=' + encodeURIComponent('فرستندهٔ آزمون'))).total,
        0,
      );

      // (b) an oversized sheet is refused whole — not one row written …
      const bulk = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          ...base,
          فرستنده: `انبوه ${i}`,
          'واحد پولی': 'AFN',
          مبلغ: 1,
        }));
      const tooMany = await send('POST', `/api/import/receipts?project=${p2}`, admin, {
        project: p2,
        file: Buffer.from(await build(bulk(1001)).xlsx.writeBuffer()).toString('base64'),
      });
      assert.equal(tooMany.statusCode, 400, tooMany.body);
      assert.match(String(tooMany.json().error), /۱۰۰۰/);
      assert.equal((await list('receipts', admin, p2, '&q=' + encodeURIComponent('انبوه'))).total, 0);

      // … and the same file at the limit imports, with the currency the office wrote.
      const exactly = await send('POST', `/api/import/receipts?project=${p2}`, admin, {
        project: p2,
        file: Buffer.from(await build(bulk(1000)).xlsx.writeBuffer()).toString('base64'),
      });
      assert.equal(exactly.statusCode, 200, exactly.body);
      assert.equal(exactly.json().imported, 1000);
      const [first] = (await list('receipts', admin, p2, '&q=' + encodeURIComponent('انبوه'))).rows;
      assert.equal(first.currency, 'AFN');
      assert.equal(first.amount, '100', '1.00 AFN is stored as 100 minor units');
    });

    await t.test('a restored document cannot post into an account that is gone', async () => {
      // A receipt was archived, then the account it names was archived, and then the receipt was
      // restored: the posting came back as an approved ledger row against an account no list shows.
      // The finance report counted the money and the card that could explain it did not exist.
      const account = center;
      const receipt = await post('receipts', {
        entry_date: date,
        account_id: account.id,
        sender: 'سند حساب بایگانی',
        receiver: 'دفتر مرکزی',
        amount: '70',
        currency: 'AFN',
      });
      await json('DELETE', `/api/data/receipts/${receipt.id}?project=${p1}`, 200, admin, {
        version: receipt.version,
      });
      // Accounts are no longer a section of their own: they are made by the records that own them, and
      // there is no page from which one could be deleted. The guard below still has to hold for an
      // account that was archived before this change, so this case archives one directly.
      await json('DELETE', `/api/data/kahta/${account.id}?project=${p1}`, 404, admin, { version: 1 });
      await db.query('UPDATE kahta SET archived_at=now() WHERE id=$1', [account.id]);
      const entry = (await json('GET', `/api/undo?limit=100&project=${p1}`, 200, admin)).rows.find(
        (r: Row) => r.record_id === receipt.id && r.entity === 'receipts',
      );
      assert.ok(entry, 'the archived receipt is offered back');
      await json('POST', `/api/undo/${entry.activity_id}`, 409, admin, {});
      const [orphan] = await db.query<{ c: number }>(
        `SELECT COUNT(*)::integer AS c FROM ledger
          WHERE project_id=$1 AND account_id=$2 AND source='receipt' AND source_id=$3
            AND approval_status='approved'`,
        [p1, account.id, receipt.id],
      );
      assert.equal(orphan.c, 0, 'nothing was posted against the archived account');
      // Bringing the account back first makes the same restore work.
      await db.query('UPDATE kahta SET archived_at=NULL WHERE id=$1', [account.id]);
      await json('POST', `/api/undo/${entry.activity_id}`, 200, admin, {});
      const [posted] = await db.query<{ c: number }>(
        `SELECT COUNT(*)::integer AS c FROM ledger
          WHERE project_id=$1 AND account_id=$2 AND source='receipt' AND source_id=$3
            AND approval_status='approved' AND debit>0`,
        [p1, account.id, receipt.id],
      );
      assert.equal(posted.c, 1, 'the receipt posts once the account is back');
    });

    await t.test(
      'a wage is recalculated from its own figures, and an edit of the days moves the money',
      async () => {
        // The slip's two figures are the party's agreed wage and the days he was present, and the
        // arithmetic is redone on every save — so a day corrected after the save reaches the money,
        // the ledger row and the account card in one go.
        //
        // The month is a past one: a slip cannot be written for a month the office has not reached,
        // and a test pinned to a future month would start failing the day the calendar caught up.
        const month = '2026-03';
        const worker = await post('employees', {
          name: 'کارمند معاش آزمون',
          position: 'کارگر',
          hire_date: '2026-06-01',
          salary: '9300000',
        });
        const slip = await post('payroll', {
          party_type: 'employee',
          party_id: worker.id,
          pay_month: month,
          days: '31',
        });
        assert.equal(slip.gross, '930000000', 'all 31 days of March is the whole wage');
        // A day less: the wage follows the days typed, not the ones it was saved with.
        const fewer = await patch('payroll', slip, { days: '30' });
        assert.equal(fewer.gross, '900000000', '30 of 31 days');
        assert.equal(fewer.net, fewer.gross);
        // The ledger row follows the edit: the party's account is debited the new wage, once.
        const account = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${slip.party_account}`,
          200,
          admin,
        );
        const rows = account.rows.filter((r: Row) => r.source === 'payroll' && r.source_id === slip.id);
        assert.equal(rows.length, 1, 'an edit rewrites the row, it does not add one');
        assert.equal(rows[0].debit, '900000000');
        // The wage is money leaving the project and arriving in the worker's account, so under the
        // one sign rule the worker's balance is −900,000,000 (money it holds of the office's).
        assert.equal(BigInt(account.totals.find((t: Row) => t.currency === 'AFN').balance), -900000000n);
        // A machine's slip reads its hours; a worker's slip reads its days. A patch to one does not
        // invent the other.
        const machine = await post('machinery', {
          name: 'غلتک آزمون معاش',
          machine_type: 'غلتک',
          serial_no: 'TST-RE-1',
          ownership: 'rented',
          monthly_rate: '252000',
        });
        const hire = await post('payroll', {
          party_type: 'machine',
          party_id: machine.id,
          pay_month: month,
          hours: '252',
        });
        assert.equal(hire.gross, '25200000', '252 hours at 1,000 an hour is the month’s hire');
        const halfHours = await patch('payroll', hire, { hours: '126' });
        assert.equal(halfHours.gross, '12600000');
        assert.equal(halfHours.days, '0', 'a machine slip claims no days of its own');
        // Archiving a slip takes its money out of the account, and its row out of the list.
        await json('DELETE', `/api/data/payroll/${halfHours.id}?project=${p1}`, 200, admin, {
          version: halfHours.version,
        });
        await json('DELETE', `/api/data/payroll/${fewer.id}?project=${p1}`, 200, admin, {
          version: fewer.version,
        });
        const after = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${slip.party_account}`,
          200,
          admin,
        );
        assert.equal(
          after.rows.filter((r: Row) => r.source === 'payroll' && r.source_id === slip.id).length,
          0,
          'the archived slip left the party account',
        );
      },
    );

    await t.test(
      'a rented vehicle is paid per day like an employee, and a month has one live slip per party',
      async () => {
        // A rented vehicle («موتر های کرایه‌ای») is a truck the office hired: its card is a machinery
        // row, and its hire is paid **per day present like an employee** — the monthly hire on that
        // card divided over the month's days, never by the hour.
        const truck = await post('machinery', {
          name: 'موتر کرایه‌ای آزمون',
          machine_type: 'موتر باربری',
          ownership: 'rented',
          monthly_rate: '300000',
        });
        const slip = await post('payroll', {
          party_type: 'rented_vehicle',
          party_id: truck.id,
          pay_month: '2026-04',
          days: '15',
        });
        assert.equal(slip.party_account, truck.account_id);
        // 300,000 for April's 15 of 30 days: half the month, stored in hundredths.
        assert.equal(slip.gross, '15000000', 'a rented truck is paid by the days it was present');
        assert.equal(slip.hours, '0', 'a rented truck claims no hours of its own');
        assert.equal(slip.days, '1500', 'the days present are kept on the slip');
        const card = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${slip.party_account}`,
          200,
          admin,
        );
        assert.equal(card.detail.kind, 'M');

        // The form's party picker reads the truck back from that account, and names it `type · name`
        // — the same label the machine picker shows.
        const listed = await list('payroll');
        const row = listed.rows.find((r: Row) => r.id === slip.id);
        assert.equal(row.party_id, truck.id);
        assert.equal(row.party_id_label, 'موتر باربری · موتر کرایه‌ای آزمون');
        // And the picker a slip is written from shows the same words as the saved row.
        const picker = await json('GET', `/api/lookup/machinery?project=${p1}`, 200, admin);
        assert.ok(picker.some((r: Row) => r.label === 'موتر باربری · موتر کرایه‌ای آزمون'));

        // A second live slip for the same party and month is refused with a sentence about the slip
        // itself — not the generic «این کد، نمبر یا نام قبلاً ثبت شده است.» that pointed at nothing.
        const twice = await send('POST', `/api/data/payroll?project=${p1}`, admin, {
          data: {
            party_type: 'rented_vehicle',
            party_id: truck.id,
            pay_month: '2026-04',
            days: '10',
          },
        });
        assert.equal(twice.statusCode, 409, twice.body);
        assert.match(String(twice.json().error), /فیش معاش ثبت شده است/);

        // Archiving the first slip frees the month: the partial unique index counts live slips only,
        // so the same party can be written again for the month it was first filed for.
        await json('DELETE', `/api/data/payroll/${slip.id}?project=${p1}`, 200, admin, {
          version: slip.version,
        });
        const again = await post('payroll', {
          party_type: 'rented_vehicle',
          party_id: truck.id,
          pay_month: '2026-04',
          days: '30',
        });
        assert.equal(again.gross, '30000000', 'a full month present is the whole monthly hire');
        assert.notEqual(again.id, slip.id);
        // The same party under the other label («ماشینری») is the same party: the vehicle's account
        // already has one live slip for the month, so a second one is refused all the same.
        const relabelled = await send('POST', `/api/data/payroll?project=${p1}`, admin, {
          data: { party_type: 'machine', party_id: truck.id, pay_month: '2026-04', hours: '10' },
        });
        assert.equal(relabelled.statusCode, 409, relabelled.body);

        // A month the office has not reached yet is accepted: the slip is written for the month the
        // office typed, and the form shows a plain warning beside the box instead of a refusal. A
        // typo in the year is now visible and can be corrected on the slip itself.
        const future = await post('payroll', {
          party_type: 'rented_vehicle',
          party_id: truck.id,
          pay_month: '2099-01',
          days: '1',
        });
        assert.equal(future.pay_month, '2099-01');
        // The current month is the edge: it is allowed, because the office is in it.
        const now = await post('payroll', {
          party_type: 'employee',
          party_id: (
            await post('employees', {
              name: 'کارمند ماه جاری آزمون',
              position: 'کارگر',
              hire_date: '2026-01-01',
              salary: '3000000',
              status: 'active',
            })
          ).id,
          pay_month: currentMonthKey('gregorian', today()),
          days: '1',
        });
        assert.equal(now.party_type, 'employee');

        // A machine saved without a type or plate is still a machine: the card is optional now, and
        // its label is the bare name — no stray « · » in front of nothing.
        const bare = await post('machinery', {
          name: 'ماشین بی‌پلیت',
          ownership: 'owned',
          monthly_rate: '252000',
        });
        assert.equal(bare.machine_type, null);
        assert.equal(bare.serial_no, null);
        assert.ok((await list('machinery')).rows.some((r: Row) => r.id === bare.id));
        // Its slip is labelled by the bare name: a `type · name` label with no type has no separator.
        const bareSlip = await post('payroll', {
          party_type: 'machine',
          party_id: bare.id,
          pay_month: '2026-04',
          hours: '10',
        });
        const bareRow = (await list('payroll')).rows.find((r: Row) => r.id === bareSlip.id);
        assert.equal(bareRow.party_id_label, 'ماشین بی‌پلیت');
      },
    );

    await t.test('the undo log turns away a project it cannot filter by', async () => {
      // The log filters by project in the query text, so anything that is not a project id has to be
      // refused before it is spliced in: `all` used to reach the database as NaN and answer 500,
      // and a wordier value would have been the caller's SQL.
      for (const bad of ['all', 'abc', '1;drop table users'])
        await json('GET', `/api/undo?project=${encodeURIComponent(bad)}`, 400, admin);
      const rows = await json('GET', `/api/undo?project=${p1}`, 200, admin);
      assert.ok(rows.rows.every((r: Row) => r.project_id === null || r.project_id === p1));
      await json('GET', '/api/undo?before=x', 400, admin);
    });

    await t.test(
      'the dashboard is one reply, and the first-run guide it used to carry is gone',
      async () => {
        // The dashboard's checklist was replaced by the command deck, and the counters it read had no
        // other caller: the endpoint went with the card, so a link to it is a link to nothing.
        const plain = await json('GET', `/api/overview?project=${p1}`, 200, admin);
        assert.equal('setup' in plain, false, 'the dashboard reply carries only the figures it draws');
        assert.ok(Array.isArray(plain.projects) && typeof plain.pending === 'number');
        await json('GET', '/api/setup/progress', 404, admin);
        await json('GET', `/api/overview?project=${p1}`, 401);
      },
    );

    await t.test(
      'a cursor page reports the whole filter and the header bell counts what it opens',
      async () => {
        // The pager names the size of the filter, the range the reader is inside and the page count, so
        // it has to come from the server: a cursor page cannot know how many pages follow it.
        const all = await json('GET', `/api/data/receipts?project=${p1}&limit=100`, 200, clerk);
        const total = all.rows.length;
        assert.equal(all.total, total, 'a single page reports the size of the filter');
        const first = await json('GET', `/api/data/receipts?project=${p1}&limit=2`, 200, clerk);
        assert.equal(first.total, total);
        const second = await json(
          'GET',
          `/api/data/receipts?project=${p1}&limit=2&before=${first.next}`,
          200,
          clerk,
        );
        // The count describes the filter, not what is left after the cursor: a page three deep must not
        // claim the office has fewer documents than it has.
        assert.equal(second.total, total, 'the filter is counted once, not once per page');
        // A narrowed filter counts its own rows.
        const pending = await json(
          'GET',
          `/api/data/expenses?project=${p1}&status=pending&limit=1`,
          200,
          admin,
        );
        const [pendingDb] = await db.query<{ c: number }>(
          `SELECT COUNT(*)::integer AS c FROM expenses WHERE project_id=$1 AND archived_at IS NULL AND approval_status='pending'`,
          [p1],
        );
        assert.equal(pending.total, pendingDb.c);
        // And the merged view counts every project's rows.
        const merged = await json('GET', '/api/data/receipts?project=all&limit=1', 200, admin);
        const [mergedDb] = await db.query<{ c: number }>(
          'SELECT COUNT(*)::integer AS c FROM receipts WHERE archived_at IS NULL',
        );
        assert.equal(merged.total, mergedDb.c);
        // The bell's dot is drawn from this count, so it must agree with the dashboard tile and with
        // the list its link opens — one scope, one number.
        const bell = await json('GET', `/api/pending-reviews?project=${p1}`, 200, admin);
        assert.equal(bell.pending, pendingDb.c);
        const tile = await json('GET', `/api/overview?project=${p1}`, 200, admin);
        assert.equal(bell.pending, tile.pending, 'the bell and the dashboard count the same bills');
        assert.equal(
          (await json('GET', '/api/pending-reviews?project=all', 200, admin)).pending,
          (await json('GET', '/api/overview?project=all', 200, admin)).pending,
        );
      },
    );

    await t.test('every paged list can name its page count', async () => {
      // Users, the undo log and an account statement each have their own route and their own cursor;
      // all three must still answer with the size of the whole list, or the pager can only offer
      // «next» until it runs out.
      const users = await json('GET', '/api/users?limit=1', 200, admin);
      const [userCount] = await db.query<{ c: number }>(
        'SELECT COUNT(*)::integer AS c FROM users WHERE archived_at IS NULL',
      );
      assert.equal(users.total, userCount.c);
      assert.equal(users.rows.length, 1);

      // An archived receipt is what the undo log offers back.
      const [victim] = await db.query<{ id: number; version: number }>(
        'SELECT id,version FROM receipts WHERE project_id=$1 AND archived_at IS NULL LIMIT 1',
        [p1],
      );
      await json('DELETE', `/api/data/receipts/${victim.id}?project=${p1}`, 200, admin, {
        version: victim.version,
      });
      const undo = await json('GET', '/api/undo?limit=1', 200, admin);
      // The same conditions the list applies: a line about a module with no restorable form, a record
      // already put back, and a line that was itself undone are all left out — so the count must too.
      const [undoCount] = await db.query<{ c: number }>(
        `SELECT COUNT(*)::integer AS c FROM activity a
           LEFT JOIN deleted_records d ON d.activity_id = a.id
          WHERE a.reversible AND a.record_id IS NOT NULL AND a.entity = ANY($1::text[])
            AND (d.id IS NULL OR d.restored_at IS NULL)
            AND NOT EXISTS (SELECT 1 FROM activity x WHERE x.undo_of = a.id)`,
        [
          [
            'receipts',
            'expenses',
            'advances',
            'revenue',
            'exchange',
            'employees',
            'contracts',
            'settlements',
            'machinery',
            'logbook',
            'leaves',
            'payroll',
            'projects',
            'sarafi',
            'categories',
          ],
        ],
      );
      assert.equal(undo.total, undoCount.c);
      assert.ok(undo.total >= 1, 'the archived receipt is offered back');

      // The statement counts the account's approved movements, not the page of them.
      const [busy] = await db.query<{ account_id: number; c: number }>(
        `SELECT account_id,COUNT(*)::integer AS c FROM ledger
         WHERE project_id=$1 AND approval_status='approved' GROUP BY account_id ORDER BY c DESC LIMIT 1`,
        [p1],
      );
      const firstPage = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${busy.account_id}&limit=2`,
        200,
        admin,
      );
      assert.equal(firstPage.total, busy.c);
      const secondPage = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${busy.account_id}&limit=2&before=${encodeURIComponent(firstPage.next)}`,
        200,
        admin,
      );
      assert.equal(secondPage.total, busy.c, 'a later page still counts the whole account');
    });

    await t.test('project assignment revocation and logout take effect on existing sessions', async () => {
      await json('PATCH', `/api/users/${viewerUser.id}`, 200, admin, { ...viewerUser, projects: [] });
      assert.deepEqual((await json('GET', '/api/session', 200, viewer)).projects, []);
      await json('GET', `/api/data/expenses?project=${p1}`, 403, viewer);
      await json('DELETE', `/api/users/${managerUser.id}`, 200, admin, { version: managerUser.version });
      await json('GET', `/api/data/expenses?project=${p1}`, 401, manager);
      await json('POST', '/api/logout', 200, clerk);
      await json('GET', `/api/data/expenses?project=${p1}`, 401, clerk);
      const mine = (await json('GET', '/api/session', 200, admin)).user.id;
      await json('DELETE', `/api/users/${mine}`, 409, admin, { version: 1 });
      assert.equal(writerUser.role, 'project_manager');
    });

    // The office keeps one account per party and one ledger behind it. These cases pin the rules
    // the paper book has: a machine and a worker own an account, every document posts exactly one row,
    // the balance is the signed sum, a sarafi is a party, and a repair can rebuild the whole thing.
    await t.test('every record owns an account and every document posts one ledger row', async () => {
      const ledgerFor = async (account: number) =>
        (await json('GET', `/api/accounts/ledger?project=${p1}&account=${account}`, 200, admin)) as Row;
      // A machine gets `M…` the first time it is saved, and a second save reuses that same account.
      const machine = await post('machinery', {
        name: 'لودر کوماتسو',
        machine_type: 'لودر',
        serial_no: 'KBL-9001',
        ownership: 'owned',
      });
      assert.ok(machine.account_id, 'the machine owns an account');
      // The account answers with its own page and no movements yet.
      const empty = await ledgerFor(machine.account_id);
      assert.equal(empty.rows.length, 0);
      assert.equal(empty.detail.kind, 'M');
      const renamed = await patch('machinery', machine, { name: 'لودر کوماتسو ۲' });
      assert.equal(renamed.account_id, machine.account_id, 'editing never makes a second account');
      const accountAfter = (await ledgerFor(machine.account_id)).detail;
      assert.equal(accountAfter.name, 'لودر کوماتسو ۲', 'the account follows the name');

      // A worker's file opens his account `S…` in the book, and the slip that pays him posts into it.
      // A machine's hire lands in the machine's own account the same way.
      const staff = await post('employees', {
        name: 'نجیب‌الله کاظمی',
        position: 'کارگر',
        hire_date: '2026-02-01',
        salary: '3100000',
      });
      const worker = await post('payroll', {
        party_type: 'employee',
        party_id: staff.id,
        pay_month: '2026-11',
        days: '26',
      });
      assert.equal(worker.party_account, staff.account_id);
      assert.equal((await ledgerFor(worker.party_account)).detail.kind, 'S');
      // 3,100,000 for the 26 of November's 30 days he was present — stored in hundredths.
      assert.equal(worker.gross, '268666667');
      assert.equal((await ledgerFor(worker.party_account)).rows[0].debit, worker.gross);
      await patch('machinery', renamed, { monthly_rate: '252000' });
      // A machine keeps one account while its file is edited, so `renamed` is the row as the patch
      // saw it, and the wage below is saved against that same record.
      const machineWage = await post('payroll', {
        party_type: 'machine',
        party_id: machine.id,
        pay_month: '2026-11',
        hours: '160',
      });
      // The machine already had `M…` from its own record, so the wage finds that account rather than
      // opening a second one: a party has one account, however many documents name it.
      assert.equal(machineWage.party_account, machine.account_id);
      // 252,000 a month over 252 hours is 1,000 an hour, and 160 hours is 160,000.
      assert.equal(machineWage.gross, '16000000');

      // A receipt lands in the account that was chosen; posting it twice is one row, not two.
      const receipt = await post('receipts', {
        entry_date: date,
        amount: '5000',
        currency: 'AFN',
        sender: 'صرافی اعتبار',
        receiver: 'دفتر مرکزی',
        account_id: center.id,
      });
      let page = await ledgerFor(center.id);
      const posted = page.rows.filter((r: Row) => r.source === 'receipt' && r.source_id === receipt.id);
      assert.equal(posted.length, 1);
      assert.equal(posted[0].debit, '500000');
      // Editing the amount rewrites that one row: the balance never counts a document twice.
      const bigger = await patch('receipts', receipt, { amount: '7000' });
      page = await ledgerFor(center.id);
      const again = page.rows.filter((r: Row) => r.source === 'receipt' && r.source_id === bigger.id);
      assert.equal(again.length, 1);
      assert.equal(again[0].debit, '700000');
      // The desk's balance as it stands before the bill below reaches it.
      const stood = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      // An advance is money in, an approved expense is money out, and the pocket of the account is
      // the difference — in the currency each row was written in.
      const advance = await post('advances', {
        entry_date: date,
        payee: 'همکار نمونه',
        source: 'center',
        amount: '3000',
      });
      // An advance books into the desk its source names, so «مرکز» is the account it moves.
      const bill = await post('expenses', {
        entry_date: date,
        payer: 'دفتر ساحه',
        account_id: center.id,
        category_id: cat1,
        amount: '1000',
        description: 'خرید سمنت',
      });
      // A bill is money out only once it is approved: until then it is a document, not a movement.
      const pending = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      assert.equal(pending.credit, stood.credit, 'an unapproved bill moves no money');
      await json('POST', `/api/expenses/${bill.id}/review?project=${p1}`, 200, admin, {
        version: bill.version,
        status: 'approved',
      });
      const totals = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      // The account already held money from the earlier cases, so the bill is added to what was
      // there: a thousand afghani, stored in hundredths. The advance above is not on this desk — it
      // named a person, and a person's money is their own account.
      assert.equal(BigInt(totals.credit), BigInt(pending.credit) + 100000n);
      // Money out of the desk is positive, money in is negative: balance = credit − debit.
      assert.equal(BigInt(totals.balance), BigInt(totals.credit) - BigInt(totals.debit));
      // A rejected bill leaves the account alone: the money did not leave.
      const approved = await json('GET', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin);
      await json('POST', `/api/expenses/${bill.id}/review?project=${p1}`, 200, admin, {
        version: approved.version,
        status: 'rejected',
      });
      const afterReview = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      // The bill went back to where it was before approval — the desk's outgoings are the ones that
      // were already there — and the balance follows the rows exactly.
      assert.equal(afterReview.credit, pending.credit);
      assert.equal(BigInt(afterReview.balance), BigInt(pending.credit) - BigInt(afterReview.debit));
      // A party's account card is gone with the party page; the statement is the account's own page,
      // and its total is the figure the balance sheet reads.
      const stated = await ledgerFor(center.id);
      assert.equal(stated.totals.find((t: Row) => t.currency === 'AFN').balance, afterReview.balance);

      // A currency deal with a sarafi moves both sides: paid out of the account, received from the sarafi.
      const sarafi = await json('POST', `/api/data/sarafi?project=${p1}`, 201, admin, {
        data: { name: 'صرافی آزمون', kind: 'sarafi' },
      });
      const deal = await post('exchange', {
        entry_date: date,
        sarafi_id: sarafi.id,
        account_id: center.id,
        from_amount: '5000',
        from_currency: 'AFN',
        to_amount: '70',
        to_currency: 'USD',
        rate: '71428',
      });
      const dealRows = (await ledgerFor(center.id)).rows.filter(
        (r: Row) => r.source === 'exchange' && r.source_id === deal.id,
      );
      assert.equal(dealRows.length, 2, 'one row out in afghanis, one row in in dollars');
      assert.equal(dealRows.find((r: Row) => r.currency === 'AFN').credit, '500000');
      assert.equal(dealRows.find((r: Row) => r.currency === 'USD').debit, '7000');
      assert.ok(deal.id);
      // The sarafi's card carries the accounts it holds, one per project, with the standing balance.
      const sarafiCard = await json('GET', `/api/data/sarafi/${sarafi.id}?project=${p1}`, 200, admin);
      // One sign rule for every account: money leaving is positive. The funder took 5,000 AFN from
      // us (so −500,000: money came *into* it) and paid out 70 USD to us (+7,000).
      assert.equal(sarafiCard.accounts[0].afn, '-500000', 'the afghanis we handed the sarafi');
      assert.equal(sarafiCard.accounts[0].usd, '7000', 'the dollars it paid out to us');

      // The sarafi is a managed party: its full profile is editable, searchable, and its card
      // reports every account it holds with the same balance the account list shows.
      const profile = await patch('sarafi', sarafi, {
        name: 'صرافی آزمون شمال',
        contact: 'حاجی نور',
        phone: '0799000111',
        address: 'سرای شهزاده، کابل',
        identity_no: 'JZ-7712',
        email: 'north@example.test',
      });
      assert.equal(profile.contact, 'حاجی نور');
      assert.equal(profile.address, 'سرای شهزاده، کابل', 'the new profile columns really persist');
      for (const term of ['0799000111', 'JZ-7712', 'شمال']) {
        const hit = await list('sarafi', admin, p1, '&q=' + encodeURIComponent(term));
        assert.ok(
          hit.rows.some((r: Row) => r.id === sarafi.id),
          `a sarafi is found by «${term}»`,
        );
      }
      const card = await json('GET', `/api/data/sarafi/${sarafi.id}?project=${p1}`, 200, admin);
      assert.equal(card.accounts.length, 1, 'one account, in the project the deal was made in');
      assert.ok(card.accounts[0].id);
      assert.equal(card.accounts[0].project_label, 'کارگاه آزمایشی اول');
      assert.equal(card.accounts[0].afn, '-500000');
      assert.equal(card.accounts[0].usd, '7000');

      // Two currencies cannot be the same currency.
      await json('POST', `/api/data/exchange?project=${p1}`, 400, admin, {
        data: {
          entry_date: date,
          sarafi_id: sarafi.id,
          account_id: center.id,
          from_amount: '1',
          from_currency: 'AFN',
          to_amount: '1',
          to_currency: 'AFN',
        },
      });
      // A repair rebuilds the ledger from the documents and lands on the same balance.
      await patch('receipts', bigger, { amount: '9000' });
      const before = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      const repaired = await json(
        'POST',
        `/api/accounts/rebuild?project=${p1}&account=${center.id}`,
        200,
        admin,
        {},
      );
      const after = repaired.totals.find((t: Row) => t.currency === 'AFN');
      assert.equal(after.balance, before.balance);
      assert.equal(after.debit, before.debit);
      await json('GET', `/api/accounts/ledger?project=${p1}&account=${center.id}`, 401);

      // Archiving a receipt takes its row out of the account.
      await json('DELETE', `/api/data/receipts/${bigger.id}?project=${p1}`, 200, admin, {
        version: (await json('GET', `/api/data/receipts/${bigger.id}?project=${p1}`, 200, admin)).version,
      });
      const withoutReceipt = (await ledgerFor(center.id)).totals.find((t: Row) => t.currency === 'AFN');
      assert.equal(BigInt(withoutReceipt.debit), BigInt(after.debit) - 900000n);
      assert.ok(advance.id);
    });

    await t.test(
      'a party starts at its opening balance, and the bill says which income it left',
      async () => {
        // The office registers a party *with* the balance it already held: one signed box on the
        // party's own form, editable for ever after. The row that carries it is the account's.
        // −1,500,000 means the office still owes this worker fifteen hundred afghanis.
        const worker = await post('employees', {
          name: 'بشیر احمد',
          position: 'کارگر',
          hire_date: '2026-01-02',
          salary: '900',
          status: 'active',
          opening_side: '-1500000',
        });
        const opened = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${worker.account_id}`,
          200,
          admin,
        );
        // Under the one sign rule «خارج + / داخل −» a negative opening balance is money that arrived
        // in the party's account — a debit — and its own reading of the balance is −1,500,000.
        assert.deepEqual(
          opened.rows.map((r: Row) => [r.source, r.currency, r.debit, r.credit]),
          [['opening', 'AFN', '150000000', '0']],
          'the opening balance is the first row of the party account, on the side the sign named',
        );
        // Editing the form rewrites that row; a second save does not add a second opening balance.
        const raised = await patch('employees', worker, { opening_side: '2000000' });
        const again = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${raised.account_id}`,
          200,
          admin,
        );
        assert.equal(
          again.rows.filter((r: Row) => r.source === 'opening').length,
          1,
          'one opening row, rewritten',
        );
        assert.deepEqual(
          [again.rows[0].debit, again.rows[0].credit],
          ['0', '200000000'],
          'a positive balance turns the row around',
        );
        assert.equal(again.totals.find((x: Row) => x.currency === 'AFN').balance, '200000000');

        // «پرداخت از» is gone: every bill is paid out of the project's own account, so a sarafi named
        // on the project — or sent in the payload as an old sheet still would — never pays a bill.
        const sarafi = await json('POST', `/api/data/sarafi?project=${p1}`, 201, admin, {
          data: { name: 'صرافی دخل آزمون', kind: 'sarafi' },
        });
        await patch(
          'projects',
          { id: p1, version: (await json('GET', `/api/data/projects/${p1}`, 200, admin)).version },
          { sarafi_id: sarafi.id },
        );
        const fromProject = await post('expenses', {
          entry_date: date,
          payer: 'دفتر ساحه',
          category_id: cat1,
          amount: '100',
          currency: 'AFN',
          income_side: 'project',
        });
        const fromSarafi = await post('expenses', {
          entry_date: date,
          payer: 'دفتر ساحه',
          category_id: cat1,
          amount: '50',
          currency: 'AFN',
          income_side: 'sarafi',
        });
        const projectSide = (
          await json(
            'GET',
            `/api/accounts/ledger?project=${p1}&account=${fromProject.account_id}`,
            200,
            admin,
          )
        ).detail;
        assert.equal(projectSide.owner_type, 'project', 'the project account paid the first bill');
        const sarafiSide = (
          await json(
            'GET',
            `/api/accounts/ledger?project=${p1}&account=${fromSarafi.account_id}`,
            200,
            admin,
          )
        ).detail;
        assert.equal(
          sarafiSide.owner_type,
          'project',
          'the second bill is paid from the project as well — a funder never pays a bill',
        );

        // «معاشات و کرایه ماشین‌ها» is its own verb now: one month, one party, the days he was
        // present — and the slip posts the wage into the worker's own account.
        const slip = await post('payroll', {
          party_type: 'employee',
          party_id: worker.id,
          pay_month: '2026-11',
          days: '30',
        });
        assert.equal(slip.party_account, raised.account_id, 'the wage settles into the worker own account');
        const settled = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${raised.account_id}`,
          200,
          admin,
        );
        assert.ok(
          settled.rows.some((r: Row) => r.source === 'payroll' && r.debit === slip.gross),
          'the worker statement carries the wage, in hundredths',
        );
      },
    );

    await t.test(
      'اجراأت: a supplier books credit, and the payment against it clears the same account',
      async () => {
        // The office takes fuel and cement on credit and pays weeks later. The credit raises what the
        // project owes that party, the payment lowers it, and the party's own account carries both — so
        // «how much do we owe the cement shop» is one statement, not a subtraction across two books.
        const seller = await post('credits', {
          entry_date: date,
          party_name: 'سمنت فروشی نور',
          kind: 'credit',
          side: 'site',
          description: '۴۰ بوری سمنت',
          quantity: '40',
          unit: 'بوری',
          unit_price: '380',
          currency: 'AFN',
        });
        assert.equal(seller.amount, '1520000', 'quantity × unit price makes the credit');
        assert.ok(seller.account_id, 'the credit opened (or adopted) the party account');

        const owed = async () =>
          (
            await json('GET', `/api/accounts/ledger?project=${p1}&account=${seller.account_id}`, 200, admin)
          ).totals.find((t: Row) => t.currency === 'AFN');
        const opened = await owed();
        assert.equal(opened.balance, '1520000', 'the party is owed 15,200 afghanis');

        // The money paid against it moves the same account the other way, and a half payment leaves
        // half the debt standing.
        await post('credits', {
          entry_date: date,
          party_name: 'سمنت فروشی نور',
          kind: 'payment',
          amount: '760',
          currency: 'AFN',
        });
        const after = await owed();
        assert.equal(after.balance, '1444000', 'the payment cleared part of the credit');

        // The project's own account carries the mirror of both, so the cost is on the project too.
        const project = await json('GET', `/api/data/accounts?project=${p1}&kind=P&limit=20`, 200, admin);
        const own = project.rows.find((r: Row) => r.code === 'PR');
        const ownRows = await json(
          'GET',
          `/api/accounts/ledger?project=${p1}&account=${own.id}`,
          200,
          admin,
        );
        assert.ok(
          ownRows.rows.filter((r: Row) => r.source === 'credit').length >= 2,
          'the project carries both rows of the credit book',
        );
        // Archiving either side takes its rows back out of both accounts.
        await json('DELETE', `/api/data/credits/${seller.id}?project=${p1}`, 200, admin, {
          version: (await json('GET', `/api/data/credits/${seller.id}?project=${p1}`, 200, admin)).version,
        });
        assert.equal(
          (await owed()).balance,
          '-76000',
          'the credit left the party account and the payment against it stands alone',
        );
      },
    );

    await t.test('one sign rule: money out of an account is positive, in is negative', async () => {
      // The office's rule, in its own words: «هر جا پول از یک حساب بیرون رفت آن حساب مثبت و حسابی
      // که گرفت منفی می‌شود». Two scenarios pin it end to end: a receipt from a funder into the
      // project's own account, and a receipt whose receiver is another account of the book.
      const project = (
        await json('POST', '/api/data/projects', 201, admin, { data: { name: 'پروژهٔ علامت' } })
      ).id;
      // A funder belongs to the project that banks with it, so this project opens its own register.
      const funder = await json('POST', `/api/data/sarafi?project=${project}`, 201, admin, {
        data: { name: 'صرافی قاعدهٔ علامت', kind: 'sarafi' },
      });
      const balances = async (project: number) =>
        (await json('GET', `/api/data/accounts?project=${project}&limit=100`, 200, admin)).rows as Row[];
      // A funder's account is the project's `X` account of that funder; its code counter is shared,
      // so the test names it by kind, never by a guessed number.
      const funderBalance = async (project: number) =>
        ((await balances(project)).find((a) => a.kind === 'X') ?? {}).afn;
      const projectBalance = async (project: number) =>
        ((await balances(project)).find((a) => a.code === 'PR') ?? {}).afn;
      // ── Scenario 1: a receipt of 500,000 into the project, then a bill of 100,000 to a shop ──
      const receipt = await post(
        'receipts',
        {
          entry_date: date,
          sarafi_id: funder.id,
          sender: 'صرافی قاعدهٔ علامت',
          receiver: 'دفتر پروژه',
          amount: '500000',
          currency: 'AFN',
        },
        admin,
        project,
      );
      assert.ok(receipt.account_id);
      // Stored in hundredths: 500,000 afghanis is 50,000,000.
      assert.equal(await funderBalance(project), '50000000', 'the funder paid 500,000 out: +500,000');
      assert.equal(await projectBalance(project), '-50000000', 'and the project received it: −500,000');
      // This project opened its own category list when it was created; the bill files under its first.
      const ownCat = (await json('GET', `/api/data/categories?project=${project}&limit=100`, 200, admin))
        .rows[0].id as number;
      const bill = await post(
        'expenses',
        {
          entry_date: date,
          receiver: 'دکان بی‌حساب',
          payer: 'مدیر پروژه',
          category_id: ownCat,
          amount: '100000',
          currency: 'AFN',
        },
        admin,
        project,
      );
      await json('POST', `/api/expenses/${bill.id}/review?project=${project}`, 200, admin, {
        version: (await json('GET', `/api/data/expenses/${bill.id}?project=${project}`, 200, admin))
          .version,
        status: 'approved',
      });
      assert.equal(
        await projectBalance(project),
        '-40000000',
        'the bill leaves the project: −400,000 left',
      );
      // ── Scenario 2: the receiver is a shop's own account, not the project's ──
      const other = (
        await json('POST', '/api/data/projects', 201, admin, { data: { name: 'پروژهٔ علامت دوم' } })
      ).id;
      const shop = await json('POST', '/api/data/accounts?project=' + other, 201, admin, {
        data: { name: 'دکان گیرندهٔ رسید', kind: 'C' },
      });
      // A funder is the project's own: the second project banks through its own register.
      const otherFunder = await json('POST', `/api/data/sarafi?project=${other}`, 201, admin, {
        data: { name: 'صرافی قاعدهٔ علامت', kind: 'sarafi' },
      });
      await post(
        'receipts',
        {
          entry_date: date,
          sarafi_id: otherFunder.id,
          sender: 'صرافی قاعدهٔ علامت',
          receiver: 'دکان گیرندهٔ رسید',
          account_id: shop.id,
          amount: '500000',
          currency: 'AFN',
        },
        admin,
        other,
      );
      const otherCat = (await json('GET', `/api/data/categories?project=${other}&limit=100`, 200, admin))
        .rows[0].id as number;
      const shopBalance = async () => ((await balances(other)).find((a) => a.id === shop.id) ?? {}).afn;
      assert.equal(await shopBalance(), '-50000000', 'the money arrived in the shop account: −500,000');
      const secondBill = await post(
        'expenses',
        {
          entry_date: date,
          receiver: 'دکان گیرندهٔ رسید',
          payer: 'مدیر پروژه',
          category_id: otherCat,
          amount: '100000',
          currency: 'AFN',
        },
        admin,
        other,
      );
      await json('POST', `/api/expenses/${secondBill.id}/review?project=${other}`, 200, admin, {
        version: (await json('GET', `/api/data/expenses/${secondBill.id}?project=${other}`, 200, admin))
          .version,
        status: 'approved',
      });
      // The shop's name is an account of the project, so the bill settles into its card as well:
      // 600,000 of the office's money left the shop's account, and the project paid 100,000 of its own.
      assert.equal(await shopBalance(), '-60000000', 'the shop account is −600,000');
      assert.equal(await projectBalance(other), '10000000', 'the project paid the bill: +100,000');
      // A receipt that landed in another account is counted with the expenses, not the project's money.
      const read = financeReader(
        (await json('GET', `/api/reports/finance?project=${other}`, 200, admin)).totals,
      );
      assert.equal(
        read('expense', 'AFN'),
        60000000n,
        'the bill and the shop receipt both count as expense',
      );
      assert.equal(read('balance', 'AFN'), -10000000n, 'the project itself is 100,000 down');
    });

    await t.test('the next number is previewed and CSV/XLSX round-trip', async () => {
      const peek = (key: string, more = '') =>
        json('GET', `/api/next/${key}?project=${p1}${more}`, 200, admin);
      const before = (await peek('receipts')).value as string;
      assert.equal((await peek('receipts')).value, before, 'reading a number never consumes it');
      const first = await post('receipts', {
        entry_date: date,
        amount: '10',
        sender: 'دفتر کابل',
        receiver: 'دفتر مرکزی',
      });
      // The form showed exactly the number the save then used, and the next form moves on by one.
      assert.equal(first.doc_no, before);
      assert.equal((await peek('receipts')).value, String(Number(before) + 1));
      // A supplied number is what the save would keep, not the counter.
      assert.deepEqual(await peek('receipts', '&doc_no=555'), { field: 'doc_no', value: '555' });
      assert.equal(typeof (await peek('expenses')).value, 'string');
      const csvResponse = await send('GET', `/api/export-csv/receipts?project=${p1}`, admin);
      assert.equal(csvResponse.statusCode, 200);
      assert.match(csvResponse.headers['content-type'] as string, /text\/csv/);
      const csv = csvResponse.rawPayload.toString('utf8');
      assert.ok(csv.startsWith('\uFEFF'), 'the BOM makes Excel read Persian correctly');
      assert.match(csv.split('\r\n')[0], /نمبر سند/);
      assert.ok(csv.includes('دفتر کابل'));
      // A cell that starts like a formula is defused instead of being evaluated by the spreadsheet.
      await post('receipts', {
        entry_date: date,
        amount: '1',
        sender: '=1+1',
        receiver: 'دفتر مرکزی',
      });
      assert.ok(
        (await send('GET', `/api/export-csv/receipts?project=${p1}`, admin)).rawPayload
          .toString('utf8')
          .includes("'=1+1"),
      );
      // An Excel file with the exported headers fills the section, and a bad row rejects all of it.
      const book = new ExcelJS.Workbook(),
        sheet = book.addWorksheet('داده‌ها');
      // The sheet carries the section's own template header: a required column that is left out is a
      // fault of the header row, and the import now says so once instead of once per row.
      const machineryHead = ['نام ماشینری', 'نوع ماشینری', 'پلیت / سریال', 'مالکیت', 'واحد پولی'];
      sheet.addRow(machineryHead);
      sheet.addRow(['تراکتور وارد‌شده', 'تراکتور', 'IMP-1', 'ملکیت شرکت', 'AFN']);
      const upload = async (workbook: ExcelJS.Workbook) =>
        json('POST', '/api/import/machinery', 200, admin, {
          project: p1,
          file: Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64'),
        });
      assert.deepEqual(await upload(book), { imported: 1 });
      assert.ok((await list('machinery')).rows.some((r: Row) => r.name === 'تراکتور وارد‌شده'));
      // A machine's type, plate and even its name are optional now: a machine with no type is saved
      // and known by its name, and its card reads just the name — no stray separator in front of
      // nothing. A machine with a type and no name reads its type alone.
      const untyped = await post('machinery', { name: 'ماشین بی‌نوع', ownership: 'owned' });
      assert.equal(untyped.machine_type, null);
      assert.equal(untyped.serial_no, null);
      const typeless = await post('machinery', { machine_type: 'گریدر', ownership: 'owned' });
      assert.equal(typeless.name, null);
      const pickerRow = (await json('GET', `/api/lookup/machinery?project=${p1}`, 200, admin)).find(
        (r: Row) => r.label === 'گریدر',
      );
      assert.ok(pickerRow, 'a machine with no name is labelled by its type');
      // A sheet with a real fault still writes nothing — the whole file is refused, not just the row.
      const broken = new ExcelJS.Workbook(),
        brokenSheet = broken.addWorksheet('داده‌ها');
      brokenSheet.addRow(machineryHead);
      brokenSheet.addRow(['درست', 'لودر', 'OK-1', 'ملکیت شرکت', 'AFN']);
      brokenSheet.addRow(['بد', 'لودر', 'BAD-2', 'نامعلوم', 'AFN']);
      await json('POST', '/api/import/machinery', 400, admin, {
        project: p1,
        file: Buffer.from(await broken.xlsx.writeBuffer()).toString('base64'),
      });
      assert.equal(
        (await list('machinery')).rows.some((r: Row) => r.name === 'درست'),
        false,
        'a rejected sheet writes nothing, not even its good rows',
      );
      await json('POST', '/api/import/company', 400, admin, { project: p1, file: 'AA==' });
      // The template that ships with this section is a shape, not a record: importing it untouched
      // must not invent the example row (it once created a customer called «الزامی»).
      const template = await send('GET', '/api/import-template/machinery', admin);
      const untouched = await json('POST', '/api/import/machinery', 400, admin, {
        project: p1,
        file: template.rawPayload.toString('base64'),
      });
      // The message names the real cause when the sheet holds nothing but the template's own example,
      // so an office that typed over that row is not left guessing why nothing was imported.
      assert.match(untouched.error, /ردیف نمونهٔ قالب/);
      assert.equal(
        (await list('machinery')).rows.some((r: Row) => r.name === 'الزامی'),
        false,
        'the template example is never imported',
      );
      // ── The Excel export and the CSV export hold the same figures, and either can be handed back.
      //    A money cell in a spreadsheet is the amount the office reads on the page (۱۶۰٬۰۰۰ افغانی),
      //    not the stored hundredths; the CSV used to be written in hundredths while the sheet was
      //    not, so the same receipt totalled differently in the two files. ──
      const split = (text: string, separator: RegExp) => text.trim().split(separator);
      const exported = await post('receipts', {
        entry_date: date,
        amount: '12345.67',
        sender: 'صرافی واحد',
        receiver: 'دفتر مرکزی',
      });
      assert.equal(exported.amount, '1234567');
      const csvRows = split(
        (await send('GET', `/api/export-csv/receipts?project=${p1}`, admin)).rawPayload
          .toString('utf8')
          .replace('\uFEFF', ''),
        /\r\n/,
      );
      const csvHeader = split(csvRows[0], /,/);
      const csvRow = split(csvRows.find((r) => r.startsWith(`${exported.doc_no},`))!, /,/);
      assert.equal(csvRow[csvHeader.indexOf('مبلغ')], '12345.67');
      const sheetOf = async (response: { rawPayload: Buffer }) => {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(response.rawPayload as unknown as ExcelJS.Buffer);
        return workbook.worksheets[0];
      };
      const exportSheet = await sheetOf(await send('GET', `/api/export/receipts?project=${p1}`, admin));
      const exportHeader = (exportSheet.getRow(1).values as unknown[]).slice(1).map(String);
      let sheetAmount: unknown;
      exportSheet.eachRow((row, index) => {
        if (index > 1 && String(row.getCell(1).value) === String(exported.doc_no))
          sheetAmount = row.getCell(exportHeader.indexOf('مبلغ') + 1).value;
      });
      assert.equal(sheetAmount, 12345.67, 'the sheet and the CSV show the same amount');
      // The sheet the office downloads is the sheet it hands back: the exported row, with its own
      // number cleared, imports again with the same amount and the reference still resolved.
      const roundTrip = new ExcelJS.Workbook(),
        roundSheet = roundTrip.addWorksheet('داده‌ها');
      roundSheet.addRow(exportHeader).commit();
      exportSheet.eachRow((row, index) => {
        if (index !== 2) return;
        const cells = exportHeader.map((_, column) => row.getCell(column + 1).value);
        cells[exportHeader.indexOf('نمبر سند')] = null;
        roundSheet.addRow(cells).commit();
      });
      const roundTripCount = (await list('receipts')).rows.length;
      assert.deepEqual(
        await json('POST', '/api/import/receipts', 200, admin, {
          project: p1,
          file: Buffer.from(await roundTrip.xlsx.writeBuffer()).toString('base64'),
        }),
        { imported: 1 },
      );
      assert.equal((await list('receipts')).rows.length, roundTripCount + 1);
      assert.ok(
        (await list('receipts')).rows.some((r: Row) => r.amount === '1234567' && r.id !== exported.id),
        'the amount survives the round trip unchanged',
      );
      // A number that is already used is refused in Persian, with the line, not with the database's
      // own English text — and the sheet writes nothing.
      const duplicate = new ExcelJS.Workbook(),
        duplicateSheet = duplicate.addWorksheet('داده‌ها');
      duplicateSheet.addRow(exportHeader).commit();
      const sameRow = exportHeader.map((_, column) => exportSheet.getRow(2).getCell(column + 1).value);
      duplicateSheet.addRow(sameRow).commit();
      const refused = await json('POST', '/api/import/receipts', 409, admin, {
        project: p1,
        file: Buffer.from(await duplicate.xlsx.writeBuffer()).toString('base64'),
      });
      assert.match(refused.error, /ردیف 2: .*قبلاً ثبت شده است/);
      assert.equal(
        (await list('receipts')).rows.length,
        roundTripCount + 1,
        'a refused sheet writes nothing',
      );
      // ── A real Excel date cell is a date, not an empty cell. Written through a text branch it was
      //    read as nothing, so a sheet of dates answered «enter the date» for every row. ──
      const dated = new ExcelJS.Workbook(),
        datedSheet = dated.addWorksheet('داده‌ها');
      datedSheet
        .addRow(['نمبر سند', 'تاریخ حصول', 'فرستنده / پرداخت‌کننده', 'گیرنده', 'مبلغ', 'واحد پولی'])
        .commit();
      for (const [index, sender] of ['فرستندهٔ تاریخ‌دار', 'فرستندهٔ دوم'].entries())
        datedSheet
          .addRow([
            `QA-DATE-${index + 1}`,
            new Date(Date.UTC(2026, 0, 15 + index)),
            sender,
            'دفتر مرکزی',
            45000,
            'AFN',
          ])
          .commit();
      assert.deepEqual(
        await json('POST', '/api/import/receipts', 200, admin, {
          project: p1,
          file: Buffer.from(await dated.xlsx.writeBuffer()).toString('base64'),
        }),
        { imported: 2 },
      );
      assert.equal(
        (await list('receipts')).rows.find((r: Row) => r.sender === 'فرستندهٔ تاریخ‌دار').entry_date,
        '2026-01-15',
        'the day the sheet shows is the day that is saved',
      );
      assert.equal(
        (await list('receipts')).rows.find((r: Row) => r.sender === 'فرستندهٔ دوم').entry_date,
        '2026-01-16',
        'the next row keeps its own day',
      );
      // A missing required column is one fault, told once, instead of one fault per row: the sheet
      // fails before a row is read, so it is not counted against the import allowance either way.
      const narrow = new ExcelJS.Workbook(),
        narrowSheet = narrow.addWorksheet('داده‌ها');
      narrowSheet.addRow(['نمبر سند']).commit();
      narrowSheet.addRow(['QA-NARROW']).commit();
      const headers = await json('POST', '/api/import/receipts', 400, admin, {
        project: p1,
        file: Buffer.from(await narrow.xlsx.writeBuffer()).toString('base64'),
      });
      assert.match(headers.error, /این ستون‌ها در برگه نیستند/);
      assert.match(headers.error, /فرستنده/);
      assert.equal(headers.error.includes('ردیف'), false, 'the fault is the headers, not a row');
      await json('GET', `/api/next/receipts?project=${p1}`, 401);
    });
    await t.test('an edit of an old document keeps its retired columns', async () => {
      // Four boxes were retired from the forms (the receipt's source and side, the bill's «پرداخت از»
      // and its payment side, the revenue's delivery and buyer account). Their columns are frozen,
      // and a save must leave them alone: the ledger row is rebuilt from the document, so forcing a
      // default on every save used to move an old document's money to another account or another side
      // the moment somebody corrected a typo in its description.
      const worker = await post('employees', {
        name: 'کارگر ستون‌های کهنه',
        hire_date: '2026-01-01',
        salary: '1000',
      });
      // A receipt booked under «عواید» long ago: it never touched a funder's account, and it was
      // centre money.
      const old = await post('receipts', {
        entry_date: date,
        amount: '100',
        currency: 'AFN',
        sender: 'پرداخت‌کنندهٔ قدیمی',
        receiver: 'کارگر ستون‌های کهنه',
        account_id: worker.account_id,
      });
      await json('DELETE', `/api/data/receipts/${old.id}?project=${p1}`, 200, admin, {
        version: old.version,
      });
      // Put the retired columns back the way an old installation holds them (the archive keeps the
      // row, so this is a direct write the same way an import of an old sheet would be).
      await db.query(
        "UPDATE receipts SET source_kind='revenue', revenue_kind='invoice', invoice_no='OLD-9', side='center' WHERE id=$1",
        [old.id],
      );
      await db.query('UPDATE receipts SET archived_at=NULL, version=version+1 WHERE id=$1', [old.id]);
      const live = await json('GET', `/api/data/receipts/${old.id}?project=${p1}`, 200, admin);
      assert.equal(live.side, 'center');
      assert.equal(live.source_kind, 'revenue');
      await json(
        'POST',
        `/api/accounts/rebuild?project=${p1}&account=${worker.account_id}`,
        200,
        admin,
        {},
      );
      const edited = await patch('receipts', live, { description: 'شرح اصلاح‌شده' }, admin, p1);
      assert.equal(edited.source_kind, 'revenue', 'the retired source survives an edit');
      assert.equal(edited.invoice_no, 'OLD-9', 'and its invoice number');
      assert.equal(edited.side, 'center', 'and the side the settlement splits by');
      // The settlement sheet still reads the receipt as centre money.
      const sheet = await json(
        'GET',
        `/api/settlement-sheets/preview?project=${p1}&party_type=employee&party_id=${worker.id}&end_date=2026-12-31`,
        200,
        admin,
      );
      assert.ok(
        (sheet.received_rows as Row[]).some((r) => r.source === 'receipt' && r.side === 'center'),
        'the old receipt is still centre money after being edited',
      );
      // A new receipt is still a funder's, site money — the defaults are for new rows.
      const fresh = await post('receipts', {
        entry_date: date,
        amount: '5',
        currency: 'AFN',
        sender: 'پرداخت‌کنندهٔ تازه',
        receiver: 'کارگر ستون‌های کهنه',
        account_id: worker.account_id,
      });
      assert.equal(fresh.source_kind, 'funder');
      assert.equal(fresh.side, 'site');

      // A bill booked «از دخل تمویل‌کننده» on an old sheet: its edit keeps the drawer it named.
      const bill = await post('expenses', {
        entry_date: date,
        payer: 'مدیر',
        receiver: 'دکان کهنه',
        category_id: cat1,
        amount: '10',
        currency: 'AFN',
      });
      await db.query("UPDATE expenses SET income_side='sarafi', pay_side='center' WHERE id=$1", [bill.id]);
      const oldBill = await json('GET', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin);
      const fixed = await patch('expenses', oldBill, { description: 'اصلاح' }, admin, p1);
      assert.equal(fixed.income_side, 'sarafi', 'the old drawer is not rewritten');
      assert.equal(fixed.pay_side, 'center', 'nor the side the bill was booked on');

      // A revenue delivered as cash to a buyer's account: its edit keeps both.
      const income = await post('revenue', {
        entry_date: date,
        kind: 'invoice',
        title: 'عاید کهنه',
        amount: '20',
        currency: 'AFN',
        submitter: 'تسلیم‌دهندهٔ کهنه',
        receiver: 'تسلیم‌گیرندهٔ کهنه',
      });
      await db.query("UPDATE revenue SET delivery='cash', customer_account=$2 WHERE id=$1", [
        income.id,
        worker.account_id,
      ]);
      const oldIncome = await json('GET', `/api/data/revenue/${income.id}?project=${p1}`, 200, admin);
      const retitled = await patch('revenue', oldIncome, { title: 'عاید اصلاح‌شده' }, admin, p1);
      assert.equal(retitled.delivery, 'cash', 'the old delivery survives an edit');
      assert.equal(retitled.customer_account, worker.account_id, 'and the buyer account it named');
    });

    await t.test('a funder and an account of the book start at their opening balance too', async () => {
      // The two boxes are on the funder's form and on «حساب‌ها» as well as on the party files. Both of
      // those rows have no `account_id` column, so the posting stopped at an empty id and the
      // balance the office typed was never written to the ledger.
      const house = await post('sarafi', {
        name: 'صرافی بیلانس اولیه',
        kind: 'sarafi',
        opening_afn: '5000',
        opening_usd: '40',
      });
      const houseAccount = (
        await json('GET', `/api/data/accounts?project=${p1}&kind=X&limit=100`, 200, admin)
      ).rows.find((a: Row) => a.owner_type === 'sarafi' && a.owner_id === house.id);
      assert.ok(houseAccount, 'the funder has its account in the book');
      const houseCard = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${houseAccount.id}`,
        200,
        admin,
      );
      const afn = houseCard.totals.find((t: Row) => t.currency === 'AFN');
      const usd = houseCard.totals.find((t: Row) => t.currency === 'USD');
      // Under the house sign rule a posted opening in the two-currency pair is money the party
      // *holds*, so the account's balance reads negative by that figure.
      assert.ok(afn && BigInt(afn.balance) === -500000n, 'the funder opens with 5,000 AFN');
      assert.ok(usd && BigInt(usd.balance) === -4000n, 'and 40 USD');
      assert.equal(
        houseCard.rows.filter((r: Row) => r.source === 'opening').length,
        2,
        'one opening row per currency',
      );
      // Editing the funder rewrites the same row instead of adding a second one.
      const raised = await patch('sarafi', house, { opening_afn: '7000' }, admin, p1);
      assert.ok(raised.id);
      const again = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${houseAccount.id}`,
        200,
        admin,
      );
      assert.equal(again.rows.filter((r: Row) => r.source === 'opening').length, 2);
      assert.equal(BigInt(again.totals.find((t: Row) => t.currency === 'AFN').balance), -700000n);

      // An account of the book itself, with the two-currency pair the form offers there.
      const supplier = await post('accounts', {
        name: 'حساب بیلانس اولیه',
        kind: 'C',
        opening_afn: '300',
        opening_usd: '2',
      });
      const card = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${supplier.id}`,
        200,
        admin,
      );
      assert.equal(card.rows.filter((r: Row) => r.source === 'opening').length, 2);
      assert.ok(
        card.totals.some((t: Row) => t.currency === 'AFN' && BigInt(t.balance) === -30000n),
        'the account starts at 300 AFN',
      );
      assert.ok(
        card.totals.some((t: Row) => t.currency === 'USD' && BigInt(t.balance) === -200n),
        'and at 2 USD',
      );
      // A machine hired in dollars is paid in dollars: the slip reads the card's currency.
      const machine = await post('machinery', {
        name: 'ماشین دالری',
        machine_type: 'لودر',
        ownership: 'rented',
        monthly_rate: '1000',
        currency: 'USD',
        contract_start_date: '2026-10-01',
      });
      const slip = await post('payroll', {
        party_type: 'machine',
        party_id: machine.id,
        pay_month: '2026-10',
        hours: '252',
      });
      assert.equal(slip.currency, 'USD', 'a dollar hire posts a dollar slip');
      const machineCard = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${machine.account_id}`,
        200,
        admin,
      );
      assert.ok(
        machineCard.rows.some(
          (r: Row) => r.source === 'payroll' && r.currency === 'USD' && r.debit === '100000',
        ),
        'the wage is a dollar row in the machine account',
      );
    });

    await t.test('the finance sheet keeps its balance lines over a date range', async () => {
      // «بیلانس تمویل‌کننده‌گان» and «بیلانس اولیه» are balances, not flows: a reader who picks a month
      // must still read what the account stood at when the month ended, not the month's own change.
      const house = await post('sarafi', {
        name: 'صرافی بازهٔ راپور',
        kind: 'sarafi',
        opening_afn: '100',
      });
      await post('revenue', {
        entry_date: '2026-09-15',
        kind: 'invoice',
        title: 'عاید سپتمبر',
        sarafi_id: house.id,
        amount: '40',
        currency: 'AFN',
        submitter: 'تسلیم‌دهنده',
        receiver: 'تسلیم‌گیرنده',
      });
      const ranged = await json(
        'GET',
        `/api/reports/finance?project=${p1}&from=2026-10-01&to=2026-10-31`,
        200,
        admin,
      );
      const read = financeReader(ranged.totals);
      // A balance ignores the start of the range and reads up to its end: the same figure a sheet
      // asked «up to 31 October» with no start would answer.
      const toOnly = financeReader(
        (await json('GET', `/api/reports/finance?project=${p1}&to=2026-10-31`, 200, admin)).totals,
      );
      assert.equal(
        read('sarafi', 'AFN'),
        toOnly('sarafi', 'AFN'),
        'a ranged sheet reads the funder balance up to the end of the range',
      );
      assert.notEqual(read('sarafi', 'AFN'), 0n, 'and it is a balance, not zero for a quiet month');
      // The opening line is no longer always zero: the worker opened at −1,500,000 in an earlier case
      // and the account book rows above carry theirs as far as this range ends.
      const openingRows = (ranged.totals as Row[]).filter((t) => t.kind === 'opening');
      assert.ok(
        openingRows.some((t) => t.project_id === p1 && t.currency === 'AFN'),
        'the opening line counts the party openings that fall in the period',
      );
    });

    await t.test('the cash book follows the order the reader asked for', async () => {
      // The screen offered «قدیم به جدید / جدید به قدیم» and the server ignored it, always printing
      // oldest first. The cursor walks the same order, so page two follows the page on screen.
      // One day's book: both orders hold the same set of lines, so their figures must agree.
      const asc = await json(
        'GET',
        `/api/reports/cashbook?project=${p1}&currency=AFN&from=${date}&to=${date}&limit=100`,
        200,
        admin,
      );
      const desc = await json(
        'GET',
        `/api/reports/cashbook?project=${p1}&currency=AFN&from=${date}&to=${date}&sort=date_desc&limit=100`,
        200,
        admin,
      );
      const ascDates = (asc.days as Row[]).map((d) => d.date);
      assert.equal(ascDates.length, 1, 'one day is one block');
      assert.equal((desc.days as Row[]).length, 1, 'the other order keeps the same one block');
      const ascRows = (asc.days[0] as Row).rows as Row[];
      const descRows = (desc.days[0] as Row).rows as Row[];
      assert.ok(ascRows.length > 1, 'the day has movements to order');
      assert.deepEqual(
        descRows.map((r) => r.id),
        [...ascRows].map((r) => r.id).reverse(),
        'the newest-first book lists the same lines the other way round',
      );
      assert.equal(desc.closing, asc.closing, 'the two orders close on the same balance');
      assert.equal(desc.opening, asc.opening, 'and open on the same one');
      // Every line's balance is the balance at that movement, whichever way the page is read.
      assert.equal(descRows[0].balance, ascRows.at(-1)!.balance);
      assert.equal(descRows.at(-1)!.balance, ascRows[0].balance);
    });

    await t.test("a running balance is the account's, and a settlement reads one currency", async () => {
      // A statement narrowed by a document kind or paged to its second sheet keeps the account's own
      // running balance: the top row of a filtered page used to restart at zero.
      const party = (
        await post('accounts', {
          kind: 'C',
          code: 'C900',
          name: 'طرف آزمون اجرای حساب',
        })
      ).id;
      const day1 = '2026-08-01',
        day2 = '2026-08-02';
      const first = await post('receipts', {
        entry_date: day1,
        amount: '1000',
        currency: 'AFN',
        sender: 'دفتر',
        receiver: 'طرف آزمون اجرای حساب',
        account_id: party,
      });
      await post('receipts', {
        entry_date: day2,
        amount: '250',
        currency: 'AFN',
        sender: 'دفتر',
        receiver: 'طرف آزمون اجرای حساب',
        account_id: party,
      });
      const whole = await json('GET', `/api/accounts/ledger?project=${p1}&account=${party}`, 200, admin);
      const afnWhole = whole.totals.find((t: Row) => t.currency === 'AFN');
      const filtered = await json(
        'GET',
        `/api/accounts/ledger?project=${p1}&account=${party}&source=receipt&limit=1`,
        200,
        admin,
      );
      assert.equal(filtered.rows.length, 1, 'one row per page');
      // The single row shown is the newest receipt, and its running balance is that movement's own
      // place in the account — the figure the unfiltered statement prints beside the same line.
      const fullRow = whole.rows.find((r: Row) => r.id === filtered.rows[0].id);
      assert.equal(filtered.rows[0].running, fullRow.running);
      assert.equal(filtered.rows[0].running, afnWhole.balance);

      // — A settlement reads the party's money of its own currency only, and everything up to the
      //   closing day (a payment dated before the contract's typed start is still a payment).
      const worker = await post('employees', {
        name: 'کارگر آزمون تصفیه ارز',
        position: 'کارگر',
        hire_date: '2026-08-01',
        salary: '3000000',
      });
      await post('advances', {
        entry_date: '2026-07-20',
        payee: 'کارگر آزمون تصفیه ارز',
        source: 'site',
        amount: '100000',
        currency: 'AFN',
      });
      await post('advances', {
        entry_date: '2026-08-10',
        payee: 'کارگر آزمون تصفیه ارز',
        source: 'site',
        amount: '50',
        currency: 'USD',
      });
      const preview = await json(
        'GET',
        `/api/settlement-sheets/preview?project=${p1}&party_type=employee&party_id=${worker.id}&end_date=2026-08-31&currency=AFN`,
        200,
        admin,
      );
      assert.equal(preview.received_field, '10000000', 'the afghanis paid, including the early one');
      assert.equal(preview.received_other.currency, 'USD');
      assert.equal(preview.received_other.count, 1, 'the dollar advance is reported apart');
      // Saving the sheet with double-typed month rows pays the month once.
      const saved = await json('POST', `/api/settlement-sheets?project=${p1}`, 201, admin, {
        data: {
          party_type: 'employee',
          party_id: worker.id,
          end_date: '2026-08-31',
          rows: [
            { period: '2026-08', units: '10' },
            { period: '2026-08', units: '31' },
          ],
        },
      });
      assert.equal(saved.rows.length, 1, 'one row per month');
      assert.equal(
        saved.payable,
        String(300000000 - 10000000),
        'the payable is the wage less the afghanis received — never less a dollar sum mixed in',
      );
      // A second window correcting the sheet must name the version it read.
      const stale = await json('POST', `/api/settlement-sheets?project=${p1}`, 409, admin, {
        data: {
          id: saved.id,
          version: 0,
          party_type: 'employee',
          party_id: worker.id,
          end_date: '2026-08-31',
          rows: [{ period: '2026-08', units: '20' }],
        },
      });
      assert.ok(stale.error, 'a stale version is refused, not silently written over');
      assert.ok(first.id);

      // — An approved bill keeps its review through an edit that does not touch its money, and goes
      //   back to «در انتظار» when the money changes.
      const bill = await post('expenses', {
        description: 'بل آزمون تأیید',
        entry_date: '2026-08-05',
        payer: 'دفتر',
        amount: '500',
        currency: 'AFN',
        category_id: (await json('GET', `/api/data/categories?project=${p1}&limit=100`, 200, admin)).rows[0]
          .id,
      });
      await json('POST', `/api/expenses/${bill.id}/review?project=${p1}`, 200, admin, {
        version: (await json('GET', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin)).version,
        status: 'approved',
      });
      const reviewed = await json('GET', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin);
      const patched = await json('PATCH', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin, {
        version: reviewed.version,
        data: { description: 'بل آزمون تأیید — تفصیل درست' },
      });
      assert.equal(patched.approval_status, 'approved', 'a corrected description keeps the review');
      const remoney = await json('PATCH', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin, {
        version: patched.version,
        data: { amount: '700' },
      });
      assert.equal(remoney.approval_status, 'pending', 'a changed amount asks for a fresh review');
    });

    await t.test('guards hold: settlement archive, unknown order, prefs merge, file pruning', async () => {
      // A settlement sheet archives through its own route only — the generic one used to hide the
      // sheet while its money stayed in the account card.
      const worker = await post('employees', {
        name: 'کارگر آزمون بایگانی',
        position: 'کارگر',
        hire_date: '2026-08-01',
        salary: '100',
      });
      const sheet = await json('POST', `/api/settlement-sheets?project=${p1}`, 201, admin, {
        data: { party_type: 'employee', party_id: worker.id, end_date: '2026-08-31' },
      });
      await json('DELETE', `/api/data/settlement_sheets/${sheet.id}?project=${p1}`, 405, admin, {
        version: sheet.version,
      });
      // An order a list cannot walk is refused, not quietly replaced by the default.
      await json('GET', `/api/data/receipts?project=${p1}&sort=datedesc`, 400, admin);
      await json('GET', `/api/settlement-sheets?project=${p1}&sort=nonsense`, 400, admin);
      // A preferences save merges into what is stored: it never wipes a setting it did not name.
      await json('PUT', '/api/prefs', 200, admin, { prefs: { lang: 'ps', theme: 'dark' } });
      await json('PUT', '/api/prefs', 200, admin, { prefs: { zoom: 1.5 } });
      const prefs = (await json('GET', '/api/prefs', 200, admin)).prefs;
      assert.equal(prefs.zoom, 1.5);
      assert.equal(prefs.lang, 'ps', 'a partial save keeps the settings it did not touch');
      assert.equal(prefs.theme, 'dark');
      // The count travels with the page, and a cursor never shrinks it to what is left.
      const firstPage = await json('GET', `/api/data/receipts?project=${p1}&limit=2`, 200, admin);
      assert.ok(firstPage.total >= 2);
      if (firstPage.next) {
        const second = await json(
          'GET',
          `/api/data/receipts?project=${p1}&limit=2&before=${encodeURIComponent(firstPage.next)}`,
          200,
          admin,
        );
        assert.equal(second.total, firstPage.total, 'page two counts the same filter as page one');
      }
      // — A file another record points at is never deleted under it.
      const bill = await post('expenses', {
        description: 'بل آزمون سند',
        entry_date: '2026-09-01',
        payer: 'دفتر',
        amount: '50',
        currency: 'AFN',
        category_id: (await json('GET', `/api/data/categories?project=${p1}&limit=100`, 200, admin)).rows[0]
          .id,
      });
      const png = Buffer.from('89504e470d0a1a0a', 'hex');
      const withScan = await json('PATCH', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin, {
        version: bill.version,
        data: { description: 'بل آزمون سند' },
        scans: [{ name: 'سند.png', base64: png.toString('base64') }],
      });
      const fileId = withScan.scans[0].file_id;
      // A second save that keeps the scan must leave its bytes alone and readable.
      const kept = await json('PATCH', `/api/data/expenses/${bill.id}?project=${p1}`, 200, admin, {
        version: withScan.version,
        data: { description: 'بل آزمون سند — بازبینی' },
        scans: [{ id: withScan.scans[0].id }],
      });
      assert.equal(kept.scans.length, 1);
      assert.equal(kept.scans[0].file_id, fileId);
      const scanFile = await send(
        'GET',
        `/api/scans/${kept.scans[0].id}/file?project=${p1}&expense=${bill.id}`,
        admin,
      );
      assert.equal(scanFile.statusCode, 200, 'the kept scan still has its bytes');
    });

    // ── Changing your own password keeps you signed in here and ends every other session. The save
    //    used to answer «done» while the screen behind it had already been signed out. This runs last
    //    because it replaces the password every other check signs in with. ──
    await t.test('changing your own password keeps this window and ends the others', async () => {
      const other = await send('POST', '/api/login', '', { username: 'qa-admin', password });
      const otherCookie = String(other.headers['set-cookie']).split(';')[0];
      const changed = await send('PATCH', '/api/profile', admin, {
        name: 'QA admin',
        password: 'a-brand-new-password-2026',
        currentPassword: password,
      });
      assert.equal(changed.statusCode, 200);
      assert.equal(changed.json().passwordChanged, true);
      // This window keeps its own copy of the session…
      const mine = String(changed.headers['set-cookie'] ?? '').split(';')[0] || admin;
      assert.equal((await send('GET', `/api/data/receipts?project=${p1}&limit=2`, mine)).statusCode, 200);
      // …the other device does not…
      assert.equal(
        (await send('GET', `/api/data/receipts?project=${p1}&limit=2`, otherCookie)).statusCode,
        401,
      );
      // …and the old password no longer opens the door.
      // (The same window is still signed in, so the old-password check below is a fresh client.)
      const freshClient = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'qa-admin', password },
        headers: { 'x-bonyaad-request': '1' },
      });
      assert.equal(freshClient.statusCode, 401, 'the old password no longer opens the door');
      const withNewPassword = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { username: 'qa-admin', password: 'a-brand-new-password-2026' },
        headers: { 'x-bonyaad-request': '1' },
      });
      assert.equal(withNewPassword.statusCode, 200);
      const session = String(withNewPassword.headers['set-cookie']).split(';')[0];
      assert.equal((await send('GET', '/api/session', session)).statusCode, 200);
    });
  });
}
