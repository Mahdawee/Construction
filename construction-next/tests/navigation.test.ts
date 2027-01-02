import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  arrive,
  canGoBack,
  canGoForward,
  EMPTY_STEPS,
  MAX_STEPS,
  PLACEHOLDER_KEY,
  readSteps,
  type NavSteps,
} from '../src/steps';
import { cleanZoom, onLadder, stepZoom, ZOOM_DEFAULT, ZOOM_STEPS, zoomPercent } from '../src/zoom';
import { WIDTH_BREAKS, effectiveWidth, widthTokens } from '../src/width';

// The forward arrow was dead on almost every screen after a Back, because arriving at a page that was
// already in the list cut the list at that point: the page the reader had just stepped back from was
// thrown away on arrival, so there was nothing ahead to go forward to. These tests pin the behaviour
// as a browser's — arriving at a listed page moves the standing and leaves the list whole; only a
// page not in the list forgets what lay ahead.
test('stepping back keeps the page ahead reachable by the forward arrow', () => {
  let step: NavSteps = EMPTY_STEPS;
  for (const [key, url] of [
    ['k1', '/'],
    ['k2', '/m/receipts'],
    ['k3', '/reports'],
  ] as const) {
    step = arrive(step, key, url).next;
  }
  assert.equal(step.at, 2);
  assert.deepEqual(step.keys, ['k1', 'k2', 'k3']);
  assert.equal(canGoBack(step), true);
  assert.equal(canGoForward(step), false, 'nothing lies ahead of the newest page');

  // Back one page: the list is NOT cut.
  step = arrive(step, 'k2', '/m/receipts').next;
  assert.equal(step.at, 1);
  assert.deepEqual(step.keys, ['k1', 'k2', 'k3'], 'the page ahead stays in the list');
  assert.equal(canGoForward(step), true, 'forward is live after stepping back');

  // Forward again lands where the reader was.
  step = arrive(step, 'k3', '/reports').next;
  assert.equal(step.at, 2);
  assert.equal(canGoForward(step), false);
});

test('a new page from a back position forgets what lay ahead, as a browser does', () => {
  let step: NavSteps = EMPTY_STEPS;
  for (const [key, url] of [
    ['k1', '/'],
    ['k2', '/m/receipts'],
    ['k3', '/reports'],
  ] as const)
    step = arrive(step, key, url).next;
  step = arrive(step, 'k2', '/m/receipts').next; // back
  assert.equal(canGoForward(step), true);
  // Open a different page from here: the forward page is gone.
  step = arrive(step, 'k4', '/m/expenses').next;
  assert.deepEqual(step.keys, ['k1', 'k2', 'k4']);
  assert.equal(step.at, 2);
  assert.equal(canGoForward(step), false);
});

test('a placeholder-key entry is found by its address, not mistaken for another page', () => {
  // React Router names an entry `default` when its history state carried no key of its own — the
  // first entry of a fresh window, and anything written by a raw `history.replaceState(state, '', url)`
  // without the key (the licence screen's sign-in link does that).
  let step: NavSteps = EMPTY_STEPS;
  step = arrive(step, PLACEHOLDER_KEY, '/').next;
  step = arrive(step, PLACEHOLDER_KEY, '/m/receipts').next;
  step = arrive(step, 'k3', '/reports').next;
  // Back to the keyless receipts page: it must match the receipts entry (index 1), not the dashboard.
  step = arrive(step, PLACEHOLDER_KEY, '/m/receipts').next;
  assert.equal(step.at, 1, 'the keyless page matched its own address');
  assert.equal(canGoForward(step), true);
  // Same address twice with a real key: the most recent standing is taken.
  let again: NavSteps = EMPTY_STEPS;
  again = arrive(again, 'a', '/reports').next;
  again = arrive(again, 'b', '/m/expenses').next;
  again = arrive(again, 'a', '/reports').next; // back
  assert.equal(again.at, 0);
  again = arrive(again, 'c', '/reports').next; // the same page again, a new entry
  assert.deepEqual(again.keys, ['a', 'c']);
  assert.equal(again.at, 1);
});

test('the list is capped and the standing stays consistent', () => {
  let step: NavSteps = EMPTY_STEPS;
  for (let i = 0; i < MAX_STEPS + 10; i++) step = arrive(step, `k${i}`, `/p${i}`).next;
  assert.equal(step.keys.length, MAX_STEPS);
  assert.equal(step.urls.length, MAX_STEPS, 'urls stayed aligned with keys through the pruning');
  assert.equal(step.at, MAX_STEPS - 1);
  assert.equal(canGoForward(step), false);
  // Step back a few and go forward again: still aligned. The ten pages pruned from the front are
  // k0…k9, so k85 stands five back from the end of the window (index 75 of 80).
  step = arrive(step, `k${MAX_STEPS + 5}`, `/p${MAX_STEPS + 5}`).next;
  assert.equal(step.at, MAX_STEPS - 5);
  assert.equal(canGoForward(step), true);
  step = arrive(step, `k${MAX_STEPS + 9}`, `/p${MAX_STEPS + 9}`).next;
  assert.equal(step.at, MAX_STEPS - 1);
  assert.equal(canGoForward(step), false);
});

