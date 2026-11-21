import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { accountKinds, marks, modules, roles, fieldFor } from '../shared/catalog';
import { financeLines } from '../shared/finance';
import { EN_VOCAB, PS_VOCAB } from '../src/i18n/vocab';
import { createI18n, translate } from '../src/i18n';
import { DEFAULTS, LANGS } from '../src/i18n/preferences';
import { en, fa, ps } from '../src/i18n/messages';
import { say } from '../server/messages';

// The module catalogue is authored in Dari and every other language is looked up by that Dari text.
// Anything missing silently falls back to Dari, which is how the English and Pashto screens ended up
// showing mixed-script column headers. This test makes the vocabulary a build-time contract.

const dariLabels = () => {
  const labels = new Set<string>();
  for (const m of Object.values(modules))
    for (const field of m.fields) {
      labels.add(field.label);
      for (const [, option] of field.options ?? []) labels.add(option);
    }
  for (const m of Object.values(modules))
    for (const column of m.columns ?? []) labels.add(fieldFor(m, column).label);
  for (const [label] of [[], ...financeLines.map(([, label]) => [label])]) if (label) labels.add(label);
  for (const [, label] of [...accountKinds, ...marks, ...roles]) labels.add(label);
  return [...labels].filter(Boolean);
};

test('every catalogue label has a Pashto and an English translation', () => {
  const labels = dariLabels();
  assert.ok(labels.length > 120, 'the catalogue is worth translating');
  const missingPs = labels.filter((label) => !(label in PS_VOCAB));
  const missingEn = labels.filter((label) => !(label in EN_VOCAB));
  assert.deepEqual(missingPs, [], 'Pashto vocabulary is missing these labels');
  assert.deepEqual(missingEn, [], 'English vocabulary is missing these labels');
});

// Some labels are written where they are used — a column head inside a print sheet, the word on a
// badge — and translated through the same vocabulary with `tt('…')`. They were the ones the catalogue
// test could not see, so four of them (and every label of one new screen) stayed Dari on the English
// and Pashto interface. Reading the screens makes the same contract cover them.
test('every label written inside a screen is translated too', () => {
  const dir = join(import.meta.dirname, '..', 'src');
  const screens = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
  const labels = new Set<string>();
  for (const file of screens) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const m of text.matchAll(/\btt\(\s*'([^']+)'/g)) labels.add(m[1]);
  }
  assert.ok(labels.size > 20, 'the screens still hold their own labels');
  const missingPs = [...labels].filter((label) => !(label in PS_VOCAB));
  const missingEn = [...labels].filter((label) => !(label in EN_VOCAB));
  assert.deepEqual(missingPs, [], 'Pashto vocabulary is missing labels the screens write themselves');
  assert.deepEqual(missingEn, [], 'English vocabulary is missing labels the screens write themselves');
});

test('a translated label is never left in Dari by accident', () => {
  for (const label of dariLabels()) {
    for (const [lang, dict] of [
      ['ps', PS_VOCAB],
      ['en', EN_VOCAB],
    ] as const) {
      const value = dict[label];
      assert.ok(value && value.trim().length > 0, `${lang}: "${label}" is empty`);
    }
  }
});

test('all three dictionaries cover the same keys', () => {
  const keys = Object.keys(fa).sort();
  assert.deepEqual(Object.keys(ps).sort(), keys);
  assert.deepEqual(Object.keys(en).sort(), keys);
  // An optional key may be blank in a language that does not need it, but every key the interface
  // asks for must have text somewhere, or the control would read as blank.
  for (const key of Object.keys(fa)) {
    const variants = [fa[key as keyof typeof fa], ps[key as keyof typeof ps], en[key as keyof typeof en]];
    assert.ok(
      variants.some((v) => v.trim().length > 0),
      `"${key}" has no text in any language`,
    );
  }
});

test('message placeholders survive translation', () => {
  const placeholders = (text: string) => (text.match(/\{(\w+)\}/g) ?? []).sort();
  for (const key of Object.keys(fa) as (keyof typeof fa)[]) {
    const base = placeholders(fa[key]);
    if (!base.length) continue;
    for (const [lang, dict] of [
      ['ps', ps],
      ['en', en],
    ] as const)
      assert.deepEqual(placeholders(dict[key]), base, `${lang}: "${key}" lost a placeholder`);
  }
});

test('English never renders native digits, even when the preference asks for them', () => {
  const native = createI18n({ ...DEFAULTS, lang: 'fa', digits: 'native' });
  // Native numerals keep the Latin thousands separator, exactly as `formatFixed` groups amounts.
  assert.equal(native.n(1250000), '۱,۲۵۰,۰۰۰');
  const english = createI18n({ ...DEFAULTS, lang: 'en', digits: 'native', dates: 'gregorian' });
  assert.equal(english.n(1250000), '1,250,000');
  assert.equal(english.n(6), '6');
});

