import assert from 'node:assert/strict';
import test from 'node:test';
import { hireTotals, officeMonths, type HireMark } from '../shared/hire';

const days = (n: number, status = 'present'): HireMark[] =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    status,
  }));

test('a daily hire is billed on the days the machine worked', () => {
  // Ten days hired, six of them marked working: six days of hire. Billing the calendar charged four
  // days the machine stood idle — the grid said so and the money did not listen.
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-10', rental: 'daily', rate: '150000' },
    days(6),
  );
  assert.equal(hire.units, 6);
  assert.equal(hire.total, '900000'); // 150,000 × 6, in the rate's own minor units
  assert.equal(hire.workDays, 6);
  assert.equal(hire.idleDays, 0);
  assert.equal(hire.basis, 'attendance');
});

test('an idle day is recorded but is not hired', () => {
  const marks = [...days(4), ...days(3, 'absent')];
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-12', rental: 'daily', rate: '150000' },
    marks,
  );
  assert.equal(hire.workDays, 4);
  assert.equal(hire.idleDays, 3);
  assert.equal(hire.units, 4, 'only the days worked are billed');
  assert.equal(hire.unmarkedDays, 5, 'the days nobody marked are counted, not billed');
  assert.equal(hire.basis, 'attendance');
});

test('a window nobody marked is billed on the calendar, and says so', () => {
  // A clerk saving a contract before the attendance clerk has caught up must not empty a contractor's
  // hire: with no mark at all the hire is the calendar hire it has always been, and `basis` says it.
  const hire = hireTotals({ start: '2026-11-01', end: '2026-11-30', rental: 'daily', rate: '1000' }, []);
  assert.equal(hire.units, 30);
  assert.equal(hire.basis, 'calendar');
  assert.equal(hire.marked, 0);
});

test('a monthly hire follows the calendar, whatever the grid says', () => {
  // A month's rent is for the machine being at the office's disposal. Its working days are recorded
  // beside it as information; they are not a discount nobody agreed to.
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-30', rental: 'monthly', rate: '3750' },
    days(12),
  );
  assert.equal(hire.units, 1);
  assert.equal(hire.total, '3750');
  assert.equal(hire.workDays, 12);
  assert.equal(hire.basis, 'calendar');
  const two = hireTotals(
    { start: '2026-11-01', end: '2026-12-01', rental: 'monthly', rate: '3750' },
    days(0),
  );
  assert.equal(two.units, 2, 'thirty-one days is two months of hire');
});

test('an open end bills nothing, and a missing rate is not a number', () => {
  const open = hireTotals({ start: '2026-11-01', end: null, rental: 'daily', rate: '1000' }, days(3));
  assert.equal(open.units, null);
  assert.equal(open.total, null);
  const unpriced = hireTotals(
    { start: '2026-11-01', end: '2026-11-05', rental: 'daily', rate: null },
    days(5),
  );
  assert.equal(unpriced.units, 5);
  assert.equal(unpriced.total, null, 'a day count without a rate is a count, not a zero');
});

test('a monthly hire is counted in the office months it touches, not in 30-day blocks', () => {
  // A month's rent is a month. The old rule divided the window by 30: a 31-day window was rounded up
  // to two months, and a window of 22 Nov – 22 Dec (31 days, two real months) was also two — right by
  // accident in one case and wrong in the other. In a Jalali office «قوس» is 22 Nov – 21 Dec.
  const oneOfficeMonth = hireTotals(
    {
      start: '2026-11-22',
      end: '2026-12-21',
      rental: 'monthly',
      rate: '3750',
      calendar: 'jalali',
    },
    [],
  );
  assert.equal(oneOfficeMonth.units, 1, '«قوس» is one month, however many days it has');
  assert.equal(oneOfficeMonth.total, '3750');
  // A Gregorian November of 30 days is one month; two calendar months are two, whatever their lengths.
  assert.equal(
    hireTotals(
      { start: '2026-11-01', end: '2026-11-30', rental: 'monthly', rate: '1', calendar: 'gregorian' },
      [],
    ).units,
    1,
  );
  assert.equal(
    hireTotals(
      { start: '2026-11-01', end: '2026-12-01', rental: 'monthly', rate: '1', calendar: 'gregorian' },
      [],
    ).units,
    2,
  );
  // The case the 30-day block rule got wrong: «فروردین» is 31 days, and a hire running the whole of it
  // (21 Mar – 20 Apr) was billed `ceil(31/30)` = two months' rent for one month of hire.
  const farvardin = { start: '2026-03-21', end: '2026-04-20' };
  assert.equal(officeMonths(farvardin.start, farvardin.end, 'jalali'), 1);
  assert.equal(
    hireTotals({ ...farvardin, rental: 'monthly', rate: '3750', calendar: 'jalali' }, []).units,
    1,
  );
  // 1 Nov – 1 Dec is the tail of «عقرب» and the whole of «قوس»: two months, and 1 Dec is still inside
  // «قوس» (which ends on 21 Dec) — so the window ends there.
  assert.equal(officeMonths('2026-11-01', '2026-12-01', 'jalali'), 2);
  assert.equal(officeMonths('2026-11-22', '2026-12-21', 'jalali'), 1);
  assert.equal(officeMonths('2026-09-23', '2026-10-22', 'jalali'), 1);
  assert.equal(officeMonths('2026-11-01', '2026-11-30', 'gregorian'), 1);
});
