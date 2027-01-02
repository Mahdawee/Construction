import { fromIso, fromJalali, iso, toJalali } from '../src/i18n/jalali';

export function digits(s: string) {
  return s.replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) - (c.charCodeAt(0) >= 1776 ? 1776 : 1632)));
}
export function normalizeText(s: string) {
  return s.normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
}
export const scale = (places: number) => 10n ** BigInt(places);
export function parseFixed(value: unknown, places = 2) {
  // Decimal text is parsed exactly; never coerce money through floating-point arithmetic.
  const input = digits(String(value ?? '').trim())
    .replace(/٬/g, ',')
    .replace(/٫/g, '.')
    .replace(/^([+-]?)\./, (_, sign: string) => sign + '0.');
  const match = /^([+-]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(input);
  if (!match || (match[3]?.length ?? 0) > places || match[2].replace(/,/g, '').length > 18 - places)
    throw new Error('عدد یا تعداد اعشار نامعتبر است.');
  return (
    (BigInt(match[2].replace(/,/g, '')) * scale(places) +
      BigInt((match[3] ?? '').padEnd(places, '0') || '0')) *
    (match[1] === '-' ? -1n : 1n)
  );
}
export function formatFixed(value: unknown, places = 2, grouped = false) {
  const n = BigInt(String(value ?? '0'));
  const a = n < 0n ? -n : n;
  const head = String(a / scale(places));
  const tail = String(a % scale(places))
    .padStart(places, '0')
    .replace(/0+$/, '');
  return (
    (n < 0 ? '−' : '') +
    (grouped ? head.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : head) +
    (places && tail ? '.' + tail : '')
  );
}
export function roundDiv(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new Error('مقسوم‌علیه نامعتبر');
  return n < 0n ? -roundDiv(-n, d) : (n + d / 2n) / d;
}
/**
 * A stored figure counted in whole units of its own scale.
 *
 * The office reads figures as whole numbers: a stored 46677878 hundredths is «466,779», not
 * «466,778.78». The rounding is symmetric (half away from zero, the same rule as `roundDiv`), and
 * it happens only on the way to the screen — the column keeps its exact hundredths, the statement
 * still adds up to the stored figure, and the edit form offers the exact value back so opening a
 * record never rewrites its precision.
 */
export function wholeUnits(value: unknown, places = 2) {
  // A figure is stored as a whole number of its own smallest unit (hundredths for money and counts,
  // ten-thousandths for a rate). A count read out of a `numeric` column arrives as `2500.00`; the
  // decimal text is read exactly, never through floating point, and rounded once to whole units.
  const text = String(value ?? '0').trim() || '0';
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return 0n;
  const sign = match[1] === '-' ? -1n : 1n;
  const frac = match[3] ?? '';
  const numerator = BigInt(match[2]) * scale(frac.length) + BigInt(frac || '0');
  if (numerator === 0n) return 0n;
  return sign * roundDiv(numerator, scale(frac.length + places));
}
export function formatWhole(value: unknown, places = 2, grouped = false) {
  const units = wholeUnits(value, places);
  const a = units < 0n ? -units : units;
  const head = String(a);
  return (units < 0n ? '−' : '') + (grouped ? head.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : head);
}
/**
 * The page sizes a listing offers, smallest first, and the cap the server accepts.
 *
 * One number served every list: the records pages, the user list and the activity log each asked
 * for their own size and none of them could be changed, so a bookkeeper who wanted to check fifty
 * receipts against a bundle had to walk four pages of twenty-five. The sizes are shared with the
 * server so the picker can never offer a size the API would refuse (the API caps a page at 100 and
 * says so), and the same list is used everywhere so «۵۰» means fifty rows on every screen.
 */
/**
 * Password length, stated once.
 *
 * Eight characters is the floor the office asked for: long enough that a hand-typed phrase is
 * meaningfully better than a word, short enough that a worker on a shared terminal will actually set
 * one instead of writing it on the monitor. The form and the server read the same number, so a field
 * that accepts a password can never be refused by the check behind it.
 */
export const passwordMinLength = 8;
/** The column is `text`; this is a sanity cap on a pasted blob, not a security limit. */
export const passwordMaxLength = 160;

export const pageSizes = [25, 50, 100] as const;
export type PageSize = (typeof pageSizes)[number];
export const defaultPageSize: PageSize = 25;
export const maxPageSize = 100;
/** A requested size that is not one of the offered ones falls back to the nearest offered size. */
export function pageSizeOf(value: unknown): PageSize {
  const n = Number(value);
  if (!Number.isFinite(n)) return defaultPageSize;
  return (pageSizes.find((s) => s === n) ??
    pageSizes.reduce(
      (best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best),
      defaultPageSize,
    )) as PageSize;
}
export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1900-01-01' || s > '2199-12-31')
    return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
const kabul = new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Kabul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const persian = new Intl.DateTimeFormat('fa-AF-u-ca-persian', {
  timeZone: 'Asia/Kabul',
  dateStyle: 'medium',
});
export function today() {
  const p = Object.fromEntries(kabul.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function dayOffset(s: string, days: number) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function dateLabel(s: unknown) {
  if (!s) return '—';
  const d = new Date(String(s).length === 10 ? `${s}T00:00:00Z` : String(s));
  return Number.isNaN(d.valueOf()) ? String(s) : persian.format(d);
}
/**
 * The dates a period on the dashboard means. «این ماه» and «امسال» are the office's own month and
 * year, not the Gregorian ones the database stores: in a Jalali office on 18 Nov 2026 the month began
 * on 23 Oct, so slicing the stored ISO date gave «۱ تا ۱۸ نوامبر» — a calendar month the office had
 * never heard of, with a third of its bills missing from the figure on the tiles.
 */
export function periodRange(
  period: string,
  dates: 'jalali' | 'gregorian',
  day = today(),
): { from: string; to: string } {
  switch (period) {
    case 'today':
      return { from: day, to: day };
    case 'yesterday':
      return { from: dayOffset(day, -1), to: dayOffset(day, -1) };
    case 'week':
      return { from: dayOffset(day, -6), to: day };
    case 'month':
      return dates === 'jalali'
        ? { from: iso(fromJalali({ ...toJalali(fromIso(day)), day: 1 })), to: day }
        : { from: day.slice(0, 7) + '-01', to: day };
    case 'year':
      return dates === 'jalali'
        ? { from: iso(fromJalali({ ...toJalali(fromIso(day)), month: 1, day: 1 })), to: day }
        : { from: day.slice(0, 4) + '-01-01', to: day };
    default:
      return { from: '', to: '' };
  }
}
export function monthRange(month: unknown) {
  if (typeof month !== 'string' || !isDate(`${month}-01`)) throw new Error('ماه معتبر انتخاب کنید.');
  const start = `${month}-01`;
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return { start, end: d.toISOString().slice(0, 10), days: d.getUTCDate(), month };
}
export function inclusiveDays(start: string, end: string) {
  if (!isDate(start) || !isDate(end) || start > end)
    throw new Error('تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.');
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}
