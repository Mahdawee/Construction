import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { I18nContext, createI18n, type I18n } from './i18n';
import {
  DEFAULTS,
  langMeta,
  readPreferences,
  writePreferences,
  type Lang,
  type Preferences,
} from './i18n/preferences';

interface PrefsApi {
  prefs: Preferences;
  /** True once the office's stored copy has been read (or found to be unavailable). */
  restored: boolean;
  i18n: I18n;
  update: (patch: Partial<Preferences>) => void;
  reset: () => void;
  /** The last failed write of the settings, as a sentence key; empty when the last write landed. */
  saveError: string;
}

const PrefsContext = createContext<PrefsApi>({
  prefs: DEFAULTS,
  restored: false,
  i18n: createI18n(DEFAULTS),
  update: () => {},
  reset: () => {},
  saveError: '',
});
export const usePrefs = () => useContext(PrefsContext);

/** Applies theme, accent, direction, font size and density to the whole document. */
function apply(prefs: Preferences) {
  const root = document.documentElement;
  const dark =
    prefs.theme === 'dark' ||
    (prefs.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  // `daylight` is a light theme of its own, not a tint of `light`: it sets its own tokens, so the
  // attribute carries it through untouched.
  root.dataset.theme = dark ? 'dark' : prefs.theme === 'daylight' ? 'daylight' : 'light';
  root.dataset.accent = prefs.accent;
  root.dataset.density = prefs.density;
  root.dataset.lang = prefs.lang;
  root.lang = langMeta(prefs.lang).bcp;
  root.dir = langMeta(prefs.lang).dir;
  root.style.setProperty('--font-scale', String(prefs.fontSize / 14));
  root.style.colorScheme = dark ? 'dark' : 'light';
}

const same = (a: Preferences, b: Preferences) =>
  (Object.keys(DEFAULTS) as (keyof Preferences)[]).every((k) => a[k] === b[k]);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(readPreferences);
  const [restored, setRestored] = useState(false);
  // The settings screen says «ذخیره شد» on its own; the provider's writes are the quiet ones. A
  // failed write was silent, so a setting the office kept failing to save looked saved until the
  // next window. The last failure is kept here and shown once, at the top of the settings page.
  const [saveError, setSaveError] = useState('');
  // What the office store last held. Saving only when the value really differs keeps a plain page
  // load from writing the settings back to the database on every refresh.
  const stored = useRef<Preferences | null>(null);
  // The window's storage is keyed by origin and a new profile starts empty, so the copy kept with
  // the office is the authority: it is read once before the first paint and wins over the local one.
  // A failed read (signed out, offline) simply leaves the local settings in place.
  useEffect(() => {
    let live = true;
    const read = (): Promise<{ prefs: unknown } | null> =>
      fetch('/api/prefs', { headers: { 'x-bonyaad-request': '1' } }).then((r) => {
        // 401/503 just means nobody is signed in yet (or the licence is not active): wait for the
        // screen that follows the sign-in instead of letting the local defaults overwrite the store.
        if (r.status === 401 || r.status === 503) return new Promise(() => {});
        return r.ok ? r.json() : null;
      });
    read()
      .then((body) => {
        const saved = body?.prefs;
        if (live && saved && typeof saved === 'object') {
          const merged = { ...DEFAULTS, ...saved } as Preferences;
          apply(merged);
          writePreferences(merged);
          stored.current = merged;
          setPrefs(merged);
        }
      })
      .catch(() => {})
      .finally(() => live && setRestored(true));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    apply(prefs);
    writePreferences(prefs);
    // Before the restore finishes the local copy is all there is; posting it would overwrite the
    // office's stored settings with a fresh profile's defaults. And a value the office already holds
    // is not written again: only a real change is a save.
    if (!restored || (stored.current && same(stored.current, prefs))) return;
    stored.current = prefs;
    fetch('/api/prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-bonyaad-request': '1' },
      body: JSON.stringify({ prefs }),
    })
      .then((r) => (r.ok ? '' : 'save-failed'))
      .catch(() => 'save-failed')
      .then((failed) => setSaveError(failed));
  }, [prefs, restored]);
  useEffect(() => {
    if (prefs.theme !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => apply(prefs);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [prefs]);
  const update = useCallback((patch: Partial<Preferences>) => {
    stored.current = null; // an explicit change is always saved, even if it matches the old value
    setPrefs((old) => ({ ...old, ...patch }));
  }, []);
  const reset = useCallback(() => {
    stored.current = null;
    setPrefs({ ...DEFAULTS });
  }, []);
  const i18n = useMemo(() => createI18n(prefs), [prefs]);
  return (
    <PrefsContext.Provider value={{ prefs, restored, i18n, update, reset, saveError }}>
      <I18nContext.Provider value={i18n}>{children}</I18nContext.Provider>
    </PrefsContext.Provider>
  );
}

/** The same three languages, for the operator tools that run outside React. */
export const languageOptions: { id: Lang; label: string }[] = [
  { id: 'fa', label: 'دری' },
  { id: 'ps', label: 'پښتو' },
  { id: 'en', label: 'English' },
];
