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
