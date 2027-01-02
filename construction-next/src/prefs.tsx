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
import { useBrand } from './brand';
import { I18nContext, createI18n, type I18n } from './i18n';
import {
  DEFAULTS,
  FONT_FAMILIES,
  langMeta,
  readPreferences,
  writePreferences,
  type Lang,
  type Preferences,
} from './i18n/preferences';
import { cleanZoom, ZOOM_DEFAULT } from './zoom';
import { watchWidth } from './width';

interface PrefsApi {
  prefs: Preferences;
  /** True once the first attempt to read the office's copy has finished (found or not). */
  restored: boolean;
  i18n: I18n;
  update: (patch: Partial<Preferences>) => void;
  reset: () => void;
  /** The last failed write of the settings, as a sentence key; empty when the last write landed. */
  saveError: string;
  /** Read the office's copy again — call it when the reader signs in. */
  restore: () => void;
  /** Tell the provider that a session now exists (or ended), so it knows when the store is readable. */
  onSession: (signedIn: boolean) => void;
}

const PrefsContext = createContext<PrefsApi>({
  prefs: DEFAULTS,
  restored: false,
  i18n: createI18n(DEFAULTS),
  update: () => {},
  reset: () => {},
  saveError: '',
  restore: () => {},
  onSession: () => {},
});
export const usePrefs = () => useContext(PrefsContext);

/** Applies theme, accent, direction, font size and density to the whole document. */
function apply(prefs: Preferences) {
  const root = document.documentElement;
  // The interface zoom: one variable on the root, read by `html { zoom: var(--zoom) }` in
  // `src/style.css`. Percentage boxes follow it for free; the viewport units and the width
  // breakpoints do not, which `src/zoom.ts` and `src/width.ts` explain and correct.
  root.style.setProperty('--zoom', String(cleanZoom(prefs.zoom)));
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
  // The typeface and its body weight: one stack on the root, read by `html { font-family: … }`,
  // and the body weight as a variable every rule that does not name its own weight inherits.
  const family = FONT_FAMILIES.find((f) => f.id === prefs.fontFamily) ?? FONT_FAMILIES[0];
  root.style.setProperty('--font-family', family.stack);
  root.style.setProperty('--font-weight', String(prefs.fontWeight));
  root.style.colorScheme = dark ? 'dark' : 'light';
}

const same = (a: Preferences, b: Preferences) =>
  (Object.keys(DEFAULTS) as (keyof Preferences)[]).every((k) => a[k] === b[k]);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(readPreferences);
  const [restored, setRestored] = useState(false);
  /** Bumped to read the office's copy again — after a sign-in the first attempt was refused. */
  const [restoreTick, setRestoreTick] = useState(0);
  /** Whether somebody is signed in, which is the one moment the store becomes readable. */
  const [sessionSignedIn, setSignedIn] = useState(false);
  // The settings screen says «ذخیره شد» on its own; the provider's writes are the quiet ones. A
  // failed write was silent, so a setting the office kept failing to save looked saved until the
  // next window. The last failure is kept here and shown once, at the top of the settings page.
  const [saveError, setSaveError] = useState('');
  // What the office store last held. Saving only when the value really differs keeps a plain page
  // load from writing the settings back to the database on every refresh.
  const stored = useRef<Preferences | null>(null);
  // The window's storage is keyed by origin and a new profile starts empty, so the copy kept with the
  // office is the authority: it is read before the first paint and wins over the local one.
  //
  // Two facts, deliberately kept apart, because they are true at different moments:
  //
  //   `restored` — the first attempt has finished, whatever it found. The start page and the last page
  //                are chosen once this is true, and they must not wait for a sign-in.
  //   `synced`   — the office's copy is known, so writing ours cannot destroy it. Only a read that
  //                actually reached the store sets this.
  //
  // They used to be one flag, and the first version returned a promise that never settled on 401, so
  // on a fresh profile — the sign-in screen — it was false for the whole session. Two things followed:
  // the office's settings were never read back after signing in, and every later change was skipped by
  // the save effect, so the settings looked saved and were gone on the next window. Making one flag
  // true on 401 instead would have been worse: the provider would then post a new profile's defaults
  // over the office's settings before anyone had signed in.
  const [synced, setSynced] = useState(false);
  const restore = useCallback(() => setRestoreTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    fetch('/api/prefs', { headers: { 'x-bonyaad-request': '1' } })
      .then((r) => {
        if (!live) return null;
        // Nobody is signed in yet, or the licence is locked: there is no copy to read, and no copy to
        // write over either. The caller that signs in asks again (`restore`).
        if (!r.ok) return null;
        return r.json();
      })
      .then((body) => {
        if (!live) return;
        const saved = body?.prefs;
        if (saved && typeof saved === 'object') {
          const merged = {
            ...DEFAULTS,
            ...saved,
            zoom: cleanZoom((saved as { zoom?: unknown }).zoom ?? ZOOM_DEFAULT),
          } as Preferences;
          apply(merged);
          writePreferences(merged);
          setPrefs(merged);
        }
        // What the store now holds: its own values, or nothing — in which case the local copy is about
        // to become the store's, and `stored` stays null so that first write is not skipped as a
        // no-change. Either way a later change may be written.
        const office =
          saved && typeof saved === 'object'
            ? ({
                ...DEFAULTS,
                ...saved,
                zoom: cleanZoom((saved as { zoom?: unknown }).zoom ?? ZOOM_DEFAULT),
              } as Preferences)
            : null;
        stored.current = office && !same(office, prefs) ? office : stored.current;
        setSynced(true);
      })
      .catch(() => {})
      .finally(() => live && setRestored(true));
    return () => {
      live = false;
    };
  }, [restoreTick]);
  // Signed in, the store can be read at last. This is what a fresh profile needs: the first attempt met
  // the sign-in screen and was refused.
  const onSession = useCallback((signedIn: boolean) => {
    setSignedIn((was) => (was === signedIn ? was : signedIn));
  }, []);
  useEffect(() => {
    if (!sessionSignedIn) return;
    restore();
  }, [sessionSignedIn, restore]);
  useEffect(() => {
    apply(prefs);
    writePreferences(prefs);
    // Before the store is known the local copy is all there is; posting it would overwrite the office's
    // settings with a fresh profile's defaults. And a value the office already holds is not written
    // again: only a real change is a save.
    if (!synced || (stored.current && same(stored.current, prefs))) return;
    stored.current = prefs;
    fetch('/api/prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-bonyaad-request': '1' },
      body: JSON.stringify({ prefs }),
    })
      .then((r) => (r.ok ? '' : 'save-failed'))
      .catch(() => 'save-failed')
      .then((failed) => setSaveError(failed));
  }, [prefs, synced]);
  // The width breakpoints follow the *effective* width (window ÷ zoom): see `src/width.ts`. The
  // observer watches the root's style attribute, which is where `--zoom` lives, so a change of zoom
  // re-evaluates the breakpoints at once — that is what turns 200% into the narrow layout.
  useEffect(() => {
    const readZoom = () => {
      const value = Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
      return Number.isFinite(value) && value > 0 ? value : 1;
    };
    return watchWidth(readZoom);
  }, []);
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
  // The office's own name for the product belongs to the sentences too: everything `{app}` stands
  // for comes from the brand provider, so renaming the app changes the tab, the sign-in screen and
  // the printed head in one move instead of in a dozen strings.
  const brand = useBrand().name;
  const i18n = useMemo(() => createI18n(prefs, brand), [prefs, brand]);
  return (
    <PrefsContext.Provider value={{ prefs, restored, i18n, update, reset, saveError, restore, onSession }}>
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
