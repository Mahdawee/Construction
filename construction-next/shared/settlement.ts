import { roundDiv } from './values';
import { monthKeyOfDay, officeMonth } from './months';
import { inclusiveDays } from './values';

/**
 * «تصفیه‌حساب» — the arithmetic of settling one party, kept in one place so the screen and the
 * server cannot disagree.
 *
 * The office's own sheets (تصفیه حساب برای کارمندان.xlsx / جدول محاسبه ماشینری.xlsx) are the
 * definition:
 *
 *   • a worker's month is the wage written in his file for the days he worked out of the month's
 *     own days (the office calendar's length — 31 in a 31-day month);
 *   • a machine's month is its monthly hire divided over the standard 252 hours (21 days × 12) and
 *     multiplied by the hours it ran;
 *   • a contract (قراردادی) is its lump sum, not a monthly figure.
 *
 * The settlement's own total is the sum of the month rows (or the contract's amount), and what is
 * left to pay is that total less what the party already received from the site and from the centre,
 * less the oil and fuel it still owes (machinery only).
 */

export type SettlementParty = 'employee' | 'machine' | 'contract';

/**
 * A month's standard working hours, for a machine's hire.
 *
 * The office reckons a month's contract over 21 days of 12 hours — 252 hours — whatever the calendar
 * says the month is long. A hire of 120,000 afghanis a month is 476 afghanis an hour, and a machine
 * that ran 180 hours is owed 85,714.
 */
export const SETTLEMENT_HOURS = 252;

/** A machine's hire for the hours it ran: the monthly hire over 252 hours, times the hours. */
export function hireForHours(hire: bigint, hours: bigint): bigint {
  return roundDiv(hire * hours, BigInt(SETTLEMENT_HOURS) * 100n);
}

/**
 * A worker's wage for the days he was present: the monthly wage divided over the month's own days.
 *
 * `wage` and the result are money in stored hundredths; `days` is a count in hundredths, so the
 * division is scaled back by the count's own scale.
 */
export function wageForDays(wage: bigint, days: bigint, monthDays: number): bigint {
  if (monthDays <= 0n || days <= 0n) return 0n;
  return roundDiv(wage * days, BigInt(monthDays) * 100n);
}

/** One month line of the sheet: the month (`YYYY-MM`) and the days or hours worked in it. */
export interface SettlementLine {
  period: string;
  /** Days (a worker) or hours (a machine), as typed — e.g. 24 or 180.5. */
  units: bigint;
  /** Stored hundredths of the units, the way every count in the book is stored. */
  unitsStored: bigint;
  /** Money in stored hundredths. */
  amount: bigint;
  /** Which unit the row counts: days for a worker, hours for a machine. */
  unit: 'days' | 'hours';
}

/** The unit a party's month rows count. */
export const settlementUnit = (party: SettlementParty): 'days' | 'hours' =>
  party === 'machine' ? 'hours' : 'days';

/**
 * One month's amount for a party.
 *
 * `units` is a count in stored hundredths (the way the record holds it); `rate` is the party's
 * monthly wage or hire in stored hundredths; `monthDays` is the length of that office month (used
 * only by the daily reckoning). A contract is never asked: its total is its amount.
 */
export function settlementMonthAmount(
  party: SettlementParty,
  rate: bigint,
  units: bigint,
  monthDays: number,
): bigint {
  if (units <= 0n || rate <= 0n) return 0n;
  return party === 'machine' ? hireForHours(rate, units) : wageForDays(rate, units, monthDays);
}

/** How many days from the contract's start to the day it is settled: both ends counted. */
export function settlementDays(start: string, end: string): number {
  try {
    return inclusiveDays(start, end);
  } catch {
    return 0;
  }
}

/**
 * What is still payable to the party.
 *
 * `totalDue` is the value of the work (the month rows or the contract's amount), `received` is the
 * money the party already took from the site and from the centre (read from the ledger), and
 * `oil` is a machine's unpaid fuel/oil bill. All four are in stored hundredths.
 */
export function settlementPayable(
  totalDue: bigint,
  receivedField: bigint,
  receivedCenter: bigint,
  oil: bigint,
): bigint {
  return totalDue - receivedField - receivedCenter - oil;
}

/** The day after an ISO `YYYY-MM-DD`, in plain Gregorian arithmetic (no time zone involved). */
function nextDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + 1));
  return at.toISOString().slice(0, 10);
}

/**
 * The office months a settlement covers: from the contract's start day to the chosen end day.
 *
 * Both ends are the office's own calendar (`shared/months`), exactly as the month picker and the
 * payslip's month use them. A month that only partly falls inside the window is still listed once,
 * because that is how the office's sheet writes it — one row per month the work touched, and the
 * reader types the days or hours of each row.
 */
export function settlementMonths(
  start: string,
  end: string,
  calendar: 'jalali' | 'gregorian' = 'gregorian',
): { period: string; start: string; end: string; days: number }[] {
  if (!start || !end || end < start) return [];
  const first = monthKeyOfDay(start, calendar);
  const last = monthKeyOfDay(end, calendar);
  const keys: string[] = [first];
  let key = first;
  // Step one office month at a time, through the same calendar the office reads, until the last.
  for (let guard = 0; key < last && guard < 600; guard++) {
    const { end: monthEnd } = officeMonth(key, calendar);
    key = monthKeyOfDay(nextDay(monthEnd), calendar);
    if (!keys.includes(key)) keys.push(key);
  }
  return keys.map((period) => {
    const m = officeMonth(period, calendar);
    // The row's own window inside the settlement: a month that starts before the contract or ends
    // after the chosen end day is clipped to the days the settlement actually covers.
    const from = m.start < start ? start : m.start;
    const to = m.end > end ? end : m.end;
    return { period, start: from, end: to, days: m.days };
  });
}
