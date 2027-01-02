import assert from 'node:assert/strict';
import test from 'node:test';
import type { HTTPMethods } from 'fastify';
import { buildApp } from '../server/app';
import { openDb, migrate, type Row } from '../server/db';
import { initialize } from '../server/seed';
import { formatRate, parseRate, twoWay, dollarsToAfn, afnToDollars } from '../shared/rates';
import { activeFixture } from './fixtures-license';

/**
 * «نرخ روز» and the signed scan of a settlement sheet — the two things this round added to the
 * server. The arithmetic of a rate is checked on its own first, then the whole path through the
 * API: a supervisor records the rate, the form asks for it, and a manager may correct any day.
 */

const password = 'only-for-synthetic-tests-2026';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/aB2sAAAAASUVORK5CYII=',
  'base64',
);

test('a rate is read both ways: dollars to afghanis and back to the cent', () => {
  // 70.5000 afghanis for one dollar, kept in ten-thousandths.
  const rate = parseRate('70.5000');
  assert.ok(rate !== null);
  assert.equal(rate!.toString(), '705000');
  assert.equal(formatRate(rate), '70.5');
  // 15.50 USD at 70.5000 → 1092.75 AFN.
  assert.equal(dollarsToAfn(1550n, rate!), 109275n);
  // …and back: 1092.75 AFN → 15.50 USD.
  assert.equal(afnToDollars(109275n, rate!), 1550n);
  // A rate outside the sane band or with more than four places is refused.
  assert.equal(parseRate('0'), null);
  assert.equal(parseRate('2000000'), null);
  assert.equal(parseRate('70.12345'), null);
  assert.equal(parseRate('abc'), null);
});

test('the two boxes of a currency form compute each other whichever side was typed', () => {
  const base = {
    amount: '',
    currency: 'AFN' as 'AFN' | 'USD',
    equivalentAmount: '',
    equivalentCurrency: 'USD',
    rate: '70.5000',
  };
  // Typing afghanis writes the dollars.
  const fromAfn = twoWay({ ...base, amount: '1092.75', touched: 'amount' });
  assert.equal(fromAfn.equivalentAmount, '15.5');
  assert.equal(fromAfn.amount, '1092.75');
  // Typing dollars writes the afghanis.
  const fromUsd = twoWay({ ...base, equivalentAmount: '15.5', touched: 'equivalent' });
  assert.equal(fromUsd.amount, '1092.75');
  assert.equal(fromUsd.equivalentAmount, '15.5');
  // A receipt written in dollars: its money box is dollars, the equivalent afghanis.
  const usdReceipt = twoWay({
    amount: '15.5',
    currency: 'USD',
    equivalentAmount: '',
    equivalentCurrency: 'AFN',
    rate: '70.5000',
    touched: 'amount',
  });
  assert.equal(usdReceipt.equivalentAmount, '1092.75');
  // An empty box empties its partner rather than leaving a stale figure behind.
  const cleared = twoWay({ ...base, amount: '', equivalentAmount: '15.5', touched: 'amount' });
  assert.equal(cleared.equivalentAmount, '');
  // A half-filled form invents nothing: no rate, or the same currency on both sides.
  assert.deepEqual(twoWay({ ...base, amount: '100', touched: 'amount', rate: '' }), {
    amount: '100',
    equivalentAmount: '',
  });
  assert.deepEqual(twoWay({ ...base, amount: '100', touched: 'amount', equivalentCurrency: 'AFN' }), {
    amount: '100',
    equivalentAmount: '',
  });
});

