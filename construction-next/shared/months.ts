// What a month *means* to the office — and it is not one thing.
//
// The database stores a month as a Gregorian `YYYY-MM` string, because a stored key has a fixed width.
// A month field stores the Gregorian month that holds the office's own 1st: the date picker has always
// stored «میزان» (23 September) as `2026-09` and read `2026-09` back as «میزان», and every payroll slip
// the office has produced is filed under that key (see `jalaliMonthOf` in `src/i18n/jalali.ts`).
//
// So there are two questions here and they must not be answered by one function:
//
//   • Which *stored keys* does this filter name? — a question about keys. `monthRange` in
//     `shared/values.ts` keeps its old, purely Gregorian answer on purpose: `2026-11` names the key
//     `2026-11`, so a payroll run for «قوس» (stored as `2026-11`) finds the slips filed under it.
//
//   • Which *days* does this month contain? — a question about the office's calendar. In a Jalali
//     office «قوس ۱۴۰۵» is 22 Nov – 21 Dec, not 1–30 Nov. Billing, attendance and payroll all need
//     this one, and answering it with the Gregorian month billed a hire for three weeks the office
//     never meant and marked days of a month that had already closed.
//
// `officeMonth(key, calendar)` is that second answer, and it reads the key through the very same
// `jalaliMonthOf` the month picker writes it with — so the grid a reader picks and the days that grid
// covers can never drift apart. `calendar='gregorian'` is the identity a Gregorian office has always
// had; nothing about its months changes.
import { fromIso, fromJalali, iso, jalaliMonthLength, jalaliMonthOf, toJalali } from '../src/i18n/jalali';
import { today } from './values';

export type Calendar = 'jalali' | 'gregorian';

const KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The office month a stored key names, read exactly as the month picker writes it. */
export function officeMonthOf(key: string): { year: number; month: number } {
  const own = jalaliMonthOf(key);
  return { year: own.year, month: own.month };
}

/** The stored key an office month is filed under. */
export function officeMonthKey(year: number, month: number): string {
  return iso(fromJalali({ year, month, day: 1 })).slice(0, 7);
}

/**
 * The days a stored month key means in the office's calendar.
 *
 * `month` is the key itself and is what is stored; `start`/`end` are the real first and last day and
 * `days` is how many days the month has — the figure a payslip divides a salary by. The office month
 * is also named (`year`, `monthNo`) so a caller can print «قوس ۱۴۰۵» without converting again.
 */
export function officeMonth(
  key: unknown,
  calendar: Calendar = 'gregorian',
): { start: string; end: string; days: number; month: string; year?: number; monthNo?: number } {
  if (typeof key !== 'string' || !KEY.test(key)) throw new Error('ماه معتبر انتخاب کنید.');
  if (calendar === 'jalali') {
    // January holds the tail of one office month *and* the head of the next (23 Nov – 20 Jan after
    // 23 Jan), so a January key names two office months. The month picker's rule is the one that
    // counts — it names the month whose own 1st falls inside that Gregorian month — and it is the rule
    // every month field already stored; this function does not invent a second one.
    const own = officeMonthOf(key);
    const days = jalaliMonthLength(own.year, own.month);
    return {
      start: iso(fromJalali({ ...own, day: 1 })),
      end: iso(fromJalali({ ...own, day: days })),
      days,
      month: key,
      year: own.year,
      monthNo: own.month,
    };
  }
  // The calendar reading — the identity, and what every stored figure was built on before this.
  const start = `${key}-01`;
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return { start, end: d.toISOString().slice(0, 10), days: d.getUTCDate(), month: key };
}

/**
 * The office month that contains a day, as the key it would be filed under.
 *
 * The account of a hire and the account of a payslip both have to name the month a *date* belongs to
 * in the office's own calendar: 10 November 2026 is «عقرب» in a Jalali office and November in a
 * Gregorian one, and the two are different keys.
 */
export function monthKeyOfDay(day: string, calendar: Calendar = 'gregorian'): string {
  return calendar === 'jalali'
    ? officeMonthKey(toJalali(fromIso(day)).year, toJalali(fromIso(day)).month)
    : day.slice(0, 7);
}

/**
 * The stored key of the office month we are in today.
 *
 * A screen that opens «this month» must open the office's month, not the Gregorian one: on 10 November
 * 2026 a Jalali office is in «عقرب» (filed as `2026-10`) and opening `2026-11` showed a month that had
 * not started yet.
 */
export function currentMonthKey(calendar: Calendar = 'gregorian', day = today()): string {
  return monthKeyOfDay(day, calendar);
}