test('a stored list from an older copy is read without throwing', () => {
  // The previous version stored `{ keys, at }` with no `urls`.
  const old = readSteps({ keys: ['a', 'b'], at: 1 });
  assert.deepEqual(old.keys, ['a', 'b']);
  assert.deepEqual(old.urls, ['', '']);
  assert.equal(old.at, 1);
  // Anything malformed is an empty list rather than a crash on start.
  for (const bad of [null, 42, 'x', {}, { keys: 'no', at: 1 }, { keys: [], at: 9 }])
    assert.doesNotThrow(() => readSteps(bad));
  assert.deepEqual(readSteps({ keys: ['a'], at: 5 }).at, 0, 'an out-of-range standing is clamped');
  assert.deepEqual(readSteps({ keys: ['a'], at: -9 }).at, -1);
});

// The interface zoom: a ladder of rungs, a step in either direction, and the two buttons cannot step
// past the ends. The percentage is what the reader sees between them, and the reset is ۱۰۰٪.
test('the zoom ladder steps one rung at a time and stops at both ends', () => {
  assert.equal(ZOOM_DEFAULT, 1);
  assert.ok(onLadder(1));
  // From 100% up and down the first rung.
  assert.equal(stepZoom(1, 1), 1.1);
  assert.equal(stepZoom(1, -1), 0.9);
  // Walking to the top stops at the last rung; walking to the bottom stops at the first.
  let z = 1;
  for (let i = 0; i < 20; i++) z = stepZoom(z, 1);
  assert.equal(z, ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  z = 1;
  for (let i = 0; i < 20; i++) z = stepZoom(z, -1);
  assert.equal(z, ZOOM_STEPS[0]);
  // Every rung is reached by stepping up from the one below it, and stepping down from the one above.
  for (let i = 1; i < ZOOM_STEPS.length; i++) assert.equal(stepZoom(ZOOM_STEPS[i - 1]!, 1), ZOOM_STEPS[i]);
  for (let i = ZOOM_STEPS.length - 2; i >= 0; i--)
    assert.equal(stepZoom(ZOOM_STEPS[i + 1]!, -1), ZOOM_STEPS[i]);
  // A value between two rungs (a hand-edited setting) takes the nearest rung in that direction.
  assert.equal(stepZoom(1.2, 1), 1.25);
  assert.equal(stepZoom(1.2, -1), 1.1);
});

test('a stored zoom is clamped and rounded, and a bad one reads as 100%', () => {
  assert.equal(cleanZoom(1.25), 1.25);
  assert.equal(cleanZoom(9), 2.5, 'clamped to the top of the ladder');
  assert.equal(cleanZoom(0.01), 0.5, 'clamped to the bottom');
  for (const bad of [undefined, null, 'abc', NaN, Infinity, 0, -1])
    assert.equal(cleanZoom(bad), 1, `cleanZoom(${String(bad)}) should be 100%`);
  assert.equal(cleanZoom(1.3333333), 1.33, 'rounded to two decimals, as the store expects');
  assert.equal(zoomPercent(1.25), 125);
  assert.equal(zoomPercent(0.67), 67);
});

// The width breakpoints: `@media` ignores CSS zoom, so the stylesheet keys off `data-width` computed
// from the effective width (window ÷ zoom). These tests hold the two sides together: the token list
// matches the thresholds, the effective width changes which tokens are set, and every token the
// stylesheet reads is one this module can produce.
test('the effective width decides the breakpoints, and zoom narrows it', () => {
  assert.equal(effectiveWidth(1280, 1), 1280);
  assert.equal(effectiveWidth(1280, 2), 640);
  assert.equal(effectiveWidth(1280, 0), 1280, 'a missing zoom is no zoom');
  const wide = widthTokens(effectiveWidth(1280, 1)).split(' ');
  assert.ok(wide.includes('min941') && wide.includes('min1180'));
  assert.ok(!wide.includes('max940'));
  // Zoomed far enough, a 1280px window is laid out in 640px: the drawer rail arrives, as it would in
  // a browser at 200%.
  const zoomed = widthTokens(effectiveWidth(1280, 2)).split(' ');
  assert.ok(zoomed.includes('max940') && zoomed.includes('max660'));
  assert.ok(!zoomed.includes('min941'));
  // Exactly on a threshold the inclusive side wins, matching the former media queries.
  assert.ok(widthTokens(940).split(' ').includes('max940'));
  assert.ok(!widthTokens(941).split(' ').includes('max940'));
  assert.ok(widthTokens(941).split(' ').includes('min941'));
  assert.ok(!widthTokens(940).split(' ').includes('min941'));
  // Every breakpoint is matched by at least one width.
  for (const b of WIDTH_BREAKS) assert.ok(widthTokens(b.at).split(' ').includes(b.id));
});

test('every data-width token in the stylesheet is one the module produces, and no width media query is left', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');
  const known = new Set<string>(WIDTH_BREAKS.map((b) => b.id));
  const used = new Set<string>();
  for (const m of css.matchAll(/data-width~='([a-z0-9]+)'/g)) used.add(m[1]!);
  assert.ok(used.size > 8, 'the stylesheet reads the width breakpoints');
  for (const token of used)
    assert.ok(known.has(token), `the stylesheet asks for ${token}, which ${'src/width.ts'} never sets`);
  // A width media query does not follow CSS zoom; leaving one would mean a layout that only arrives
  // at the unscaled window size and never when zoomed into it. Every former one is a `data-width`
  // rule now. (Height/orientation/print/motion media queries are unaffected and stay.)
  assert.doesNotMatch(
    css,
    /@media[^{]*\((min|max)-width:/,
    'a width media query is back: it cannot see the interface zoom',
  );
});

test('the zoom is wired into the document, the wheel, and the toolbar', () => {
  const prefs = readFileSync(fileURLToPath(new URL('../src/prefs.tsx', import.meta.url)), 'utf8');
  const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');
  const shell = readFileSync(fileURLToPath(new URL('../src/shell.tsx', import.meta.url)), 'utf8');
  // The zoom reaches the document through one CSS variable on the root, and the stylesheet reads it.
  assert.match(prefs, /setProperty\('--zoom'/);
  assert.match(css, /html\s*\{\s*zoom:\s*var\(--zoom/);
  // Printing ignores the screen's zoom.
  assert.match(css, /@media print\s*\{\s*html\s*\{\s*zoom:\s*1;/);
  // The viewport units are divided by the zoom, so a `100dvh` rail is not twice the window at 200%.
  assert.match(css, /--vh:\s*calc\(100dvh \/ var\(--zoom/);
  assert.doesNotMatch(css, /:root[\s\S]*?100dvh;[\s\S]*?\}/, 'the raw 100dvh is back in :root');
  // Ctrl+wheel is listened for on the window, non-passive so it can cancel the browser's own zoom.
  assert.match(shell, /addEventListener\('wheel',\s*wheel,\s*\{\s*passive:\s*false\s*\}\)/);
  // One rung per wheel notch.
  assert.match(shell, /WHEEL_PER_STEP/);
  // The cluster exists in the toolbar: minus, the percentage (the reset), plus.
  assert.match(shell, /top\.zoomOut/);
  assert.match(shell, /top\.zoomIn/);
  assert.match(shell, /top\.zoomReset/);
  assert.match(shell, /zoomPercent\(zoom\)/);
  assert.match(shell, /update\(\{\s*zoom:\s*ZOOM_DEFAULT\s*\}\)/);
});

test('the rail is one flat list with one settings caption, and the workspace block is gone', () => {
  const shell = readFileSync(fileURLToPath(new URL('../src/shell.tsx', import.meta.url)), 'utf8');
  const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');
  // The company block under the logo is removed from the markup and the stylesheet.
  assert.doesNotMatch(shell, /className="workspace"/);
  assert.doesNotMatch(css, /^\.workspace\s*\{/m, '.workspace rule is back in the stylesheet');
  assert.doesNotMatch(css, /\.org-icon/);
  // One caption, and it is the settings branch.
  const captions = shell.match(/className=\{'nav-caption'/g) ?? [];
  assert.equal(captions.length, 1, 'the rail draws exactly one caption');
  assert.match(shell, /nav\.appSettings/);
  // The retired «یادآوری بخش‌ها در منو» setting is gone from the shell, the CSS and the settings page.
  assert.doesNotMatch(shell, /navHints/);
  assert.doesNotMatch(shell, /nav\.count/);
  assert.doesNotMatch(css, /side-nav\.terse|\.terse\s/);
  const settings = readFileSync(fileURLToPath(new URL('../src/settings.tsx', import.meta.url)), 'utf8');
  assert.doesNotMatch(settings, /navHints/);
  // Every admin page sits under that one caption, not among the main lines: the shell derives the
  // branch from the page map's `admin` group, filtered by what the role may open.
  assert.match(shell, /p\.group === 'admin'/);
  assert.match(shell, /canOpen\(p\.url, user\.role\)/);
});