test(
  'the daily rate book refuses a wrong hand and lets the right one write',
  { timeout: 90_000 },
  async (t) => {
    const db = await openDb({ path: 'memory://' });
    t.after(() => db.close());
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
    const send = (method: HTTPMethods, url: string, cookie = '', payload?: Row) =>
      app.inject({
        method,
        url,
        payload,
        headers: { ...(cookie ? { cookie } : {}), 'x-bonyaad-request': '1' },
      });
    const json = async (method: HTTPMethods, path: string, status: number, cookie = '', body?: Row) => {
      const r = await send(method, path, cookie, body);
      assert.equal(r.statusCode, status, `${method} ${path} ${r.body.slice(0, 400)}`);
      return r.json();
    };
    const login = async (username: string) => {
      const r = await send('POST', '/api/login', '', { username, password });
      assert.equal(r.statusCode, 200, r.body);
      return `${r.cookies[0].name}=${r.cookies[0].value}`;
    };
    const admin = await login('qa-admin');
    const pid = (
      await json('POST', '/api/data/projects', 201, admin, {
        data: { name: 'پروژهٔ نرخ روز', code: 'RT-01' },
      })
    ).id;
    // The project opens with one funder of its own; the test names a second one to tell them apart.
    const funders = await json('GET', `/api/lookup/sarafi?project=${pid}`, 200, admin);
    const own = funders[0];
    assert.ok(own, 'the project opens with a funder');
    const other = await json('POST', `/api/data/sarafi?project=${pid}`, 201, admin, {
      data: { name: 'صرافی دوم آزمایشی' },
    });
    const buildUser = (role: string, username: string, sarafi_id?: number) => ({
      username,
      name: `QA ${username}`,
      role,
      active: true,
      projects: [pid],
      password,
      sarafi_id,
    });
    await json('POST', '/api/users', 200, admin, buildUser('viewer', 'qa-own', own.id));
    await json('POST', '/api/users', 200, admin, buildUser('viewer', 'qa-plain'));
    const ownViewer = await login('qa-own'),
      plainViewer = await login('qa-plain');
    const today = (await json('GET', `/api/rates?project=${pid}`, 200, admin)).today;
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/);

    // Nothing recorded yet: the book is empty and the page says so.
    const empty = await json('GET', `/api/rates?project=${pid}`, 200, admin);
    assert.equal(empty.current, null);
    assert.deepEqual(empty.rates, []);

    // The supervisor bound to a funder records that funder's rate — the figure the office asked for.
    const saved = await json('POST', `/api/rates?project=${pid}`, 201, ownViewer, {
      data: { rate_date: today, rate: '70.5000', note: 'نرخ امروز' },
    });
    assert.equal(saved.rate, '70.5');
    assert.equal(Number(saved.sarafi_id), own.id);
    // …and it is what the form is offered beside its rate box.
    const current = await json(
      'GET',
      `/api/rates/current?project=${pid}&sarafi_id=${own.id}&on_date=${today}`,
      200,
      ownViewer,
    );
    assert.equal(current.rate.rate, '70.5');
    assert.equal(current.rate.source, 'funder');

    // A supervisor bound to one funder cannot write another funder's rate.
    await json('POST', `/api/rates?project=${pid}`, 403, ownViewer, {
      data: { rate_date: today, rate: '71', sarafi_id: other.id },
    });
    // Naming no funder at all is *their* funder's rate, never the office's general one.
    const ownSecond = await json('POST', `/api/rates?project=${pid}`, 201, ownViewer, {
      data: { rate_date: today, rate: '71', note: 'اصلاح همان روز' },
    });
    assert.equal(Number(ownSecond.sarafi_id), own.id);
    assert.equal(Number(ownSecond.id), Number(saved.id), 'one rate per day is corrected, not doubled');
    // A supervisor bound to nobody writes nothing.
    await json('POST', `/api/rates?project=${pid}`, 403, plainViewer, {
      data: { rate_date: today, rate: '71', sarafi_id: own.id },
    });
    // A manager writes any funder's rate and the project's general rate.
    const general = await json('POST', `/api/rates?project=${pid}`, 201, admin, {
      data: { rate_date: today, rate: '71' },
    });
    assert.equal(general.sarafi_id, null);
    // One rate per day: saving the same day again corrects it, under the row's version.
    const again = await json('POST', `/api/rates?project=${pid}`, 201, admin, {
      data: { rate_date: today, rate: '72', sarafi_id: other.id },
    });
    const corrected = await json('PATCH', `/api/rates/${again.id}?project=${pid}`, 200, admin, {
      data: { rate_date: today, rate: '72.25', sarafi_id: other.id },
      version: again.version,
    });
    assert.equal(corrected.rate, '72.25');
    await json('PATCH', `/api/rates/${again.id}?project=${pid}`, 409, admin, {
      data: { rate_date: today, rate: '73', sarafi_id: other.id },
      version: again.version,
    });

    // A future date is refused, and a supervisor's window is seven days.
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    await json('POST', `/api/rates?project=${pid}`, 400, admin, {
      data: { rate_date: tomorrow, rate: '70' },
    });
    const old = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
    const ancient = await json('POST', `/api/rates?project=${pid}`, 201, admin, {
      data: { rate_date: old, rate: '60', sarafi_id: own.id },
    });
    // The bound supervisor may not rewrite a rate a month old.
    await json('PATCH', `/api/rates/${ancient.id}?project=${pid}`, 403, ownViewer, {
      data: { rate_date: old, rate: '61', sarafi_id: own.id },
      version: ancient.version,
    });

    // The history is the funder's own: the general rate is not a funder's row.
    const history = await json('GET', `/api/rates?project=${pid}&sarafi_id=${own.id}`, 200, admin);
    assert.ok(history.rates.length >= 1);
    assert.ok(history.rates.every((r: Row) => Number(r.sarafi_id) === own.id));
    assert.equal(history.can_write, true);

    // A project the reader cannot open is refused, as everywhere else.
    const p2 = (
      await json('POST', '/api/data/projects', 201, admin, { data: { name: 'پروژهٔ دیگر', code: 'RT-02' } })
    ).id;
    await json('GET', `/api/rates?project=${p2}`, 403, ownViewer);
    void pid;
  },
);

