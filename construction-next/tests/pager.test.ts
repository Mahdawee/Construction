import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { en, fa, ps } from '../src/i18n/messages';

// The pager had two separate defects and neither was visible to a type check or to the API tests.
const ui = readFileSync(fileURLToPath(new URL('../src/ui.tsx', import.meta.url)), 'utf8');
const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');

test('the record count is the size of the filter, not the size of the page', () => {
  // «۳۵ رکورد در این صفحه» beside «صفحهٔ ۱ از ۲» describes a page that is not on screen: the number
  // shown there is the total, and the range already says which rows of it the reader is looking at.
  for (const [lang, dict] of [
    ['fa', fa],
    ['ps', ps],
    ['en', en],
  ] as const) {
    const label = (dict as Record<string, string>)['common.records'];
    assert.ok(label, `${lang}: common.records is missing`);
    assert.doesNotMatch(
      label,
      /این صفحه|دې پاڼه|this page/i,
      `${lang}: the total must not be described as «on this page»`,
    );
  }
});

test('the pager draws its size control with the app’s own scale', () => {
  // The rule still targeted a native `select` that the component no longer renders, so the button
  // kept its toolbar height beside 11px text and 34px buttons.
  assert.doesNotMatch(css, /\.page-size select\s*\{/, 'a rule still styles a native select');
  const at = css.indexOf('.page-size .select-button {');
  assert.ok(at >= 0, 'the pager size control has no rule of its own');
  const body = css.slice(at, css.indexOf('}', at));
  assert.match(body, /min-block-size:\s*32px/, 'the size control matches the pager buttons');
  assert.match(body, /font-size:\s*11px/, 'the size control matches the pager text');
});

test('a dropdown is never the reason the page scrolls sideways', () => {
  const at = css.indexOf('.select-list {');
  assert.ok(at >= 0);
  const body = css.slice(at, css.indexOf('}', at));
  // Measured and pinned by the component, so no ancestor's overflow can clip it…
  assert.match(body, /position:\s*fixed/);
  assert.match(body, /inset:\s*auto/);
  // …and never wider than the window. `--vw` is the window divided by the interface zoom: a raw
  // `100vw` is the window before zoom, so at 150% a list capped by it was half as wide again as the
  // window it was meant to fit in (`src/zoom.ts`).
  assert.match(body, /max-inline-size:\s*calc\(var\(--vw\) - 16px\)/);
  // The component must clamp its own geometry too: `start`/`end` alignment alone can put the list
  // past the edge on a narrow screen.
  assert.match(ui, /Math\.min\(Math\.max\(margin, preferred\), viewportWidth - width - margin\)/);
  // And the measured rect is in screen pixels, so it is divided by the zoom before it is used as a
  // fixed position's layout offset.
  assert.match(ui, /layoutPx\(box\.left\)/);
  // And it must flip above the button when the room below is short.
  assert.match(ui, /const flip = wanted > roomBelow && roomAbove > roomBelow/);
});

test('the dialog’s entrance animation does not capture the fixed dropdown', () => {
  // A `transform` in effect makes the dialog the containing block for `position: fixed`, so while the
  // keyframes applied, a list opened inside a dialog was placed against the dialog and clipped by it.
  const at = css.indexOf('.dialog[open] {');
  const blocks = css.slice(at, css.indexOf('}', at + 20));
  assert.match(css, /animation-fill-mode:\s*backwards/);
  // The rule must exist as a plain declaration, not only inside the reduced-motion query.
  assert.ok(/\.dialog\[open\]\s*\{\s*animation-fill-mode:\s*backwards/.test(css));
  assert.ok(blocks.length > 0);
});
