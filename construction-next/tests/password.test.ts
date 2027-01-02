import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { passwordMaxLength, passwordMinLength } from '../shared/values';

// Two bugs in one file, because both are about the password field and both were invisible to every
// check the project had: neither is a type error, and neither shows up in the API.

const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8');

/**
 * The declarations of one rule, as written (no cascade resolution — this is a shape check).
 *
 * A regex over the file was not enough: the second half of a joint selector (`.date-icon,\n.date-clear`)
 * also begins a line, so a line-anchored search for `.date-clear {` found the joint rule first and read
 * its declarations. Rules are therefore split at depth zero and looked up by their exact selector.
 */
const rules = (() => {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = new Map<string, string>();
  let start = 0;
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '{') {
      if (depth === 0) {
        const selector = source.slice(start, i).trim().replace(/\s+/g, ' ');
        out.set(selector, source.slice(i + 1, source.indexOf('}', i)));
      }
      depth++;
    } else if (source[i] === '}') {
      depth--;
      if (depth === 0) start = i + 1;
    }
  }
  return out;
})();

function rule(selector: string): string {
  const body = rules.get(selector.replace(/\s+/g, ' ').trim());
  assert.ok(body !== undefined, `style.css no longer has the rule \`${selector}\``);
  return body;
}

test('the eye and the room reserved for it live in the same direction', () => {
  // The bug: the input is `dir="ltr"` so its `padding-inline-end` resolved to the right, while the
  // eye sat in a wrapper that followed the page's rtl and its `inset-inline-end` resolved to the
  // left. The reserved 42px was on one side and the icon on the other, and the dots of the password
  // ran underneath the icon. A single explicit direction on the wrapper puts both in one frame.
  const wrapper = rule('.password-field');
  assert.match(
    wrapper,
    /direction:\s*ltr/,
    'the wrapper must state the direction its children resolve their inline edges in',
  );

  const input = rule('.password-field input');
  assert.match(input, /padding-inline-end:\s*42px/, 'the input reserves room for the eye');

  const eye = rule('.password-eye');
  assert.match(eye, /inset-inline-end:\s*0/, 'the eye sits at the inline end of the same box');
  assert.match(eye, /inline-size:\s*40px/, 'the eye is narrower than the 42px reserved for it');
  // 40px button inside 42px of padding is what guarantees the text never reaches it.
  assert.ok(40 < 42, 'the reserved padding is wider than the button');
});

test('a password field starts where its label is, not at a hard-coded edge', () => {
  // With the wrapper pinned to ltr, the field would otherwise always start on the left even in a
  // right-to-left office. `text-align: start` keeps it on the label's side while `dir="ltr"` still
  // keeps the characters in the order they were typed.
  assert.match(rule('.password-field input'), /text-align:\s*start/);
  // Anything that is not the field itself keeps the page's own direction. `inherit`, not `initial`:
  // `initial` means ltr, which would force a Dari label into English reading order.
  assert.match(
    rule('.password-field > :not(input, .password-eye)'),
    /direction:\s*inherit/,
    'a label inside the wrapper takes the page direction back',
  );
  // The eye is the one exception: it is positioned by `inline-end` in the wrapper's own ltr frame.
  assert.match(rule('.password-eye'), /direction:\s*ltr/);
});

test('the clear button of a picker does not sit on the text', () => {
  // Same class of bug as the eye: a 22px button at 4px from the edge over a field that reserved
  // only 26px. The reserved space must cover the button plus its offset.
  const picker = rule('.picker input');
  const reserved = Number(/padding-inline-end:\s*(\d+)px/.exec(picker)?.[1]);
  const button = rule('.picker-clear');
  const width = Number(/width:\s*(\d+)px/.exec(button)?.[1]);
  const offset = Number(/inset-inline-end:\s*(\d+)px/.exec(button)?.[1]);
  assert.ok(
    reserved >= width + offset,
    `the field reserves ${reserved}px but the clear button needs ${width + offset}px`,
  );
});

