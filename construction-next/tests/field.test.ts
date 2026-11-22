import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { modules } from '../shared/catalog';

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
const operations = readFileSync(fileURLToPath(new URL('../src/operations.tsx', import.meta.url)), 'utf8');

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

test('the required mark is separated by a space, not by a margin', () => {
  // The gap between «تاریخ حصول» and its star used to be `margin-inline-start`, which draws the same
  // distance on screen and leaves the caption as «تاریخ حصول*» in the text: a screen reader reads the
  // star against the last letter of the word, and a copied caption arrives without its space. What is
  // read has to be what is meant, so the space lives in the text and the margin is gone. Every place
  // that draws the mark is checked, not just the one the browser test happened to open.
  for (const [name, source] of [
    ['ui.tsx', ui],
    ['records.tsx', records],
    ['datepicker.tsx', datepicker],
  ]) {
    const marks = source.match(/<b className="field-mark"[\s\S]*?<\/b>/g) ?? [];
    assert.ok(marks.length, `${name} draws no required mark at all`);
    for (const mark of marks) {
      assert.match(mark, /'\s\*'|>\s\*/, `${name}: the mark has no space in front of it`);
    }
  }
  const rule = all.find((r) => r.selectors.includes('.field-mark'));
  const margin = rule ? decl(rule.body, 'margin-inline-start') : '';
  assert.ok(!margin || /^0(px|rem|em)?$/.test(margin), `the mark is spaced with a margin: ${margin}`);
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

test('the attendance toolbar keeps every control on one line', () => {
  // The office's words: «ابزار فیلتر و تاریخ … در یک خط افقی کنار هم منظم دقیق نیستند». The row was the
  // shared `.tool-row` with `space-between`, and the date field inside it was a caption stacked over a
  // box (67px) beside a 39px segment control: the row grew to 92px and its controls stood at three
  // heights. These are the properties that keep it one line.
  const tools = all.find((r) => r.selectors.includes('.att-tools'));
  assert.ok(tools, '.att-tools no longer exists');
  assert.equal(decl(tools!.body, 'align-items'), 'center', 'the toolbar is back to aligned to nothing');
  assert.match(decl(tools!.body, 'gap'), /\d/, 'the toolbar has no gap between its controls');
  // The field's caption is drawn as a word in the row, not stacked above the field.
  const caption = all.find(
    (r) => r.selectors.includes('.att-tools .date-caption') && decl(r.body, 'display'),
  );
  assert.ok(caption, '.att-tools no longer hides the stacked date caption');
  assert.equal(decl(caption!.body, 'display'), 'none', 'the date caption is stacked above the field again');
  assert.match(
    operations,
    /className="tool-row att-tools"/,
    'the attendance toolbar left the .att-tools line',
  );
});

test('a Friday nobody has marked is drawn as a default, never as a recorded holiday', () => {
  // «رخصت جمعه» is a default: it is drawn hollow so it cannot be read as a saved mark, and the class
  // that carries it is separate from the one a saved holiday gets.
  const hollow = all.find(
    (r) => r.selectors.includes('.att-grid .att-cell.att-friday i') && decl(r.body, 'box-shadow'),
  );
  assert.ok(hollow, 'the Friday default is no longer drawn as an outline');
  assert.match(decl(hollow!.body, 'box-shadow'), /inset/, 'the Friday default is a solid mark again');
  assert.equal(
    decl(hollow!.body, 'display'),
    'block',
    'the Friday default is a mark on an empty cell, so it must be shown again after .att-blank hides it',
  );
  assert.match(
    operations,
    /const fridayDefault = !mark && d\.weekday === 5/,
    'the Friday default is no longer keyed on an *unmarked* Friday — it would overwrite a recorded mark',
  );
  // A default that is pushed into the edits map would make one month save write thirty phantom rows.
  const fridayFill = /fill\(everyone, fridays, 'holiday'\)/;
  assert.match(operations, fridayFill, 'the deliberate «رخصت جمعه» button is gone');
  assert.doesNotMatch(
    operations,
    /useEffect\([^)]*fridays/,
    'the Friday default is written into the edits by an effect instead of by the office',
  );
});

test('one explanation box per form, and the retired column is never written blind', () => {
  // «در تمام فورم‌ها … فقط یکی شان را بگذار». Every module offers «شرح / تفصیل» at most once, and the
  // box that replaced «ملاحظات» writes both columns — so a search or a printed sheet that reads
  // `notes` still finds what the office typed, and nothing already written is lost.
  const mirrored = Object.values(modules).filter((m) => m.fields.some((f) => f.mirror));
  assert.ok(mirrored.length >= 4, 'the mirrored sections lost their one box');
  for (const m of Object.values(modules)) {
    const kept = m.fields.filter((f) => !f.retired && f.label === 'شرح / تفصیل');
    assert.ok(kept.length <= 1, `${m.table} asks for the explanation twice again`);
    const shown = m.fields.filter((f) => !f.retired).map((f) => f.label);
    assert.equal(new Set(shown).size, shown.length, `${m.table} shows two fields with one label`);
    // A retired field has a live field that mirrors it: a column written by nobody would freeze.
    for (const f of m.fields.filter((f) => f.retired))
      assert.ok(
        m.fields.some((x) => !x.retired && x.mirror === f.key),
        `${m.table}.${f.key} is retired but no field writes it`,
      );
  }
  // The save must not carry a retired field's old value into the row it is no longer shown on.
  assert.match(
    readFileSync(fileURLToPath(new URL('../server/records.ts', import.meta.url)), 'utf8'),
    /if \(f\.retired\) continue;/,
    'a retired field is written from a save it was not shown on',
  );
});

test('the attendance total column keeps its width, in either direction', () => {
  // The last column is a figure, not a row of buttons, but it inherited the 1% shrink that gives the
  // ledgers their action column: in English it was 10px, and its heading «Present» was clipped to
  // «P». Both directions give it a floor, and the header clips rather than widening the table.
  const floor = all.find(
    (r) =>
      r.selectors.includes(":root[dir='ltr'] .att-grid th:last-child") && decl(r.body, 'min-inline-size'),
  );
  assert.ok(floor, 'the total column has no floor in a left-to-right document again');
  assert.match(decl(floor!.body, 'min-inline-size'), /px/, 'the total column floor is a percentage');
  const head = all.find((r) => r.selectors.includes('.att-grid thead th') && decl(r.body, 'overflow'));
  assert.ok(head, '.att-grid thead th no longer clips its heading');
  assert.equal(decl(head!.body, 'overflow'), 'hidden', 'a long heading can widen the table again');
});
