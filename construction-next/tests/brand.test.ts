import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../server/app';
import { openDb, migrate } from '../server/db';
import { initialize } from '../server/seed';
import { BRAND, MAX_APP_NAME, appName, appNameProblem, cleanAppName } from '../shared/brand';
import { createI18n, translate } from '../src/i18n';
import { DEFAULTS } from '../src/i18n/preferences';
import { en, fa, ps } from '../src/i18n/messages';
import { activeFixture } from './fixtures-license';

const password = 'only-for-synthetic-tests-2026';

test('a name typed by the office is stored, shown and removed cleanly', async (t) => {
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
  const send = (method: 'GET' | 'POST' | 'PATCH', url: string, cookie = '', payload?: object) =>
    app.inject({
      method,
      url,
      payload,
      headers: { ...(cookie ? { cookie } : {}), 'x-bonyaad-request': '1' },
    });

  // The name is public and empty until the office chooses one: the sign-in screen and the tab have
  // to be able to read it before anybody has signed in.
  assert.deepEqual((await send('GET', '/api/brand')).json(), { name: null });
  // Refused without a session, like every other office fact — but not with a 404, which is how a
  // route that was never registered fails.
  assert.equal((await send('PATCH', '/api/data/company/1', '', { name: 'x' })).statusCode, 401);

  const login = await send('POST', '/api/login', '', { username: 'qa-admin', password });
  assert.equal(login.statusCode, 200, login.body);
  const cookie = `bonyaad_session=${login.cookies[0].value}`;

  const [company] = await db.query<{ version: number; name: string; app_name: string | null }>(
    'SELECT version,name,app_name FROM company WHERE id=1',
  );
  assert.equal(company.app_name, null, 'a fresh installation has no name of its own');

  // Typed with the sort of mess a pasted name carries: padding, a line break and doubled spaces.
  const saved = await send('PATCH', '/api/data/company/1', cookie, {
    version: company.version,
    data: { name: company.name, app_name: '  آریا\n  ساختمانی  ' },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().app_name, 'آریا ساختمانی');
  assert.deepEqual((await send('GET', '/api/brand')).json(), { name: 'آریا ساختمانی' });

  // The session carries the same name, so the header and the printed head need no second request.
  const session = (await send('GET', '/api/session', cookie)).json();
  assert.equal(session.company.app_name, 'آریا ساختمانی');

  // A name that carries markup is refused with a sentence, not stored and not silently repaired:
  // it would land verbatim in a tab and a printed head. So is one too long for the header.
  for (const [label, value] of [
    ['markup', '<script>x</script>'],
    ['quote', 'آریا "ساختمانی"'],
    ['length', 'ب'.repeat(MAX_APP_NAME + 1)],
  ] as const) {
    const [row] = await db.query<{ version: number; name: string }>(
      'SELECT version,name FROM company WHERE id=1',
    );
    const refused = await send('PATCH', '/api/data/company/1', cookie, {
      version: row.version,
      data: { name: row.name, app_name: value },
    });
    assert.equal(refused.statusCode, 400, `${label} was accepted`);
    assert.match(refused.json().error, /نام برنامه/, `${label} did not name the field`);
    assert.equal(
      (await send('GET', '/api/brand')).json().name,
      'آریا ساختمانی',
      `${label} changed the stored name`,
    );
  }

  // The catalogue itself never holds the name: every sentence asks the same `{app}`.
  const i18n = createI18n(DEFAULTS, 'آریا ساختمانی');
  assert.equal(i18n.t('app.name'), 'آریا ساختمانی');
  assert.ok(i18n.t('login.title').includes('آریا ساختمانی'));
  assert.ok(!i18n.t('login.title').includes('{app}'));
  // With no name of its own the built-in name is used, per language.
  assert.equal(createI18n({ ...DEFAULTS, lang: 'en' }).t('app.name'), BRAND.name.en);
  assert.equal(createI18n({ ...DEFAULTS, lang: 'ps' }).t('app.name'), BRAND.name.ps);

  // An emptied box puts the built-in name back — the same version the form was drawn with, re-read
  // because the save above moved it.
  const [after] = await db.query<{ version: number; name: string }>(
    'SELECT version,name FROM company WHERE id=1',
  );
  const cleared = await send('PATCH', '/api/data/company/1', cookie, {
    version: after.version,
    data: { name: after.name, app_name: '   ' },
  });
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.equal(cleared.json().app_name, null);
  assert.deepEqual((await send('GET', '/api/brand')).json(), { name: null });
});

test('the name is one tidy line, whatever is pasted into it', () => {
  assert.equal(cleanAppName('  شرکت  آریا '), 'شرکت آریا');
  assert.equal(cleanAppName('آریا\u0007\nساختمانی'), 'آریا ساختمانی');
  assert.equal(cleanAppName('   '), null);
  assert.equal(cleanAppName(''), null);
  assert.equal(cleanAppName(null), null);
  assert.equal(cleanAppName(42), null);
  // Cleaning does not shorten a name: an over-long one is *refused*, so `appNameProblem` is what
  // guards the header, and a name the office typed is never silently cut.
  const long = 'ب'.repeat(MAX_APP_NAME + 20);
  assert.equal([...(cleanAppName(long) ?? '')].length, MAX_APP_NAME + 20);
  assert.equal(appNameProblem(long), 'length');
  assert.equal(appNameProblem('ب'.repeat(MAX_APP_NAME)), null);
  assert.equal(appNameProblem('<b>x</b>'), 'markup');
  assert.equal(appNameProblem('آریا «ساختمانی»'), null);
  assert.equal(appNameProblem('  آریا\n  ساختمانی '), null);
  assert.equal(appNameProblem(42), 'type');
  assert.equal(appName('fa', 'آریا'), 'آریا');
  assert.equal(appName('en', null), BRAND.name.en);
});

test('no catalogue sentence is left with a placeholder in it', () => {
  // `{app}` is filled by the interface; anything else is a sentence the reader would see as code.
  for (const [lang, dict] of [
    ['fa', fa],
    ['ps', ps],
    ['en', en],
  ] as const) {
    const t = translate(lang);
    for (const key of Object.keys(dict) as (keyof typeof dict)[]) {
      const text = t(key, { app: 'آریا' });
      assert.ok(!text.includes('{app}'), `${lang}: ${key} still holds the app placeholder`);
    }
  }
});

test('the operator tools still translate when the page is renamed', async () => {
  // The tools translate whole sentences, so a renamed word would make every sentence carrying it
  // miss the table — the English reader was left with «Bonyaad licence desk» under another name. The
  // page's own wordmark is read and mapped back to the built-in word before the lookup.
  const source = readFileSync(join(import.meta.dirname, '..', 'tools', 'ui', 'i18n.js'), 'utf8').replace(
    /export (function|const)/g,
    '$1',
  );
  const fake = (mark: string) => ({
    documentElement: { lang: 'fa' },
    querySelector: (selector: string) => (selector === '.brand b' ? { textContent: mark } : null),
  });
  const load = (mark: string) => {
    const fn = new Function('document', `${source}; return lookup;`);
    return fn(fake(mark)) as (text: string) => [string, string] | undefined;
  };
  for (const mark of ['بنیاد', 'آریا']) {
    const lookup = load(mark);
    const heading = lookup(`دفتر مجوز ${mark}`);
    assert.ok(heading, `the licence desk heading did not translate under «${mark}»`);
    assert.equal(heading[1], 'Bonyaad licence desk');
    assert.ok(lookup(mark), `the wordmark itself did not translate under «${mark}»`);
    const sentence = lookup(`عملیات موفق شد. حالا می‌توانید ${mark} را روی همان مسیر باز کنید.`);
    assert.ok(sentence, `a sentence carrying the name did not translate under «${mark}»`);
    assert.match(sentence[1], /You can now open/);
  }
});
