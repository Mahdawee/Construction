export type Lang = 'fa' | 'ps' | 'en';
export type Dir = 'rtl' | 'ltr';
export type Theme = 'light' | 'dark' | 'system';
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
};

const STORAGE = 'bonyaad_prefs_v1';

export function readPreferences(): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) ?? '{}');
    return { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writePreferences(p: Preferences) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(p));
  } catch {
    /* A private window may refuse storage; the defaults still work. */
  }
}

export const langMeta = (lang: Lang) => LANGS.find((l) => l.id === lang) ?? LANGS[0];