test('a settlement sheet keeps its signed scan and prints it back', { timeout: 90_000 }, async (t) => {
  const db = await openDb({ path: 'memory://' });
  t.after(() => db.close());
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
  const send = (method: HTTPMethods, url: string, cookie = '', payload?: Row) =>
    app.inject({
      method,
      url,
      payload,
      headers: { ...(cookie ? { cookie } : {}), 'x-bonyaad-request': '1' },
    });
  const json = async (method: HTTPMethods, path: string, status: number, cookie = '', body?: Row) => {
    const r = await send(method, path, cookie, body);
    assert.equal(r.statusCode, status, `${method} ${path} ${r.body.slice(0, 400)}`);
    return r.json();
  };
  const login = async (username: string) => {
    const r = await send('POST', '/api/login', '', { username, password });
    assert.equal(r.statusCode, 200, r.body);
    return `${r.cookies[0].name}=${r.cookies[0].value}`;
  };
  const admin = await login('qa-admin');
  const pid = (
    await json('POST', '/api/data/projects', 201, admin, {
      data: { name: 'پروژهٔ اسکن تصفیه', code: 'SC-01' },
    })
  ).id;
  await json('POST', '/api/users', 200, admin, {
    username: 'qa-viewer2',
    name: 'QA viewer2',
    role: 'viewer',
    active: true,
    projects: [pid],
    password,
  });
  const viewer = await login('qa-viewer2');
  const employee = await json('POST', `/api/data/employees?project=${pid}`, 201, admin, {
    data: { name: 'کارگر آزمایشی', position: 'کارگر', monthly_salary: '15000', hire_date: '2026-01-01' },
  });
  const sheet = await json('POST', `/api/settlement-sheets?project=${pid}`, 201, admin, {
    data: {
      party_type: 'employee',
      party_id: employee.id,
      start_date: '2026-01-01',
      monthly_rate: '15000',
      end_date: '2026-02-28',
      currency: 'AFN',
      rows: [
        { period: '2026-01', units: '30' },
        { period: '2026-02', units: '28' },
      ],
    },
  });
  // The sheet was saved without a scan: its detail says so, and the scan list is empty.
  const before = await json('GET', `/api/settlement-sheets/${sheet.id}?project=${pid}`, 200, viewer);
  assert.deepEqual(before.scans, []);

  // The signed sheet comes back as a photograph and is filed against the sheet.
  const sheetBody = (scans: Row[], version: number) => ({
    version,
    data: {
      party_type: 'employee',
      party_id: employee.id,
      start_date: '2026-01-01',
      monthly_rate: '15000',
      end_date: '2026-02-28',
      currency: 'AFN',
      rows: [
        { period: '2026-01', units: '30' },
        { period: '2026-02', units: '28' },
      ],
      scans,
    },
  });
  const withScan = await json(
    'PATCH',
    `/api/settlement-sheets/${sheet.id}?project=${pid}`,
    200,
    admin,
    sheetBody([{ name: 'signed-sheet.png', base64: png.toString('base64') }], sheet.version),
  );
  assert.equal(withScan.scans.length, 1);
  const scan = withScan.scans[0];
  assert.equal(scan.name, 'signed-sheet.png');
  // The bytes are read back in the sheet's own scope — a supervisor reads them too.
  const bytes = await send(
    'GET',
    `/api/settlement-scans/${scan.id}/file?project=${pid}&sheet=${sheet.id}`,
    viewer,
  );
  assert.equal(bytes.statusCode, 200, bytes.body.slice(0, 200));
  assert.equal(bytes.headers['content-type'], 'image/png');
  // A scan of another project is not reachable, and a wrong scan id is a 404.
  await json(
    'GET',
    `/api/settlement-scans/${scan.id}/file?project=${pid}&sheet=${sheet.id + 999}`,
    404,
    admin,
  );

  // The form keeps a scan it still holds and drops one it removed.
  const kept = await json(
    'PATCH',
    `/api/settlement-sheets/${sheet.id}?project=${pid}`,
    200,
    admin,
    sheetBody([{ id: scan.id, name: scan.name }], withScan.version),
  );
  assert.equal(kept.scans.length, 1);
  assert.equal(Number(kept.scans[0].id), Number(scan.id));
  // A bad file type is refused with a sentence, not a crash.
  await json(
    'PATCH',
    `/api/settlement-sheets/${sheet.id}?project=${pid}`,
    400,
    admin,
    sheetBody([{ name: 'notes.txt', base64: Buffer.from('hi').toString('base64') }], kept.version),
  );
  // Archiving the sheet takes its scan with it.
  await json('DELETE', `/api/settlement-sheets/${sheet.id}?project=${pid}`, 200, admin, {
    version: kept.version,
  });
  const gone = await send(
    'GET',
    `/api/settlement-scans/${scan.id}/file?project=${pid}&sheet=${sheet.id}`,
    admin,
  );
  assert.equal(gone.statusCode, 404);
});
