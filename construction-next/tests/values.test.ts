import assert from 'node:assert/strict';
import test from 'node:test';
import { financeReader } from '../shared/finance';
import {
  dateLabel,
  formatFixed,
  formatWhole,
  inclusiveDays,
  isDate,
  monthRange,
  parseFixed,
  roundDiv,
  periodRange,
  today,
} from '../shared/values';
import { currentMonthKey, monthKeyOfDay, officeMonth, officeMonthOf } from '../shared/months';
import { jalaliMonthOf, storedMonthOf } from '../src/i18n/jalali';

test('fixed-point amounts, Persian/Arabic digits, and symmetric rounding', () => {
  assert.equal(parseFixed('۱۲٬۳۴۵٫۶۷'), 1234567n);
  assert.equal(parseFixed('١٢.٣٤'), 1234n);
  assert.equal(parseFixed('.۰۱۳۵', 4), 135n);
  assert.equal(parseFixed('9999999999999999.99'), 999999999999999999n);
  assert.equal(formatFixed(-999999999999999999n, 2, true), '−9,999,999,999,999,999.99');
  assert.equal(roundDiv(105n, 10n), 11n);
  assert.equal(roundDiv(-105n, 10n), -11n);
  for (const value of ['1,2.30', '0.001', '12345678901234567', '1e8', 'NaN', '-'])
    assert.throws(() => parseFixed(value));
});

test('a figure shown on the screen is a whole number; the stored one keeps its hundredths', () => {
  // «اعداد در همه جای برنامه رند باشد»: 466,778.78 is read as 466,779. The stored value is still the
  // exact 46_677_878 hundredths — rounding happens only on the way to the screen.
  assert.equal(formatWhole(46677878, 2, true), '466,779');
  assert.equal(formatWhole(46677878, 2), '466779');
  assert.equal(formatWhole(46677840, 2, true), '466,778', 'below the half it rounds down');
  assert.equal(formatWhole(-46677878, 2, true), '−466,779', 'a negative rounds away from zero');
  assert.equal(formatWhole('-495780000', 2, true), '−4,957,800');
  assert.equal(formatWhole('0', 2, true), '0');
  // A count that comes back from the database as `2500.00` for its integer reads as a count, not as
  // a decimal string: the trailing zeros are dropped before it is rounded.
  assert.equal(formatWhole('2500.00', 2, true), '25');
  assert.equal(formatWhole(252000000, 4, true), '25,200', 'a rate has four places of its own');
  // The exact formatter is untouched: it is what the edit form offers back and what a hand-kept
  // decimal is exported as.
  assert.equal(formatFixed(46677878, 2, true), '466,778.78');
});

test('date-only validation, Kabul date display, and inclusive rental/leave spans', () => {
  assert.equal(isDate('2024-02-29'), true);
  assert.equal(isDate('2025-02-29'), false);
  assert.equal(isDate('2026-11-31'), false);
  assert.equal(monthRange('2024-02').days, 29);
  assert.equal(monthRange('2026-11').end, '2026-11-30');
  assert.equal(inclusiveDays('2024-02-28', '2024-03-01'), 3);
  assert.throws(() => inclusiveDays('2024-03-01', '2024-02-28'));
  assert.match(dateLabel('2026-11-18'), /عقرب/);
  assert.equal(isDate(today()), true);
});

test('financial equations keep equivalent currency, cash balance, and advances separate', () => {
  const read = financeReader([
    { project_id: 1, kind: 'receipt', currency: 'AFN', total: '1200000' },
    { project_id: 1, kind: 'expense', currency: 'AFN', total: '30050' },
    { project_id: 1, kind: 'advance_site', currency: 'AFN', total: '100000' },
    // The sarafi line is read from the sarafi's own account in the ledger, not from two totals.
    { project_id: 1, kind: 'sarafi_balance', currency: 'USD', total: '10500' },
    { project_id: 2, kind: 'receipt', currency: 'AFN', total: '1500' },
  ]);
  assert.equal(read('balance', 'AFN', 1), 1169950n);
  assert.equal(read('balance', 'AFN'), 1171450n);
  assert.equal(read('balance', 'USD'), 0n);
  assert.equal(read('advance', 'AFN', 1), 100000n);
  assert.equal(read('sarafi', 'USD', 1), 10500n);
});

