import { useEffect, useState } from 'react';
import type { Role } from '../shared/catalog';
import { defaultPageSize, pageSizeOf } from '../shared/values';
import { translate, type Key, type Lang } from './i18n';
import { cachedBrand } from './brand';

export type Row = Record<string, any>;
export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  email: string | null;
  phone: string | null;
}
export interface Project {
  id: number;
  name: string;
  location?: string;
  status: string;
  sarafi?: string | null;
}
/**
 * The header's project picker. One control, three honest answers the whole workspace shares:
 *  - a number: one project — everything the office reads and writes belongs to it;
 *  - `'all'`: every project the reader can see, one document added to the next (each row keeps its
 *    own project, the figures are the sum, and a write is refused until one project is chosen);
 *  - `null`: no project chosen yet (or none visible), which is the same as `'all'` for reading.
 *
 * A merged list is never a place to file a document: a document belongs to one project, so the
 * screens that create or act on one ask for a project first instead of guessing.
 */
export type Scope = number | 'all' | null;
/** The `?project=` value a request should carry for a scope: the id, `all`, or nothing. */
export const scopeValue = (scope: Scope): number | 'all' | undefined =>
  scope === null ? undefined : scope === 'all' ? 'all' : scope;
export interface Session {
  user: User | null;
  demo: boolean;
  setupRequired?: boolean;
  projects: Project[];
  company: {
    name: string;
    address?: string;
    phone?: string;
    logo: boolean;
    /** Whether a dashboard banner is uploaded, and a token that changes when it is replaced. */
    banner?: boolean;
    banner_key?: string;
    version: number;
    /** The calendar that decides the *days* of a month for the whole office (see `shared/months`). */
    calendar: 'jalali' | 'gregorian';
  } | null;
}
export interface PageRows {
  rows: Row[];
  next: number | string | null;
  /** The size the server actually used, when it says so. */
  size?: number;
  /** How many rows the whole filter holds, so a pager can name the page count. */
  total?: number;
}
/** The rows-per-page the reader last chose. One key for every list, so the choice carries over. */
const PAGE_KEY = 'bonyaad_page_size';
export function readPageSize(): number {
  try {
    return pageSizeOf(localStorage.getItem(PAGE_KEY));
  } catch {
    return defaultPageSize;
  }
}
export function writePageSize(size: number): void {
  try {
    localStorage.setItem(PAGE_KEY, String(pageSizeOf(size)));
  } catch {
    /* A private window may refuse storage; the choice still holds for this visit. */
  }
}
export const query = (v: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, value] of Object.entries(v))
    if (value !== undefined && value !== null && value !== '') p.set(k, String(value));
  return p.size ? '?' + p : '';
};
/** Reads the stored interface language without importing the whole preferences module. */
export function preferredLang(): Lang {
  try {
    const lang = JSON.parse(localStorage.getItem('bonyaad_prefs_v1') || '{}').lang;
    return lang === 'ps' || lang === 'en' ? lang : 'fa';
  } catch {
    return 'fa';
  }
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T = Row>(
  url: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  // A request that never answers would leave the screen on its loading state forever; a request
  // that fails fast can at least say so and offer a retry. Callers may still pass their own signal.
  const deadline = AbortSignal.timeout(30_000);
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      credentials: 'same-origin',
      headers: {
        // The server answers in the language the workspace is set to, so a validation message
        // reads in Pashto, Dari or English exactly like the rest of the screen.
        'x-bonyaad-request': '1',
        'x-bonyaad-lang': preferredLang(),
        ...(body == null ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw e;
    if (deadline.aborted) throw new ApiError(0, 'timeout');
    throw new ApiError(0, 'network');
  }
  if (!r.ok) {
    if (r.status === 423 && !url.startsWith('/api/license/'))
      window.dispatchEvent(new Event('bonyaad:license-locked'));
    if (r.status === 401 && !['/api/login', '/api/desktop/connect', '/api/license/status'].includes(url))
      window.dispatchEvent(new Event('bonyaad:session-expired'));
    const e = await r.json().catch(() => null);
    throw new ApiError(r.status, e?.error || 'fetch-failed');
  }
  return r.json() as Promise<T>;
}
const FALLBACKS: Record<string, Key> = {
  network: 'api.network',
  timeout: 'api.timeout',
  'fetch-failed': 'api.fetchFailed',
  failed: 'api.failed',
};
/** Turns any thrown value into a sentence in the reader's language. */
export const message = (e: unknown) => {
  const text = e instanceof Error ? e.message : 'failed';
  const key = FALLBACKS[text];
  // A fallback sentence is filled with the office's own name for the product, exactly as the screens
  // fill it: this translator runs outside React, so it reads the cached name.
  return key ? translate(preferredLang())(key, { app: cachedBrand(preferredLang()) }) : text;
};
export function useRemote<T>(url: string | null, refresh = 0, keepPrevious = false) {
  const [state, set] = useState<{ url: string | null; refresh: number; data: T | null; error: string }>({
    url: null,
    refresh: 0,
    data: null,
    error: '',
  });
  useEffect(() => {
    if (!url) return;
    const a = new AbortController();
    void api<T>(url, 'GET', undefined, a.signal)
      .then((v) => {
        if (!a.signal.aborted) set({ url, refresh, data: v, error: '' });
      })
      .catch((e) => {
        if (!a.signal.aborted) set({ url, refresh, data: null, error: message(e) });
      });
    return () => a.abort();
  }, [url, refresh]);
  const valid = url !== null && state.url === url && state.refresh === refresh;
  // A screen that is re-reading itself — a table that asks again for every letter typed into a cell —
  // can keep the last answer on screen while the new one travels. Without it the whole table blinked
  // out of existence on every keystroke and the caret went with it.
  const data = valid ? state.data : keepPrevious ? state.data : null;
  return { data, error: valid ? state.error : '', loading: !!url && !valid };
}
export function useDebounce(value: string, ms = 240) {
  const [current, set] = useState(value);
  useEffect(() => {
    const n = setTimeout(() => set(value), ms);
    return () => clearTimeout(n);
  }, [value, ms]);
  return current;
}