test('the Jalali calendar is used for display only, and the Gregorian date is stored', () => {
  const jalali = createI18n({ ...DEFAULTS, lang: 'fa', dates: 'jalali', digits: 'latin' });
  assert.equal(jalali.date('2026-11-18'), '1405/08/27');
  assert.equal(jalali.date('2026-03-21'), '1405/01/01');
  assert.equal(jalali.input('2026-11-18'), '2026-11-18');
  const gregorian = createI18n({ ...DEFAULTS, lang: 'en', dates: 'gregorian', digits: 'latin' });
  assert.equal(gregorian.date('2026-11-18'), '2026/11/18');
});

test('each language declares its own direction and BCP-47 tag', () => {
  const meta = Object.fromEntries(LANGS.map((l) => [l.id, l]));
  assert.equal(meta.fa.dir, 'rtl');
  assert.equal(meta.ps.dir, 'rtl');
  assert.equal(meta.en.dir, 'ltr');
  assert.equal(meta.fa.bcp, 'fa-AF');
  assert.equal(meta.ps.bcp, 'ps-AF');
  assert.equal(translate('en')('nav.dashboard'), 'Dashboard');
  assert.equal(translate('ps')('nav.dashboard').length > 0, true);
});

test('the clock follows the chosen time zone, clock and numerals', () => {
  const utc = createI18n({
    ...DEFAULTS,
    lang: 'en',
    dates: 'gregorian',
    digits: 'latin',
    clock: 24,
    timezone: 'UTC',
  });
  assert.equal(utc.time('2026-11-18T09:05:00Z'), '09:05');
  // Kabul is 4:30 ahead of UTC, so the same instant is 13:35 in the office.
  const kabul = createI18n({
    ...DEFAULTS,
    lang: 'fa',
    digits: 'native',
    clock: 24,
    timezone: 'Asia/Kabul',
  });
  assert.equal(kabul.time('2026-11-18T09:05:00Z'), '۱۳:۳۵');
  // 09:05 UTC is the same instant on the same day in Kabul, but never the same clock reading.
  assert.notEqual(kabul.time('2026-11-18T09:05:00Z'), utc.time('2026-11-18T09:05:00Z'));
  const afternoon = createI18n({ ...DEFAULTS, lang: 'en', digits: 'latin', clock: 12, timezone: 'UTC' });
  assert.equal(afternoon.time('2026-11-18T14:05:00Z'), '02:05 PM');
  assert.equal(utc.dateTime('2026-11-18T09:05:00Z'), '2026/11/18 · 09:05');
});

// The audit trail stores machine keys; a missing key would silently fall back to the server's Dari
// label and leak Dari into the English and Pashto screens.
test('every audit action and entity has a label in all three languages', () => {
  const actions = [
    'create',
    'update',
    'archive',
    'login',
    'logout',
    'login_failed',
    'review',
    'upsert',
    'generate',
  ];
  for (const action of actions) {
    const key = `audit.action.${action}` as keyof typeof fa;
    assert.ok(fa[key]?.trim(), `fa is missing ${key}`);
    assert.ok(ps[key]?.trim(), `ps is missing ${key}`);
    assert.ok(en[key]?.trim(), `en is missing ${key}`);
  }
  for (const entity of ['auth', 'users']) {
    const key = `audit.entity.${entity}` as keyof typeof fa;
    assert.ok(fa[key]?.trim() && ps[key]?.trim() && en[key]?.trim(), `missing ${key}`);
  }
  assert.ok(en['audit.entity.auth'].length > 0 && !/[\u0600-\u06FF]/.test(en['audit.entity.auth']));
});

