// Shared preferences for the operator tools: the same three languages, the same accent and the
// same light/dark choice as the app, stored under one key so they travel between the two.
import { translatePage } from './i18n.js';

const KEY = 'bonyaad_prefs_v1';
const LANGS = ['fa', 'ps', 'en'];
const LABELS = { fa: 'دری', ps: 'پښتو', en: 'English' };
const DIRS = { fa: 'rtl', ps: 'rtl', en: 'ltr' };

export function readPrefs() {
  try {
    return {
      lang: 'fa',
      theme: 'light',
      accent: 'emerald',
      ...JSON.parse(localStorage.getItem(KEY) || '{}'),
    };
  } catch {
    return { lang: 'fa', theme: 'light', accent: 'emerald' };
  }
}
export function applyPrefs(prefs = readPrefs()) {
  const root = document.documentElement;
  const dark =
    prefs.theme === 'dark' ||
    (prefs.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = prefs.accent === 'emerald' ? 'emerald' : prefs.accent;
  root.lang = prefs.lang === 'en' ? 'en' : `${prefs.lang}-AF`;
  root.dir = DIRS[prefs.lang] ?? 'rtl';
  return prefs;
}
export function savePrefs(patch) {
  const next = { ...readPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Private windows may refuse storage; the session still honours the choice. */
  }
  return applyPrefs(next);
}

/** A small labelled control group in the header: language, theme and accent. */
export function mountPrefs(target) {
  if (!target) return;
  let prefs = applyPrefs();
  const kept = [...target.children];
  const render = () => {
    target.replaceChildren(...kept);
    const lang = document.createElement('div');
    lang.className = 'prefs';
    lang.setAttribute('role', 'group');
    lang.setAttribute('aria-label', 'زبان / Language');
    for (const id of LANGS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = LABELS[id];
      button.className = prefs.lang === id ? 'on' : '';
      button.setAttribute('aria-pressed', String(prefs.lang === id));
      button.onclick = () => {
        prefs = savePrefs({ lang: id });
        translatePage();
        render();
        window.dispatchEvent(new CustomEvent('bonyaad:prefs', { detail: prefs }));
      };
      lang.append(button);
    }
    const theme = document.createElement('button');
    theme.type = 'button';
    theme.className = 'ghost';
    theme.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
    theme.title = 'روشن / تیره';
    theme.setAttribute('aria-label', theme.title);
    theme.onclick = () => {
      prefs = savePrefs({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' });
      render();
    };
    const wrap = document.createElement('div');
    wrap.className = 'top-tools';
    wrap.append(lang, theme);
    target.append(wrap);
  };
  render();
  // The pages are authored in Dari; show them in the reader's language straight away.
  translatePage();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (prefs.theme === 'system') applyPrefs(prefs);
  });
}

/** Jalali presentation shared with the app, so a licence date reads the same in both places. */
const jalaliFormatter = new Intl.DateTimeFormat('fa-AF-u-ca-persian-nu-latn', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kabul',
});
export const jalali = (seconds) => jalaliFormatter.format(new Date(seconds * 1000)) + ' (کابل)';
