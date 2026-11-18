import { useEffect, useState } from 'react';
import type { Role } from '../shared/catalog';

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
  code?: string;
  location?: string;
  status: string;
  sarafi?: string | null;
}
export interface Session {
  user: User | null;
  demo: boolean;
  setupRequired?: boolean;
  projects: Project[];
  company: { name: string; address?: string; phone?: string; logo: boolean; version: number } | null;
}
export interface PageRows {
  rows: Row[];
  next: number | string | null;
}
export const query = (v: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, value] of Object.entries(v))
    if (value !== undefined && value !== null && value !== '') p.set(k, String(value));
  return p.size ? '?' + p : '';
};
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
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      signal,
      credentials: 'same-origin',
      headers:
        body == null
          ? { 'x-bonyaad-request': '1' }
          : { 'x-bonyaad-request': '1', 'Content-Type': 'application/json' },
      body: body == null ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw e;
    throw new ApiError(0, 'ارتباط با سرور برقرار نیست. اتصال شبکه را بررسی کنید.');
  }
  if (!r.ok) {
    if (r.status === 423 && !url.startsWith('/api/license/'))
      window.dispatchEvent(new Event('bonyaad:license-locked'));
    if (r.status === 401 && !['/api/login', '/api/desktop/connect', '/api/license/status'].includes(url))
      window.dispatchEvent(new Event('bonyaad:session-expired'));
    const e = await r.json().catch(() => null);
    throw new ApiError(r.status, e?.error || 'دریافت اطلاعات ناموفق بود.');
  }
  return r.json() as Promise<T>;
}
export const message = (e: unknown) => (e instanceof Error ? e.message : 'عملیات انجام نشد.');
export function useRemote<T>(url: string | null, refresh = 0) {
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
  return { data: valid ? state.data : null, error: valid ? state.error : '', loading: !!url && !valid };
}
export function useDebounce(value: string, ms = 240) {
  const [current, set] = useState(value);
  useEffect(() => {
    const n = setTimeout(() => set(value), ms);
    return () => clearTimeout(n);
  }, [value, ms]);
  return current;
}
