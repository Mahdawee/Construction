import { cleanZoom, ZOOM_DEFAULT } from '../zoom';

export type Lang = 'fa' | 'ps' | 'en';
export type Dir = 'rtl' | 'ltr';
export type Theme = 'light' | 'dark' | 'system' | 'daylight';
export type Digits = 'native' | 'latin';
export type DateSystem = 'jalali' | 'gregorian';
export type HourCycle = 24 | 12;

export interface Preferences {
  lang: Lang;
  theme: Theme;
  accent: string;
  clock: HourCycle;
  timezone: string;
  dates: DateSystem;
  digits: Digits;
  fontSize: number;
  density: 'comfortable' | 'compact';
  startPage: 'remember' | 'dashboard';
  licenseBanner: boolean;
  /**
   * The interface zoom, as a factor: `1` is ۱۰۰٪. Applied to the whole document (`src/zoom.ts`),
   * kept with the other settings so the next window opens at the size the reader left.
   */
  zoom: number;
}

export const LANGS: { id: Lang; label: string; native: string; dir: Dir; bcp: string }[] = [
  { id: 'fa', label: 'دری', native: 'دری', dir: 'rtl', bcp: 'fa-AF' },
  { id: 'ps', label: 'پشتو', native: 'پښتو', dir: 'rtl', bcp: 'ps-AF' },
  { id: 'en', label: 'English', native: 'English', dir: 'ltr', bcp: 'en' },
];

/** Latitudes matter for the date picker's week start and weekend shading. */
export const TIMEZONES = ['Asia/Kabul', 'Asia/Tehran', 'Asia/Karachi', 'Asia/Dubai', 'UTC'] as const;

export const ACCENTS: { id: string; label: string }[] = [
  { id: 'emerald', label: 'زمردی / Emerald' },
  { id: 'azure', label: 'آبی روشن / Azure' },
  { id: 'amber', label: 'کهربایی / Amber' },
  { id: 'violet', label: 'بنفش / Violet' },
];

/**
 * The themes, in the order the settings page shows them. `daylight` is built for the field: a
 * near-white canvas under a bright sky, ink instead of grey, thicker rules and a darker accent, so a
 * figure that reads at 9:00 indoors still reads at 14:00 in the sun.
 */
export const THEMES: {
  id: Theme;
  label: string;
  hint: string;
  icon: 'sun' | 'moon' | 'monitor' | 'sun-medium';
}[] = [
  { id: 'light', label: 'settings.theme.light', hint: 'settings.theme.lightHint', icon: 'sun' },
  {
    id: 'daylight',
    label: 'settings.theme.daylight',
    hint: 'settings.theme.daylightHint',
    icon: 'sun-medium',
  },
  { id: 'dark', label: 'settings.theme.dark', hint: 'settings.theme.darkHint', icon: 'moon' },
  { id: 'system', label: 'settings.theme.system', hint: 'settings.theme.systemHint', icon: 'monitor' },
];

export const DEFAULTS: Preferences = {
  lang: 'fa',
  theme: 'light',
  accent: 'emerald',
  clock: 24,
  timezone: 'Asia/Kabul',
  dates: 'jalali',
  digits: 'native',
  fontSize: 14,
  density: 'comfortable',
  startPage: 'remember',
  licenseBanner: true,
  zoom: 1,
};

const STORAGE = 'bonyaad_prefs_v1';

export function readPreferences(): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) ?? '{}');
    return cleanPreferences({ ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) });
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * A stored copy made safe to apply: the zoom is clamped to the ladder and rounded, and a copy saved
 * before the setting existed (or by something else) reads as ۱۰۰٪. The old `navHints` key, which a
 * saved copy from before this round still carries, simply falls off — it is no longer a setting.
 */
export function cleanPreferences(p: Preferences): Preferences {
  return { ...p, zoom: cleanZoom((p as Preferences & { zoom?: unknown }).zoom ?? ZOOM_DEFAULT) };
}

export function writePreferences(p: Preferences) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(p));
  } catch {
    /* A private window may refuse storage; the defaults still work. */
  }
}

export const langMeta = (lang: Lang) => LANGS.find((l) => l.id === lang) ?? LANGS[0];