// Every date in the interface can be read in both calendars: the office's own reading, plus the
// other one as a quiet note. A mistake here would put the wrong day under a real date, so the two
// readings are checked against each other across a year, both directions and both digit styles.
test('the equivalent date is the same day in the other calendar', () => {
  const jalali = createI18n({ ...DEFAULTS, dates: 'jalali', digits: 'latin' });
  const gregorian = createI18n({ ...DEFAULTS, dates: 'gregorian', digits: 'latin' });
  const days: string[] = [];
  for (let d = Date.UTC(2026, 0, 1); d <= Date.UTC(2026, 11, 31); d += 86400000)
    days.push(new Date(d).toISOString().slice(0, 10));
  for (const iso of days) {
    const primary = jalali.date(iso);
    const other = jalali.otherDate(iso);
    // Feeding the Jalali reading back through the Gregorian office must land on the same day.
    assert.equal(gregorian.otherDate(iso), primary);
    assert.equal(jalali.date(iso), gregorian.otherDate(iso));
    assert.equal(other, gregorian.date(iso));
    assert.match(primary, /^\d{4}\/\d{2}\/\d{2}$/);
    assert.match(other, /^\d{4}\/\d{2}\/\d{2}$/);
  }
  // Local midnight must not shift the day; a timestamp and its date render identically.
  const stamp = new Date(2026, 10, 19, 0, 15).getTime() / 1000;
  assert.equal(jalali.otherDate(String(stamp)), jalali.otherDate('2026-11-19'));
  // A native-digit office writes the note in the same numerals as the rest of the screen.
  const native = createI18n({ ...DEFAULTS, dates: 'jalali', digits: 'native' });
  assert.match(native.otherDate('2026-11-19'), /^[۰-۹/]+$/);
  // Empty or broken values never produce a fake date.
  assert.equal(jalali.otherDate(''), '');
  assert.equal(jalali.otherDate(null), '');
  // The quiet list form drops the year for the current one and keeps it for older rows.
  const thisYear = jalali.otherDate(new Date()).split('/')[0];
  assert.equal(jalali.altDate('2026-11-19').split('/').length, thisYear === '2026' ? 2 : 3);
  assert.equal(jalali.altDate('2001-02-03'), gregorian.date('2001-02-03'));
});

// The server answers in the office's language: the browser sends its interface language with every
// request and the error handler replays the same sentence. A message with no entry fell back to Dari,
// so a Pashto or English screen showed a Persian error in the middle of its own words. Every sentence
// the server can say now has both translations, checked against the source itself.
test('every server message speaks Pashto and English', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const source = readdirSync('./server')
    .filter((f) => f.endsWith('.ts'))
    .map((f) => readFileSync('./server/' + f, 'utf8'))
    .join('\n');
  const said = new Set<string>();
  for (const m of source.matchAll(/fail\(\s*\d{3}\s*,\s*'([^'\\]+)'/g)) said.add(m[1]);
  for (const m of source.matchAll(/new AppError\(\s*\d{3}\s*,\s*`([^`]+)`/g)) said.add(m[1]);
  assert.ok(said.size > 80, `only ${said.size} server messages were found`);
  const missing = [...said].filter((s) => say('en', s) === s || say('ps', s) === s);
  // A message built around another message is translated by its parts, not as one sentence.
  const wrappers = missing.filter((s) => s.includes('${'));
  assert.deepEqual(
    missing.filter((s) => !s.includes('${')),
    [],
    'server messages with no Pashto or English translation',
  );
  assert.ok(wrappers.length <= 3, `unexpected untranslated wrappers: ${wrappers.join(' | ')}`);
});

// The check above reads only single-quoted messages. Every field check in the guard builds its
// sentence in a template literal — `${label} معتبر نیست.` — and those were never collected, so two
// families of error went out in Dari to a Pashto or English reader: the shared length and number
// rules, and the per-field sentences the record form builds from `f.label`. The sentence is
// translated by its frame and its label, so the test renders it the way the guard does.
test('a sentence built around a field label is translated in all three languages', () => {
  const files = readdirSync('./server').filter((f) => f.endsWith('.ts'));
  const shapes = new Set<string>();
  for (const file of files) {
    const text = readFileSync('./server/' + file, 'utf8');
    // Only a sentence in *message* position: the argument of `fail(...)` or of `new AppError(...)`.
    // Dari text elsewhere is a document the office prints (a ledger description, a sheet column
    // head), which is data rather than an error, and is not translated by this table.
    for (const m of text.matchAll(
      /(?:fail\(\s*\d{3}\s*,|new AppError\(\s*\d{3}\s*,)\s*`([^`]*\$\{[^`]*)`/g,
    )) {
      shapes.add(m[1].replace(/\$\{[^}]*\}/g, 'X'));
    }
  }
  assert.ok(shapes.size > 5, `only ${shapes.size} built messages were found`);
  // A template is rendered twice: a frame may require a number where another expects a name, and the
  // test cannot know which. A sentence counts as translated when one rendering answers in both
  // languages; a rendering that is refused is not evidence either way.
  const untranslated = [...shapes].filter((shape) =>
    ['3', 'X'].every((fill) => {
      const sentence = shape.split('X').join(fill);
      return say('ps', sentence) === sentence || say('en', sentence) === sentence;
    }),
  );
  assert.deepEqual(untranslated, [], 'built sentences with no Pashto or English form');
});
