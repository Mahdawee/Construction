/**
 * The steps a visit has taken, for the top bar's back and forward arrows.
 *
 * React Router hands out a fresh random `key` when a page is pushed and hands the *same* key back when
 * the history moves, so a list of keys says exactly where the reader stands. The bookkeeping is kept
 * here, apart from the component, because the defect it repairs was a pure-logic one that a type check
 * and a click-through both pass:
 *
 * **The forward arrow was never live.** Arriving at a page already in the list used to *truncate* the
 * list at that point — `keys.slice(0, at + 1)` — so the page the reader had just stepped back from was
 * cut off the very moment they arrived at the one before it, and `canGoForward` was false on nearly
 * every screen after a back. Only a *new* page may cut the list (a browser forgets what lay ahead when
 * you open something else from a back position). Arriving at a page *in* the list moves `at` and
 * leaves the list alone.
 *
 * **The placeholder key is not a key.** React Router names an entry `"default"` when the history state
 * has no key of its own — the first entry of a fresh window, and anything written by
 * `history.replaceState(state, '', url)` without carrying the key (the licence screen's sign-in link
 * does exactly that, `src/activation.tsx`). Two different pages could share `"default"` and one would be
 * mistaken for the other. Such a key is matched **by address** before the key list is consulted, so the
 * forward arrow still returns to the right page.
 */
export interface NavSteps {
  /** The keys of the entries the visit has walked, back to front; at most `MAX_STEPS`. */
  keys: string[];
  /** Addresses of the placeholder-key entries, aligned with `keys` so a keyless page can be found. */
  urls: string[];
  /** Where the reader stands: an index into `keys`, or -1 before the first page is recorded. */
  at: number;
}

export const MAX_STEPS = 80;
/** The shared key React Router gives an entry whose history state carried none. */
export const PLACEHOLDER_KEY = 'default';
export const EMPTY_STEPS: NavSteps = { keys: [], urls: [], at: -1 };

/** Read a stored list, tolerating anything a previous version or a hand edit left behind. */
export function readSteps(raw: unknown): NavSteps {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STEPS };
  const value = raw as Partial<NavSteps>;
  if (!Array.isArray(value.keys) || typeof value.at !== 'number') return { ...EMPTY_STEPS };
  const keys = value.keys.filter((k): k is string => typeof k === 'string');
  // An older saved list has no `urls`: matched by key alone, as before.
  const urls = Array.isArray(value.urls)
    ? keys.map((_, i) => (typeof value.urls![i] === 'string' ? value.urls![i]! : ''))
    : keys.map(() => '');
  const at = Math.min(Math.max(-1, Math.trunc(value.at)), keys.length - 1);
  return { keys, urls, at };
}

/**
 * Where the reader stands in a list, before and after arriving at a page.
 *
 * Returns `null` when the arrival changes nothing (a re-render on the same page), so the caller can
 * skip writing storage.
 */
export function arrive(step: NavSteps, key: string, url: string): { next: NavSteps; changed: boolean } {
  const placeholder = key === PLACEHOLDER_KEY;
  // A keyless entry is found by its address; a keyed one by its key. `lastIndexOf` for the address:
  // a visit may have been to the same page twice, and the most recent standing is the likely one.
  const at = placeholder
    ? (() => {
        for (let i = step.keys.length - 1; i >= 0; i--)
          if (step.keys[i] === PLACEHOLDER_KEY && step.urls[i] === url) return i;
        return -1;
      })()
    : step.keys.lastIndexOf(key);
  if (at >= 0) {
    // A page already in the list: this is a step back or forward. The list stays whole; only the
    // standing moves.
    if (at === step.at) return { next: step, changed: false };
    return { next: { ...step, at }, changed: true };
  }
  // A page not yet in the list: whatever lay ahead of the reader is gone, as in any browser.
  const keys = [...step.keys.slice(0, step.at + 1), key];
  const urls = [...step.urls.slice(0, step.at + 1), url];
  const over = Math.max(0, keys.length - MAX_STEPS);
  return {
    next: { keys: keys.slice(over), urls: urls.slice(over), at: keys.length - 1 - over },
    changed: true,
  };
}

export const canGoBack = (step: NavSteps): boolean => step.at > 0;
export const canGoForward = (step: NavSteps): boolean => step.at >= 0 && step.at < step.keys.length - 1;