test('the password rule is eight characters, stated once', () => {
  assert.equal(passwordMinLength, 8);
  assert.ok(passwordMaxLength > passwordMinLength);

  // The server and the form must read the same number. A form that accepts eight characters and a
  // check that demands twelve is a field that rejects what it just allowed.
  const guard = readFileSync(fileURLToPath(new URL('../server/guard.ts', import.meta.url)), 'utf8');
  assert.match(guard, /passwordMinLength/, 'the server uses the shared minimum');
  assert.doesNotMatch(
    guard,
    /length\s*<\s*\d+/,
    'the server must not compare the length against a literal',
  );

  // Every password field must take its bounds from the shared constants. The username field has a
  // minimum of its own (three Latin letters) and is not a password, so this looks at the password
  // fields only. The regex has to allow the props of one field to mention no other field: a greedy
  // match paired the first opening tag with the last closing one and read the wrong attributes.
  for (const file of ['src/admin.tsx', 'src/activation.tsx'] as const) {
    const form = readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8');
    const fields = form.match(/<PasswordField\b[\s\S]*?\n\s*\/>/g) ?? [];
    assert.ok(fields.length, `${file} should hold at least one PasswordField`);
    for (const field of fields) {
      // A field that asks for the *current* password must accept whatever the office already set —
      // demanding a minimum there would lock out anyone whose password predates the rule. Only the
      // field where a new password is chosen carries the minimum.
      const isNew = /autoComplete="new-password"/.test(field);
      if (isNew)
        assert.match(
          field,
          /minLength=\{passwordMinLength\}/,
          `${file}: a new-password field sets the shared minimum`,
        );
      else
        assert.doesNotMatch(
          field,
          /minLength=/,
          `${file}: the current-password field must not impose a minimum`,
        );
      // The cap is a client-side guard against a pasted blob; the current-password field keeps it too,
      // because 160 characters is a sanity limit rather than a policy about what a password may be.
      assert.match(
        field,
        /maxLength=\{passwordMaxLength\}/,
        `${file}: a password field sets the shared cap`,
      );
    }
  }
});

test('no message still promises twelve characters', () => {
  for (const file of ['src/i18n/messages.ts', 'server/messages.ts'] as const) {
    const text = readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8');
    for (const stale of ['۱۲ حرف', '۱۲ توري', '12 characters', '۱۲ تا ۱۶۰', '12 to 160']) {
      assert.ok(!text.includes(stale), `${file} still tells the reader «${stale}»`);
    }
  }
});

test('the date field reserves room for both of its buttons and its other-calendar note', () => {
  // The same shape once more, this time with three things stacked in the field's tail: the calendar
  // button, the clear button beside it, and the note that names the day in the other calendar. Each
  // is positioned from the inline end, so the padding has to cover the whole stack — a note drawn
  // past the reserved space would run under the buttons.
  const input = rule('.date-field input');
  const reserved = Number(/padding-inline-end:\s*(\d+)px/.exec(input)?.[1]);
  const icon = rule('.date-icon');
  // The shared size lives in the joint rule; each button only states where it sits.
  const width = Number(/inline-size:\s*(\d+)px/.exec(rule('.date-icon,\n.date-clear'))?.[1]);
  const clearEnd = Number(/inset-inline-end:\s*(\d+)px/.exec(rule('.date-clear'))?.[1]);
  // The calendar button sits nearest the edge; the clear button is stacked on top of it.
  assert.match(icon, /inset-inline-end:\s*3px/);
  assert.ok(
    reserved >= clearEnd + width,
    `the field reserves ${reserved}px but the clear button ends at ${clearEnd + width}px`,
  );
  // When a clear button is shown the note moves out of its way, and the note never reaches the
  // buttons' own column.
  const noteMoved = /\.date-field:has\(\.date-clear\) \.date-alt\s*\{[^}]*inset-inline-end:\s*(\d+)px/.exec(
    css,
  );
  assert.ok(noteMoved, 'the note moves when a clear button appears');
  assert.ok(Number(noteMoved[1]) >= clearEnd + width, 'the moved note clears the buttons');
});
