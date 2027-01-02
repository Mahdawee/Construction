import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createI18n, I18nContext } from '../src/i18n';
import { DEFAULTS } from '../src/i18n/preferences';
import { Skeleton, TableSkeleton } from '../src/ui';

// The waiting state is part of the interface, and it has two contracts that are easy to break
// silently:
//
//  1. It must be announced. The first version of this component put its "loading" sentence in a
//     visually-hidden row *inside* an `aria-hidden` body, so the one thing that explained the empty
//     screen was itself hidden from a screen reader: the wait was silent.
//  2. It must not move the page. The placeholder rows have to be the height of the real rows, and
//     the table head has to be drawn while the body waits — otherwise the list jumps twice, once
//     when the table appears and once when the rows do.
//
// A rendering test is the only way to see either: neither is a type error and neither is visible in
// a stylesheet.

const html = (node: React.ReactElement) => {
  const ctx = createI18n({ ...DEFAULTS, lang: 'fa' } as never);
  // No JSX here: this file has to be a `.ts` so `npm test`'s `tests/*.test.ts` glob picks it up.
  return renderToStaticMarkup(React.createElement(I18nContext.Provider, { value: ctx }, node));
};

const head = React.createElement(
  'thead',
  null,
  React.createElement(
    'tr',
    null,
    ...['a', 'b', 'c', 'd'].map((k) => React.createElement('th', { key: k }, k)),
  ),
);

test('a single placeholder bar is decorative and sized by its caller', () => {
  const out = html(React.createElement(Skeleton, { width: '72%', height: 22 }));
  assert.match(out, /class="skeleton"/);
  assert.match(out, /aria-hidden="true"/, 'a bare bar must not be read out');
  assert.match(out, /inline-size:72%/);
  assert.match(out, /block-size:22px/);
});

test('the table head is drawn while the body waits', () => {
  const out = html(React.createElement(TableSkeleton, { head, rows: 3, cells: 4 }));
  assert.equal((out.match(/<th>/g) ?? []).length, 4, 'every known column keeps its heading');
  assert.match(out, /aria-busy="true"/, 'the table says it is still filling');
});

test('placeholder rows match the real table: one td per column per row', () => {
  const out = html(React.createElement(TableSkeleton, { head, rows: 3, cells: 4 }));
  assert.equal((out.match(/<td/g) ?? []).length, 12, '3 rows × 4 columns');
  assert.equal((out.match(/<tr>/g) ?? []).length, 4, 'the head plus 3 placeholder rows');
});

test('the wait is announced, and the announcement is not inside the hidden body', () => {
  const out = html(React.createElement(TableSkeleton, { head, rows: 2, cells: 3 }));
  const statusAt = out.indexOf('role="status"');
  const hiddenAt = out.indexOf('aria-hidden="true"');
  assert.ok(statusAt >= 0, 'the screen must say it is loading');
  assert.ok(
    statusAt < hiddenAt,
    'the status line is inside an aria-hidden region, so no screen reader would ever hear it',
  );
});

test('only the decoration is hidden from assistive technology', () => {
  const out = html(React.createElement(TableSkeleton, { head, rows: 2, cells: 3 }));
  // The aria-hidden attribute must sit on the placeholder body alone, never on the wrapper that
  // carries the status line.
  const wrapperStart = out.indexOf('class="table-scroll"');
  const statusAt = out.indexOf('role="status"');
  const bodyAt = out.indexOf('skeleton-rows');
  assert.ok(wrapperStart >= 0);
  assert.ok(statusAt > wrapperStart && statusAt < bodyAt, 'status sits between the wrapper and the body');
  assert.match(out.slice(bodyAt - 80, bodyAt + 40), /aria-hidden="true"/);
});

test('the last placeholder cell is the height of the row action button', () => {
  // A real row is as tall as its tallest cell: the 32px `.small-actions .icon-btn`. The placeholder
  // puts a 32px block in that column so the rows do not shrink when the data replaces them.
  const out = html(React.createElement(TableSkeleton, { head, rows: 1, cells: 3 }));
  assert.match(out, /block-size:32px/, 'the action column reserves the button height');
  assert.match(out, /block-size:11px/, 'text cells reserve a line of text');
});
