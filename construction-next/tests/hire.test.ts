import assert from 'node:assert/strict';
import test from 'node:test';
import { hireTotals, officeMonths, type HireMark } from '../shared/hire';

const marks = (n: number, status = 'present'): HireMark[] =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    status,
  }));

test('a daily hire is billed on the days of its own window', () => {
  // The attendance grid the hire used to be counted from is gone with the personnel section, so the
  // contract's own dates are the count: ten days agreed, ten days of hire, whatever the machine's
  // logbook happens to hold.
  const hire = hireTotals({ start: '2026-11-01', end: '2026-11-10', rental: 'daily', rate: '150000' }, []);
  assert.equal(hire.units, 10);
  assert.equal(hire.total, '1500000');
  assert.equal(hire.basis, 'calendar');
});

test('marks are information now, never a discount or a surcharge', () => {
  // Seven days of the ten carry a mark. They no longer change the money: the agreement is the window,
  // and a line that read its total off a grid would change when that grid was corrected.
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-10', rental: 'daily', rate: '1000' },
    marks(7),
  );
  assert.equal(hire.units, 10);
  assert.equal(hire.workDays, 7);
  assert.equal(hire.basis, 'calendar');
});

test('a window of one day is one day, whatever else is recorded', () => {
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-01', rental: 'daily', rate: '2500' },
    marks(3),
  );
  assert.equal(hire.units, 1);
  assert.equal(hire.total, '2500');
});

test('a monthly hire follows the calendar of the hire', () => {
  const hire = hireTotals(
    { start: '2026-11-01', end: '2026-11-30', rental: 'monthly', rate: '3750' },
    marks(12),
  );
  assert.equal(hire.units, 1);
  assert.equal(hire.total, '3750');
  assert.equal(hire.basis, 'calendar');
  const two = hireTotals({ start: '2026-11-01', end: '2026-12-01', rental: 'monthly', rate: '3750' }, []);
  assert.equal(two.units, 2, 'thirty-one days is two months of hire');
});

test('an open end bills nothing, and a missing rate is not a number', () => {
  const open = hireTotals({ start: '2026-11-01', end: null, rental: 'daily', rate: '1000' }, marks(3));
  assert.equal(open.units, null);
  assert.equal(open.total, null);
  const unpriced = hireTotals({ start: '2026-11-01', end: '2026-11-05', rental: 'daily', rate: null }, []);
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
