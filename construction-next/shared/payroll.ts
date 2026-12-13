import { roundDiv } from './values';

/**
 * A month's standard working hours, for a machine's hire.
 *
 * The office reckons a month's contract over 21 days of 12 hours — 252 hours — whatever the calendar
 * says the month is long. That is the divisor it uses by hand: a hire of 120,000 afghanis a month is
 * 476 afghanis an hour, and a machine that ran 180 hours is owed 85,714. Keeping the figure here, as
 * one constant, is what makes the form and the printed slip agree.
 */
export const STANDARD_HOURS = 252;

/**
 * A worker's wage for the days he was present.
 *
 * The office asked for exactly this: the *full* month's wage that is recorded on the worker's file,
 * «نظر به تعداد روزهای حاضر» — in proportion to the days he attended. A month of 26 days with 24
 * present pays 24/26 of the wage, and the month's own length is what divides it (a 31-day month
 * divides by 31), so two workers on the same wage in the same month are paid the same.
 *
 * `wage` and the result are money in stored hundredths; `days` and `monthDays` are counts, also in
 * hundredths (see `server/records.ts`), so the division is scaled back by the count's own scale.
 */
export function wageForDays(wage: bigint, days: bigint, monthDays: number): bigint {
  if (monthDays <= 0n || days <= 0n) return 0n;
  return roundDiv(wage * days, BigInt(monthDays) * 100n);
}

/**
 * A machine's hire for the hours it ran.
 *
 * The hire the office agreed for a month, divided over the standard 252 hours and multiplied by the
 * hours on the sheet: 120,000 ÷ 252 × 180 = 85,714. `hire` and the result are money in stored
 * hundredths; `hours` is a count in hundredths, so the product carries one extra scale to remove.
 */
export function hireForHours(hire: bigint, hours: bigint): bigint {
  return roundDiv(hire * hours, BigInt(STANDARD_HOURS) * 100n);
}