test('a period means the office’s own month and year, not the Gregorian ones', () => {
  // In a Jalali office the month that contains 18 Nov 2026 began on 23 Oct 2026 and the year on
  // 21 Mar 2026. Slicing the stored ISO date gave «1–18 Nov», a calendar month the office had never
  // heard of, and left a third of the month's bills outside the figure on the tiles.
  const day = '2026-11-18';
  const month = periodRange('month', 'jalali', day);
  const year = periodRange('year', 'jalali', day);
  assert.equal(month.from, '2026-10-23');
  assert.equal(month.to, day);
  assert.equal(year.from, '2026-03-21');
  // A Gregorian office keeps the plain boundaries it always had.
  assert.deepEqual(periodRange('month', 'gregorian', day), { from: '2026-11-01', to: day });
  assert.deepEqual(periodRange('year', 'gregorian', day), { from: '2026-01-01', to: day });
  // The short periods are day arithmetic and do not depend on the calendar.
  assert.deepEqual(periodRange('today', 'jalali', day), { from: day, to: day });
  assert.deepEqual(periodRange('yesterday', 'jalali', day), { from: '2026-11-17', to: '2026-11-17' });
  assert.deepEqual(periodRange('week', 'jalali', day), { from: '2026-11-12', to: day });
  assert.deepEqual(periodRange('all', 'jalali', day), { from: '', to: '' });
});

test('a Jalali month survives the trip through the Gregorian month it is stored as', () => {
  // The month picker stores the Gregorian month that holds the Jalali 1st, and reads it back through
  // the same pair. Before this the day-1 rule was used in one direction only, so picking «میزان»
  // stored September and every field then named «شهریور»: a payroll run for one month was saved
  // under another, with that month's wrong days in it.
  for (const year of [1403, 1404, 1405, 1406])
    for (let month = 1; month <= 12; month++) {
      const stored = storedMonthOf(year, month);
      const back = jalaliMonthOf(stored);
      assert.equal(back.year, year, `${year}/${month} → ${stored}`);
      assert.equal(back.month, month, `${year}/${month} → ${stored}`);
    }
  // The two months of one Gregorian March are still distinct, which is what makes the round trip work.
  assert.notEqual(storedMonthOf(1405, 12), storedMonthOf(1406, 1));
});

test('a Jalali month holds its own days, and a Gregorian month keeps the ones it always had', () => {
  // The bug this closes: «قوس ۱۴۰۵» is filed as `2026-11` (the Gregorian month holding its 1st) but it
  // is 22 Nov – 21 Dec. The grid, the day list, the mark guard and a machine's hire all read it as
  // 1–30 November, so three weeks of one month were marked and paid as another.
  const quws = officeMonth('2026-11', 'jalali');
  assert.equal(quws.start, '2026-11-22');
  assert.equal(quws.end, '2026-12-21');
  assert.equal(quws.days, 30);
  assert.equal(quws.year, 1405);
  assert.equal(quws.monthNo, 9);
  // A 31-day office month is 31 days, not the Gregorian month it is filed under.
  const asad = officeMonth('2026-07', 'jalali');
  assert.equal(asad.days, 31);
  assert.equal(asad.start, '2026-07-23');
  // The stored key never moves: a payroll filed under `2026-11` is still found under `2026-11`.
  assert.equal(quws.month, '2026-11');
  // A Gregorian office answers exactly what `monthRange` always answered.
  const plain = officeMonth('2026-11', 'gregorian');
  assert.deepEqual([plain.start, plain.end, plain.days], ['2026-11-01', '2026-11-30', 30]);
  assert.equal(officeMonth('2024-02', 'gregorian').days, 29);
  // The month a *day* belongs to follows the same calendar, which is what «this month» opens on.
  assert.equal(monthKeyOfDay('2026-11-10', 'jalali'), '2026-10');
  assert.equal(monthKeyOfDay('2026-11-10', 'gregorian'), '2026-11');
  assert.equal(currentMonthKey('jalali', '2026-11-10'), '2026-10');
  // Every office month of four years has a start, an end and a sane length — no month is skipped by
  // the key round trip, which is the one thing that could silently lose a month's attendance.
  for (const year of [1403, 1404, 1405, 1406])
    for (let month = 1; month <= 12; month++) {
      const key = storedMonthOf(year, month);
      const own = officeMonth(key, 'jalali');
      assert.equal(own.year, year, `${year}/${month}`);
      assert.equal(own.monthNo, month, `${year}/${month}`);
      assert.ok(own.days >= 29 && own.days <= 31, `${year}/${month} has ${own.days} days`);
      assert.equal(officeMonthOf(key).month, month);
    }
  assert.throws(() => officeMonth('2026-13', 'jalali'));
  assert.throws(() => officeMonth('نوامبر', 'jalali'));
});
