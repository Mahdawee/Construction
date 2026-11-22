import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// The asterisk that marks a required field broke every form at once, and neither the type check nor
// the API tests could see it: the bug was a selector list in a stylesheet. A caption that is laid out
// as a grid turns the mark into a second row — the label's words on one line, the star under it —
// which made every required field taller than the field beside it and set the whole form askew.
//
// These tests read the stylesheet itself and pin the three things that keep that from coming back:
// the caption is a single line of flow, the mark sits inside it, and the caption band has a height
// reserved whether or not a mark is present.
const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');
const ui = readFileSync(fileURLToPath(new URL('../src/ui.tsx', import.meta.url)), 'utf8');
const records = readFileSync(fileURLToPath(new URL('../src/records.tsx', import.meta.url)), 'utf8');
const datepicker = readFileSync(fileURLToPath(new URL('../src/datepicker.tsx', import.meta.url)), 'utf8');

type Rule = { selectors: string[]; body: string };

function rules(source: string): Rule[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: Rule[] = [];
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]
      .split(',')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    found.push({ selectors, body: m[2] });
  }
  return found;
}

const all = rules(css);
const decl = (body: string, prop: string) => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(body);
  return m ? m[1].trim() : '';
};

test('a field caption is never laid out as a grid or a flex row of its own', () => {
  // The mark has to follow the label's words in the same line box. Any layout on the caption that
  // makes its children separate boxes (`grid`, `flex`) puts the star on its own line again.
  // `:not(.field-caption)` is not a caption layout: strip the negations before asking whether the
  // rule is about a caption at all, or a correct exclusion reads as a violation.
  const aboutCaption = (s: string) => /(^|[^.\w-])\.field-caption/.test(s.replace(/:not\([^)]*\)/g, ''));
  for (const rule of all.filter((r) => r.selectors.some(aboutCaption))) {
    const display = decl(rule.body, 'display');
    assert.ok(
      !/grid|flex/.test(display),
      `.field-caption must stay in flow, but «${rule.selectors.join(', ')}» sets display: ${display}`,
    );
  }
});

test('the required mark is an inline piece of the caption, not a box', () => {
  const mark = all.filter((r) => r.selectors.includes('.field-mark'));
  assert.ok(mark.length, '.field-mark is not styled at all');
  for (const rule of mark) {
    const display = decl(rule.body, 'display');
    if (display) assert.equal(display, 'inline', `.field-mark must be inline, not ${display}`);
    // A mark that changes the line's height is a mark that moves the caption: 1 is the only safe
    // line-height for a glyph sitting inside a 17px band.
    const lh = decl(rule.body, 'line-height');
    if (lh) assert.match(lh, /\b1(\.0+)?\b/, `.field-mark must not grow the line (line-height: ${lh})`);
  }
});

test('the caption band reserves its line whether or not a field is required', () => {
  // Equal caption heights are what put a marked field's input on the same y as an unmarked one's.
  const head = all.find((r) => r.selectors.includes('.field-head') && decl(r.body, 'min-block-size'));
  assert.ok(head, '.field-head no longer reserves a height');
  const reserved = decl(head!.body, 'min-block-size');
  const line = decl(head!.body, 'line-height');
  assert.equal(
    reserved,
    line,
    `the band reserves ${reserved} but lays out a ${line} line, so a wrapped caption shifts the form`,
  );
});

test('every form is built from the one field component', () => {
  // The hand-built caption `<label>` wrapping its control was the other half of the bug: it is what
  // received `display: grid` in the first place. The record form must not go back to it.
  assert.match(ui, /export function FormField\(/, 'FormField is gone from ui.tsx');
  assert.match(records, /<FormField\b/, 'the record form no longer uses FormField');
  assert.doesNotMatch(
    records,
    /<label className="span2"/,
    'a bare <label> in the form grid is back; use <FormField labelFor=…>',
  );
});

test('the date field marks a required date with the shared mark', () => {
  assert.match(datepicker, /className="field-mark"/, 'the date picker marks required with .field-mark');
  assert.doesNotMatch(
    datepicker,
    /className="required"/,
    'the date picker is back on the old .required class',
  );
});

test('no legacy label rule can turn a field caption into a column', () => {
  // The bug that came back through the login card: `<label class="field-caption">` is a label, so the
  // rules written for a hand-built `<label>` that *wraps* its control also caught it — and its
  // `display: flex; gap: 5px` put the required star on a second row, grew the caption band from 17px
  // to 33px and dropped every field below it by 16px. The caption is not that kind of label.
  const LEGACY = ['.stack > label', '.machine-line > label', '.login-form label', '.form-grid > label'];
  for (const rule of all) {
    const laysOut = /grid|flex/.test(decl(rule.body, 'display'));
    if (!laysOut) continue;
    for (const sel of rule.selectors) {
      const norm = sel.replace(/\s+/g, ' ');
      if (!LEGACY.includes(norm)) continue;
      assert.fail(
        `«${norm}» lays a label out as ${decl(rule.body, 'display')} without excluding .field-caption, ` +
          'so a FormField caption using labelFor becomes a column and the star falls to a second row',
      );
    }
  }
});

test('the caption layout of a wrapping label excludes the field caption', () => {
  // The positive half of the previous test: the rule must still exist (wrapping labels need it), and
  // every one of its selectors must carry the exclusion.
  const layout = all.filter(
    (r) =>
      r.selectors.some((s) => [' .stack > label:not(.field-caption)'.trim()].includes(s)) &&
      /flex/.test(decl(r.body, 'display')),
  );
  assert.ok(layout.length, 'the caption layout for wrapping labels disappeared entirely');
  for (const sel of layout[0].selectors)
    assert.match(
      sel,
      /:not\(\.field-caption\)/,
      `«${sel}» would also catch a FormField caption and break the star's line`,
    );
});

test('a table heading is allowed to wrap, so a column is not as wide as its phrase', () => {
  // The horizontal scroll the office reported had one cause: `th { white-space: nowrap }` made every
  // column as wide as its heading, and a Dari heading is a whole phrase («حساب کهاته (محل ثبت پول)»
  // is 162px on one line). Eight of them pushed the table 140px past its card at 1280px and 383px at
  // 768px. The heading wraps now; a desk must never regain that strip of empty table.
  const th = all.find((r) => r.selectors.includes('th') && decl(r.body, 'white-space'));
  assert.ok(th, 'no rule sets white-space on th any more');
  assert.equal(
    decl(th!.body, 'white-space'),
    'normal',
    'a table heading is back to nowrap, so every column is as wide as its longest phrase',
  );
});

test('the attendance grid is laid out to its card, not to its own content', () => {
  // 31 day columns at a fixed 27px made the grid 1024px wide whatever room it had: 274px past its
  // card at 1024px. It takes the card's width now and shares it between the days.
  const grid = all.find((r) => r.selectors.includes('.att-grid') && decl(r.body, 'table-layout'));
  assert.ok(grid, '.att-grid no longer sets table-layout');
  assert.equal(decl(grid!.body, 'table-layout'), 'fixed', 'the attendance grid is back to content width');
  const size = decl(grid!.body, 'inline-size');
  assert.match(size, /100%/, `the attendance grid does not take its card's width (inline-size: ${size})`);
  assert.doesNotMatch(size, /max-content/, 'the attendance grid is back to max-content');
});
