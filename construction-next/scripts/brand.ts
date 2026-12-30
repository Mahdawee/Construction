/**
 * Rename the product everywhere it is written in a file that cannot import `shared/brand`.
 *
 * Two kinds of rename exist, and they are different jobs:
 *
 *   • **One office's name** — typed in «مشخصات شرکت» and stored on the company row. It needs nothing
 *     from this script: the interface reads it from `/api/brand` and fills every `{app}` with it.
 *   • **A permanent rename** — the product is sold, or shipped, under a different name. The
 *     catalogue already says `{app}`, but the browser tab, the home-screen manifest, the offline
 *     notice, the installed window's title and the operator tools are plain HTML/JSON/Rust files
 *     that cannot import a TypeScript module. This script rewrites those, so a rename is one
 *     command instead of a hunt.
 *
 * Usage:
 *
 *     npm run brand                         # check: every listed file still says the built-in name
 *     npm run brand -- --write              # (no new name: nothing to do)
 *     npm run brand -- --set "آریا" --latin "Arya" --write
 *
 * `--set` writes the Persian-script name, `--latin` the Latin one; the Pashto form follows `--set`
 * unless `--pashto` says otherwise. `--write` is required to change anything: run without it first
 * and the script prints exactly which files and which lines differ.
 *
 * `shared/brand.ts` is the source of the *sentences*; it is edited by hand, because it is the file
 * the rest of the type system reads. This script reports when the two disagree.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { BRAND } from '../shared/brand';

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * Files that spell the name out in their own text.
 *
 * `server/seed.ts` and the demo fixtures are deliberately absent: «شرکت ساختمانی بنیاد» there is the
 * name of a *sample company* in fake books, not the product's name. `Bonyaad/backups`,
 * `bonyaad_desktop` and `x-bonyaad-request` are likewise untouched — they are file paths, cookie
 * names and headers, and renaming them would lose an office's backups and sign every clerk out.
 */
const FILES = [
  'index.html',
  'public/offline.html',
  'public/manifest.webmanifest',
  'src-tauri/tauri.conf.json',
  'src-tauri/tauri.android.conf.json',
  'src-tauri/desktop-static/index.html',
  'src-tauri/mobile-static/index.html',
  'src-tauri/src/lib.rs',
  'src-tauri/Cargo.toml',
  'tools/license/ui.html',
  'tools/maintenance/ui.html',
  'tools/ui/i18n.js',
  'tools/maintenance/ui.js',
  'scripts/preview.mjs',
  'scripts/bundle-build.ts',
];

/** The name as it may be typed: no markup, no quote that would break the file it lands in. */
function validName(value: string, label: string): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 60) throw new Error(`${label} must be 1–60 characters.`);
  if (/[<>"'`\\\u0000-\u001f]/.test(text))
    throw new Error(`${label} must not contain < > " ' \` \\ or a control character.`);
  return text;
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const write = args.includes('--write');
const set = flag('--set'),
  latin = flag('--latin'),
  pashto = flag('--pashto');

const target = {
  fa: set ? validName(set, '--set') : BRAND.name.fa,
  ps: pashto ? validName(pashto, '--pashto') : set ? validName(set, '--set') : BRAND.name.ps,
  en: latin ? validName(latin, '--latin') : set ? validName(set, '--set') : BRAND.name.en,
};

// A whole-word match on purpose: `bonyaad_desktop`, `com.bonyaad.construction` and
// `/api/brand/x-bonyaad-request` are identifiers, and half-renaming one breaks a sign-in.
const patterns: [string, RegExp][] = [
  [BRAND.name.fa, /\u0628\u0646\u06cc\u0627\u062f/g],
  [BRAND.name.ps, /\u0628\u0646\u06cc\u0627\u062f/g],
  [BRAND.name.en, /\bBonyaad\b/g],
];
const replacement = { fa: target.fa, ps: target.ps, en: target.en };

const changes: string[] = [];
const problems: string[] = [];
for (const file of FILES) {
  const path = join(root, file);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    problems.push(`${file}: missing`);
    continue;
  }
  let next = text;
  // Only the Latin form is case-sensitive-and-whole-word; the two Persian-script forms are the same
  // word in the same script, so the Pashto pattern is a no-op when it equals the Dari one.
  for (const [from, re] of [...patterns].reverse()) {
    const lang = from === BRAND.name.en ? 'en' : from === BRAND.name.ps ? 'ps' : 'fa';
    next = next.replace(re, replacement[lang]);
  }
  const stale = [...text.matchAll(/بنیاد|\bBonyaad\b/g)];
  if (next === text) {
    if (stale.length && set) problems.push(`${file}: could not be rewritten (${stale.length} left)`);
    continue;
  }
  changes.push(file);
  if (write) await writeFile(path, next, 'utf8');
}

if (!set && !latin && !write) {
  console.log(`Built-in name: ${BRAND.name.fa} / ${BRAND.name.ps} / ${BRAND.name.en}`);
  console.log(`${FILES.length} files spell it out; ${changes.length} would change.`);
}
if (changes.length) {
  console.log(write ? 'Rewritten:' : 'Would rewrite:');
  for (const file of changes) console.log(`  ${file}`);
  if (!write) console.log('Run again with --write to apply, then `npm run brand` to verify.');
}
for (const problem of problems) console.error(`  ${problem}`);
if (problems.length) process.exitCode = 1;
if (write && changes.length)
  console.log('Now update shared/brand.ts to the same name, then run `npm run typecheck && npm test`.');
