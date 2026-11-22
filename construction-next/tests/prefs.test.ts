import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// The office's interface settings are stored with the office, not with the browser, so a fresh profile
// has to read them back and every change has to be written. Neither happened.
//
// The provider used to return a promise that never settled when `/api/prefs` answered 401 — which is
// exactly what the sign-in screen gets — so `restored` stayed false for the whole session. Two effects
// were gated on it: the settings were never read back after signing in, and every later change was
// skipped by the save effect. The settings looked saved and were gone on the next window, and nothing
// on screen said so.
//
// These tests read the provider itself, because the defect is a control-flow one that a type check and
// an API test both pass straight through.
const source = readFileSync(fileURLToPath(new URL('../src/prefs.tsx', import.meta.url)), 'utf8');
const main = readFileSync(fileURLToPath(new URL('../src/main.tsx', import.meta.url)), 'utf8');

test('a refused settings read still finishes, instead of waiting forever', () => {
  // `new Promise(() => {})` is the shape of the bug: a promise no code can ever settle.
  assert.doesNotMatch(
    source,
    /new Promise\(\(\) => \{\}\)/,
    'a never-settling promise is back in the settings read; a signed-out visit would never restore',
  );
  // Every path out of the read reaches `.finally`, which is what reports that the first attempt ended.
  assert.match(source, /\.finally\(\(\) => live && setRestored\(true\)\)/);
});

test('the store is only written once it has been read', () => {
  // Writing before the read lands posts a new profile's defaults over the office's own settings, which
  // is worse than not writing at all. The save effect must be gated on the read having succeeded.
  const save = source.slice(source.indexOf("method: 'PUT'"));
  const gate = source.slice(
    source.lastIndexOf('if (', source.indexOf("method: 'PUT'")),
    source.indexOf("method: 'PUT'"),
  );
  assert.match(gate, /if \(!synced/, `the save is not gated on a successful read: ${gate.trim()}`);
  // …and not on the weaker flag, which is also true when the read was refused.
  assert.doesNotMatch(gate, /!restored/, 'the save is still gated on `restored`, which a 401 also sets');
  assert.ok(save.length > 0);
});

test('signing in reads the settings again', () => {
  // A fresh profile meets the sign-in screen first, so the first read is refused. Without a second
  // attempt the reader keeps the defaults of an empty browser for the whole session.
  assert.match(source, /const onSession = useCallback/, 'the provider cannot be told a session began');
  assert.match(source, /if \(!sessionSignedIn\) return;\s*\n\s*restore\(\);/);
  assert.match(main, /onSession\(Boolean\(session\?\.user\)\)/, 'the shell never tells the provider');
});

test('an explicit change is always written, even if it matches the store', () => {
  // `update` clears the remembered copy, so the save effect cannot mistake "the reader chose the value
  // that was already there" for "nothing changed".
  const update = source.slice(source.indexOf('const update = useCallback'));
  assert.match(update.slice(0, 200), /stored\.current = null/);
});
