import { createContext, useContext } from 'react';
import { appName } from '../../shared/brand';
import { DEFAULTS, langMeta, type Lang, type Preferences } from './preferences';
import { addDays, fromIso, iso, jalaliMonthLength, toJalali, type DateParts } from './jalali';
import { en as enDict, fa, ps as psDict, type Dict, type Key } from './messages';
import { EN_VOCAB, PS_VOCAB } from './vocab';

export type Translate = (key: Key, values?: Record<string, string | number>) => string;

export interface I18n {
  t: Translate;
  lang: Lang;
  prefs: Preferences;
  /** Whole number with the chosen numerals and grouping — every figure the office reads is whole. */
  n: (value: number | bigint, options?: { grouping?: boolean }) => string;
  /** Short date: `1404/08/27` or `27 Nov 2026`, matching the chosen calendar. */
  date: (value: unknown) => string;
  /** Date + time with the chosen clock, time zone and numerals. */
  dateTime: (value: unknown) => string;
  /**
   * The same day in the other calendar (`۱۴۰۵/۰۸/۲۸` in a Gregorian office, `2026/11/19` in a
   * Jalali one), for the quiet second line under a date. Empty when the value is not a date.
   */
  otherDate: (value: unknown) => string;
  /** Compact form of `otherDate` (no year when the office's own date already shows it). */
  altDate: (value: unknown) => string;
  /** Clock time only (`14:05` or `02:05 PM`), same clock, zone and numerals as `dateTime`. */
  time: (value: unknown) => string;
  /** `2026-11-18` for storage; the calendar in use only affects display. */
  input: (value: unknown) => string;
  /**
   * Today in the office's own zone, as `2026-11-18`.
   *
   * The date picker used to ask the *browser* for today: `iso(new Date())` reads the machine's own
   * clock and zone, so a visit from Dubai or London after 20:30 Kabul time opened its calendar on
   * yesterday, marked yesterday as «امروز», and typed yesterday's date into every form that starts on
   * today. The office's zone is the one that decides which day it is.
   */
  today: () => string;
  monthName: (month: number) => string;
  dayNames: string[];
  monthNames: string[];
  pickerLabels: { today: string; clear: string; prev: string; next: string; date: string; month: string };
  format: string;
  /** Translates a label that comes from the shared catalogue (which is authored in Dari). */
  tt: (dari: string) => string;
}

const NATIVE = '۰۱۲۳۴۵۶۷۸۹';
const nativeDigits = (s: string) => s.replace(/\d/g, (d) => NATIVE[Number(d)]);

export const translate = (lang: Lang): Translate => {
  const dict: Dict = lang === 'ps' ? psDict : lang === 'en' ? enDict : fa;
  return (key, values) => {
    // A key with no sentence is a bug in the catalogue, not a reason to stop drawing the page. It
    // used to reach `.replace` as `undefined` and throw while React was rendering the rail, and a
    // throw in the rail is the whole screen: the office saw a white page and no idea why, because
    // one menu line had lost its name. The key itself is still the honest fallback — it is visibly
    // wrong, which is how it gets fixed, and it is a string, which is how the page still opens.
    const sentence = dict[key] ?? fa[key] ?? (typeof key === 'string' ? key : '');
    return String(sentence).replace(/\{(\w+)\}/g, (all, name: string) =>
      values && name in values ? String(values[name]) : all,
    );
  };
};

/** Every user-visible time is shown in the office's own zone, not the visitor's computer. */
function zoned(date: Date, prefs: Preferences) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: prefs.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  // `24` appears for midnight on some ICU builds.
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

