import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { appName, cleanAppName, type BrandLang } from '../shared/brand';
import { readPreferences } from './i18n/preferences';

/**
 * The name this installation goes by.
 *
 * «بنیاد» is the built-in name, and an office that works under another name types it once in
 * «مشخصات شرکت». It is read from the server (`/api/brand`) because it is an office fact, not a
 * reader's preference: the sign-in screen, the licence face and the tab of a fresh browser profile
 * all have to say the same thing before anyone has signed in. The copy in `localStorage` only
 * spares the first frame: a hard refresh used to draw the built-in name for a moment and then
 * swap it, which read as the programme arguing with itself.
 *
 * A module-level cache sits beside the provider because a few callers translate without React —
 * `message()` turns a server key into a sentence outside any component — and they must fill
 * `{app}` with the same name the screen shows.
 */
export const BRAND_CACHE = 'bonyaad_app_name';

let cache: string | null = null;
const readCache = () => {
  try {
    return cleanAppName(localStorage.getItem(BRAND_CACHE));
  } catch {
    return null;
  }
};
/** The name to use outside React: the cached office name, or the built-in name. */
export function cachedBrand(lang: string): string {
  return appName(lang, cache ?? readCache());
}
export function rememberBrand(name: string | null) {
  cache = cleanAppName(name);
  try {
    if (cache) localStorage.setItem(BRAND_CACHE, cache);
    else localStorage.removeItem(BRAND_CACHE);
  } catch {
    /* A private window may refuse storage; the server's answer still stands for this visit. */
  }
  // The tab is the one place the name is read before any of our markup is drawn.
  const lang = readPreferences().lang as BrandLang;
  document.title = appName(lang, cache);
}

interface BrandApi {
  /** The office's own name, or `null` while the built-in name is in force. */
  name: string | null;
  /** Ask the server again — used after the company card is saved. */
  refresh: () => void;
  /** Apply a name the server has already accepted, so every screen follows at once. */
  apply: (name: string | null) => void;
}

const BrandContext = createContext<BrandApi>({ name: null, refresh: () => {}, apply: () => {} });
export const useBrand = () => useContext(BrandContext);

export function BrandProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<string | null>(() => readCache());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch('/api/brand', { headers: { 'x-bonyaad-request': '1' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { name?: unknown } | null) => {
        if (!live || !body) return;
        const next = cleanAppName(body.name);
        rememberBrand(next);
        setName(next);
      })
      .catch(() => {
        /* Offline or refused: the cached name, or the built-in one, is still correct enough. */
      });
    return () => {
      live = false;
    };
  }, [tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const apply = useCallback((next: string | null) => {
    rememberBrand(next);
    setName(cleanAppName(next));
  }, []);
  // A saved company card says its own name has changed; the screen must not wait for a reload.
  useEffect(() => {
    const again = () => refresh();
    window.addEventListener('bonyaad:brand-changed', again);
    return () => window.removeEventListener('bonyaad:brand-changed', again);
  }, [refresh]);
  const value = useMemo(() => ({ name, refresh, apply }), [name, refresh, apply]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}
