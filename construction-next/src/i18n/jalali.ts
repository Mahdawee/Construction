// Jalali (Solar Hijri) arithmetic, independent of Intl so the date picker's grid, labels and the
// printed documents all share one implementation. The break-year table and the day-number
// conversions follow the standard jalaali algorithm, which is exact for 1178–1633 Jalali.

const div = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - Math.trunc(a / b) * b;

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456,
  3178,
];

function jalCal(jy: number, withoutLeap = false) {
  if (jy < BREAKS[0] || jy >= BREAKS[BREAKS.length - 1])
    throw new Error('سال شمسی خارج از محدودهٔ پشتیبانی است.');
  const gy = jy + 621;
  let leapJ = -14,
    jp = BREAKS[0],
    jump = 0;
  for (let i = 1; i < BREAKS.length; i += 1) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  let leap = 0;
  if (!withoutLeap) {
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
  }
  return { leap, gy, march };
}

export function isLeapJalali(year: number) {
  return jalCal(year).leap === 0;
}

export function gregorianToJdn(gy: number, gm: number, gd: number) {
  const d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}

export function jdnToGregorian(jdn: number): DateParts {
  let j = 4 * jdn + 139361631;
  j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const day = div(mod(i, 153), 5) + 1;
  const month = mod(div(i, 153), 12) + 1;
  const year = div(j, 1461) - 100100 + div(8 - month, 6);
  return { year, month, day };
}

export function jalaliToJdn(jy: number, jm: number, jd: number) {
  const r = jalCal(jy, true);
  return gregorianToJdn(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

export function jdnToJalali(jdn: number): DateParts {
  const gy = jdnToGregorian(jdn).year;
  let jy = gy - 621;
  const r = jalCal(jy),
    jdn1f = gregorianToJdn(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) return { year: jy, month: 1 + div(k, 31), day: mod(k, 31) + 1 };
    k -= 186;
    return { year: jy, month: 7 + div(k, 30), day: mod(k, 30) + 1 };
  }
  jy -= 1;
  k += 179;
  if (r.leap === 1) k += 1;
  return { year: jy, month: 7 + div(k, 30), day: mod(k, 30) + 1 };
}

export function jalaliMonthLength(year: number, month: number) {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  return isLeapJalali(year) ? 30 : 29;
}

export const fromJalali = ({ year, month, day }: DateParts) => {
  const jdn = jalaliToJdn(year, month, day),
    g = jdnToGregorian(jdn);
  return new Date(g.year, g.month - 1, g.day);
};
export const toJalali = (date: Date) =>
  jdnToJalali(gregorianToJdn(date.getFullYear(), date.getMonth() + 1, date.getDate()));

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromIso = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d: Date, days: number) => {
  const c = new Date(d);
  c.setDate(c.getDate() + days);
  return c;
};

/**
 * The Jalali month a stored month names.
 *
 * A month is stored as the Gregorian month its first day falls in, and in a Jalali office that is not
 * the month the reader picked: «میزان» begins on 23 September, so the Gregorian month of its 1st is
 * September and a field that read the stored month as its own month named «شهریور» instead — every
 * month picker was a month behind. The rule is matched with `jalaliFirstDay` below and every Jalali
 * month of a year round-trips through the pair.
 */
export function jalaliMonthOf(month: string): DateParts {
  const first = toJalali(fromIso(`${month}-01`));
  if (first.day === 1) return first;
  // The 1st of the next Jalali month can still fall inside this Gregorian month (a 31-day month
  // holding two first-days); then the reader is looking at that next month.
  // Esfand's next month is Farvardin of the *next* year, so the year rolls with it.
  const next =
    first.month === 12 ? { year: first.year + 1, month: 1 } : { year: first.year, month: first.month + 1 };
  const start = fromJalali({ ...next, day: 1 });
  return iso(start).slice(0, 7) === month ? { ...first, ...next } : first;
}

/** The `YYYY-MM` a Jalali month is stored as: the Gregorian month its first day falls in. */
export const storedMonthOf = (year: number, month: number) =>
  iso(fromJalali({ year, month, day: 1 })).slice(0, 7);