export function createI18n(prefs: Preferences, app?: string | null): I18n {
  // The product's name is the one thing a sentence can carry that comes from outside the catalogue:
  // an office that renamed the app must see its own name in the tab, the sign-in screen and the
  // printed head. Every `{app}` in the catalogue is filled here, so a sentence can never be shown
  // with the placeholder still in it.
  const named: Lang = prefs.lang;
  const brand = appName(named, app);
  const base = translate(named);
  const t: Translate = (key, values) => base(key, { app: brand, ...values });
  const meta = langMeta(prefs.lang);
  const dayNames = ['days.sun', 'days.mon', 'days.tue', 'days.wed', 'days.thu', 'days.fri', 'days.sat'].map(
    (k) => t(k as Key),
  );
  // The catalogue stores each calendar's twelve names in one string, separated by the Persian
  // comma «،» in Dari/Pashto and by the Latin comma in English; both must split.
  const names = (key: Key) =>
    t(key)
      .split(/[,،]/)
      .map((s) => s.trim());
  const monthNames = names('months.hijri');
  const gregorian = names('months.gregorian');
  // Native numerals only make sense in the two Persian-script languages; English (and English
  // documents) always show Latin digits even if the stored preference says "native".
  const native = prefs.digits === 'native' && prefs.lang !== 'en';
  const digits = (s: string) => (native ? nativeDigits(s) : s);

  // Every figure the programme prints is a whole number: the office reads «۴۶۶٬۷۷۹», not
  // «۴۶۶٬۷۷۸٫۷۸». A fractional value reaching this formatter is rounded to its unit rather than
  // printed with a decimal, so no screen, counter or badge can disagree with the rule.
  const n: I18n['n'] = (value, options) => {
    const whole = Math.round(Number(value));
    const text = (Number.isFinite(whole) ? whole : 0).toLocaleString('en-US', {
      maximumFractionDigits: 0,
      useGrouping: options?.grouping ?? true,
    });
    return digits(text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)));
  };

  const parts = (value: unknown): { date: Date; z: ReturnType<typeof zoned> } | null => {
    if (value == null || value === '') return null;
    const raw = String(value);
    const date =
      raw.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(raw)
        ? fromIso(raw)
        : new Date(/^\d+$/.test(raw) ? Number(raw) * 1000 : raw);
    if (Number.isNaN(date.valueOf())) return null;
    return { date, z: zoned(date, prefs) };
  };
  const j = (p: DateParts) => ({
    year: p.year,
    month: p.month,
    day: p.day,
  });

  // Both calendars are produced from the same zoned parts, so the alternate date can never be a
  // day off from the one beside it.
  const jalaliOf = (p: ReturnType<typeof parts>) => {
    if (!p) return null;
    return j(toJalali(new Date(p.z.year, p.z.month - 1, p.z.day)));
  };
  const date = (value: unknown) => {
    const p = parts(value);
    if (!p) return '—';
    if (prefs.dates === 'gregorian')
      return digits(
        `${p.z.year}/${String(p.z.month).padStart(2, '0')}/${String(p.z.day).padStart(2, '0')}`,
      );
    const v = jalaliOf(p)!;
    return digits(`${v.year}/${String(v.month).padStart(2, '0')}/${String(v.day).padStart(2, '0')}`);
  };
  const otherDate = (value: unknown) => {
    const p = parts(value);
    if (!p) return '';
    if (prefs.dates === 'gregorian') {
      const v = jalaliOf(p)!;
      return digits(`${v.year}/${String(v.month).padStart(2, '0')}/${String(v.day).padStart(2, '0')}`);
    }
    return digits(`${p.z.year}/${String(p.z.month).padStart(2, '0')}/${String(p.z.day).padStart(2, '0')}`);
  };
  // A list repeats the same year on every row; the alternate date drops it to stay quiet, and keeps
  // it only when the two calendars disagree about the year (January in a Jalali office).
  // In a list the same year repeats on every row, so the year is kept only when it is not the year
  // of the moment; a row from five years ago still says which five years ago.
  const altDate = (value: unknown) => {
    if (!parts(value)) return '';
    const [year, month, day] = otherDate(value).split('/');
    return year === otherDate(new Date()).split('/')[0] ? `${month}/${day}` : `${year}/${month}/${day}`;
  };
  const time = (value: unknown) => {
    const p = parts(value);
    if (!p) return '—';
    const hour = prefs.clock === 12 ? ((p.z.hour + 11) % 12) + 1 : p.z.hour;
    const suffix = prefs.clock === 12 ? (p.z.hour < 12 ? ' AM' : ' PM') : '';
    return `${digits(`${String(hour).padStart(2, '0')}:${String(p.z.minute).padStart(2, '0')}`)}${suffix}`;
  };
  const dateTime = (value: unknown) => (parts(value) ? `${date(value)} · ${time(value)}` : '—');
  const monthName = (month: number) =>
    prefs.dates === 'gregorian' ? gregorian[month - 1] : monthNames[month - 1];

  const vocab = prefs.lang === 'ps' ? PS_VOCAB : prefs.lang === 'en' ? EN_VOCAB : undefined;
  const tt = (dari: string) => (vocab && prefs.lang !== 'fa' ? (vocab[dari] ?? dari) : dari);

  return {
    t,
    tt,
    lang: prefs.lang,
    prefs,
    n,
    date,
    dateTime,
    time,
    otherDate,
    altDate,
    input: (value) => {
      const raw = value == null ? '' : String(value);
      if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
      const p = parts(value);
      if (!p) return '';
      return iso(new Date(p.z.year, p.z.month - 1, p.z.day));
    },
    today: () => {
      const z = zoned(new Date(), prefs);
      return iso(new Date(z.year, z.month - 1, z.day));
    },
    monthName,
    dayNames,
    monthNames,
    pickerLabels: {
      today: t('picker.today'),
      clear: t('picker.clear'),
      prev: t('picker.prevMonth'),
      next: t('picker.nextMonth'),
      date: t('picker.pickDate'),
      month: t('picker.pickMonth'),
    },
    format: meta.bcp,
  };
}

export const DEFAULT_I18N = createI18n(DEFAULTS);
export const I18nContext = createContext<I18n>(DEFAULT_I18N);
export const useI18n = () => useContext(I18nContext);
export type { Key } from './messages';
export type { Lang } from './preferences';
export const useT = () => useContext(I18nContext).t;

/** Length of a Jalali month, used by the picker and by month inputs. */
export const monthDays = (year: number, month: number) => jalaliMonthLength(year, month);
export { addDays };
