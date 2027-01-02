import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { initials, Money, OnwardArrow, BackArrow } from '../src/ui';

// Two things the browser showed that no type check could see:
//
//  1. `Money` drew every figure in the same ink, negative ones included. A sarafi account that the
//     office owes and a project that overspent are the figures a bookkeeper is looking for, and the
//     stylesheet has had `.negative` for exactly that purpose from the start — the component that
//     draws most of the app's money simply never used it.
//  2. The avatar showed the first letter of the name. «احمد رحیمی» gave one alef, an alef is a single
//     vertical stroke, and a pale 35px tile holding one stroke read as a stray `|` in the top bar.
//
// These are rendered here with the real components rather than read out of the source, so the
// contract holds whatever the markup around them becomes.

const markup = (node: React.ReactElement) => renderToStaticMarkup(node);

test('a negative amount is marked as negative, a positive one is not', () => {
  // Amounts are stored in minor units, so 4,957,800.00 is the integer 495780000.
  const out = markup(React.createElement(Money, { value: '-495780000', currency: 'AFN' }));
  assert.match(out, /class="number money negative"/, `a negative figure lost its mark: ${out}`);
  assert.match(out, /−4,957,800/, `the sign is not drawn: ${out}`);

  const positive = markup(React.createElement(Money, { value: '201652600', currency: 'AFN' }));
  assert.doesNotMatch(positive, /negative/, 'a positive figure is marked negative');
  assert.match(positive, /2,016,526/);
});

test('zero and an empty figure are not negative', () => {
  for (const value of ['0', 0, null, undefined]) {
    const out = markup(React.createElement(Money, { value }));
    assert.doesNotMatch(out, /negative/, `${String(value)} is marked negative`);
  }
});

test('the currency unit belongs to the figure, not to the mark', () => {
  // The mark colours the amount; a currency inside it would colour the unit too, and the unit is
  // deliberately quiet in every other cell of the table.
  const out = markup(React.createElement(Money, { value: '-120000', currency: 'USD' }));
  assert.match(out, /<span>−1,200<\/span><small>USD<\/small>/, out);
});

test('initials give two letters, not one stroke', () => {
  // Dari and Pashto names joined to one initial can become a single stroke; two are unmistakable.
  assert.equal(initials('احمد رحیمی'), 'ار');
  assert.equal(initials('  مریم   حسینی '), 'مح');
  assert.equal(initials('Ahmad Karimi'), 'AK');
  // One word: the first two letters of it, never a single glyph.
  assert.equal(initials('احمد'), 'اح');
  assert.equal(initials(''), '');
  assert.equal(initials('   '), '');
});

test('the initials are one to two characters in every language the app speaks', () => {
  for (const name of ['احمد رحیمی', 'نصرالله کریمی', 'زهرا نوری', 'Ahmad Karimi', 'Sara']) {
    const out = initials(name);
    assert.ok(out.length >= 1 && out.length <= 2, `«${name}» gave ${out.length} characters`);
  }
});

test('the direction-aware arrows point where the script reads', () => {
  // «Onward» is left in a right-to-left office; the CSS flips the glyph, and the class is what says
  // which glyph it is, so a caller cannot accidentally use the fixed-direction icon.
  assert.match(
    markup(React.createElement(OnwardArrow)),
    /class="lucide lucide-arrow-left[^"]*onward-arrow/,
  );
  assert.match(markup(React.createElement(BackArrow)), /class="lucide lucide-arrow-right[^"]*back-arrow/);
});
