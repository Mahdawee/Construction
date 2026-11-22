import { monthKeyOfDay, officeMonthKey, type Calendar } from './months';
import { inclusiveDays } from './values';

/**
 * How a machine's hire on a contract is counted.
 *
 * A daily hire is settled on the days the machine *worked*: the office marks every machine in the
 * attendance grid each day — working, idle, in repair, holiday — and that grid is the record of
 * whether a machine earned its hire. Billing the calendar instead meant a machine that stood in
 * repair for two weeks was charged for those days, and the one screen that said so had no effect on
 * the money.
 *
 * A monthly hire is a month's rent by its nature: the office pays for the machine to be at its
 * disposal, so the calendar still decides the months. Its working days are recorded beside it as
 * information — the fuel report reads them — never as a discount nobody agreed to.
 *
 * Where the office has marked *nothing* for the line's window, the hire is the calendar hire it
 * always was. A silent zero would empty a contract the first time a clerk saved it before the
 * attendance clerk had caught up, and the office would find a contractor's hire at zero with no
 * sentence explaining why. `basis` is therefore stored with every line: it says which reckoning the
 * money came from, and it travels to the contract's page and its export.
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
  basis: 'attendance' | 'calendar';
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
  const attended = marked > 0;
  // A day marked twice cannot happen (the table's key is machine + day) but a mark outside the window
  // could, so the counts are held inside it by the caller and capped here.
  const days = attended ? Math.min(workDays, windowDays) : windowDays;
  // A monthly hire is counted in the office's own months, not in 30-day blocks: a window of 31 days
  // that touches two months (22 Nov – 22 Dec is 31 days of «قوس» and «جدی») is two months' rent, and a
  // July of 31 days inside one Gregorian month is one. The block rule charged one month for the first
  // and rounded a real month up, which is neither the calendar nor the market.
  const months = officeMonths(line.start, line.end, line.calendar ?? 'gregorian');
  const units = line.rental === 'monthly' ? months : days;
  const total = line.rate == null ? null : (BigInt(line.rate) * BigInt(units >= 0 ? units : 0)).toString();
  return {
    marked,
    workDays: Math.min(workDays, windowDays),
    idleDays: Math.min(idleDays, windowDays),
    unmarkedDays,
    units,
    total,
    // Only a daily hire's money can come from the grid; a monthly hire's units are calendar months.
    basis: attended && line.rental === 'daily' ? 'attendance' : 'calendar',
  };
}
