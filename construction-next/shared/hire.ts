import { monthKeyOfDay, officeMonthKey, type Calendar } from './months';
import { inclusiveDays } from './values';

/**
 * How a machine's hire on a contract is counted.
 *
 * A daily hire is settled on the days of its own window: the contract says «from this day to that
 * day», and the machine is at the site's disposal for them. It used to be settled on the attendance
 * grid instead — every machine was marked each morning as working or idle, and a day in repair was
 * not billed. That grid is gone: the office removed the whole attendance section, and the hire had
 * to be answerable without it. The contract's own dates are the agreement, so they are the count.
 *
 * A monthly hire is a month's rent: the calendar decides the months, counted in the office's own
 * calendar, not in 30-day blocks.
 *
 * A line with an open end is a standing arrangement, not a number: it bills nothing until the office
 * says when it stopped, and the screen shows «—» rather than a guess.
 *
 * `basis` still travels with every line — the contract page and its export say which reckoning the
 * money came from — and it always reads `calendar`: the contract's own dates are the count.
 */
export type HireMark = { date: string; status: string };
export interface HireWindow {
  start: string | null;
  end: string | null;
  /** `daily` bills the days worked; `monthly` bills the months the machine was at our disposal. */
  rental: 'daily' | 'monthly';
  rate: string | null;
  /** The office's calendar, for counting monthly hire in months rather than 30-day blocks. */
  calendar?: Calendar;
}
export interface HireTotal {
  /** Days inside the window that the office marked at all. */
  marked: number;
  /** Days marked working. */
  workDays: number;
  /** Days marked idle, in repair or on holiday — recorded, never billed on a daily hire. */
  idleDays: number;
  /** Days in the window nobody marked. On a daily hire these are billed only while nothing is marked. */
  unmarkedDays: number;
  /** What is billed: days for a daily hire, months for a monthly one. `null` while either date is open. */
  units: number | null;
  total: string | null;
  basis: 'calendar';
}

/** How many of the office's months a window touches: 1–30 Nov is one, 22 Nov – 22 Dec is two. */
export function officeMonths(start: string, end: string, calendar: Calendar = 'gregorian'): number {
  const first = monthKeyOfDay(start, calendar),
    last = monthKeyOfDay(end, calendar);
  if (first === last) return 1;
  // Count the distinct month keys between the two ends. A window is at most a few years long, and one
  // step per boundary is cheap and exact in either calendar.
  const seen = new Set<string>([first]);
  let key = first;
  while (key < last) {
    const [y, m] = key.split('-').map(Number);
    key = calendar === 'jalali' ? nextOfficeKey(y, m) : nextCalendarKey(y, m);
    seen.add(key);
  }
  return seen.size;
}
function nextCalendarKey(year: number, month: number) {
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}
function nextOfficeKey(year: number, month: number) {
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return officeMonthKey(next.year, next.month);
}

/**
 * The days of a window, and how the marks inside it divide them.
 *
 * `marks` is expected to hold only this machine's marks inside the window; the caller reads them in
 * one query for every line of the contract rather than one query per line.
 */
export function hireTotals(line: HireWindow, marks: HireMark[]): HireTotal {
  const workDays = marks.filter((m) => m.status === 'present').length;
  const idleDays = marks.length - workDays;
  if (!line.start || !line.end) {
    // A line with an open end is a standing arrangement, not a number: it bills nothing until the
    // office says when it stopped. It used to be written with `units` and `total` as null, which is
    // still what the screen shows as «—».
    return {
      marked: marks.length,
      workDays,
      idleDays,
      unmarkedDays: 0,
      units: null,
      total: null,
      basis: 'calendar',
    };
  }
  const windowDays = inclusiveDays(line.start, line.end);
  const marked = Math.min(marks.length, windowDays);
  const unmarkedDays = Math.max(windowDays - marked, 0);
  // The window is the count. A monthly hire is counted in the office's own months, not in 30-day
  // blocks: a window of 31 days that touches two months (22 Nov – 22 Dec is 31 days of «قوس» and
  // «جدی») is two months' rent, and a July of 31 days inside one Gregorian month is one.
  const months = officeMonths(line.start, line.end, line.calendar ?? 'gregorian');
  const units = line.rental === 'monthly' ? months : windowDays;
  const total = line.rate == null ? null : (BigInt(line.rate) * BigInt(units >= 0 ? units : 0)).toString();
  return {
    marked,
    workDays: Math.min(workDays, windowDays),
    idleDays: Math.min(idleDays, windowDays),
    unmarkedDays,
    units,
    total,
    basis: 'calendar',
  };
}
