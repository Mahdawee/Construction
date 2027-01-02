/**
 * The interface zoom, the way a browser's own is built.
 *
 * A reader who needs the screen a little larger at a small desk, or a little more on it at once, presses
 * `Ctrl` and turns the wheel — or presses one of the two buttons beside the page arrows — and the
 * *whole* interface grows or shrinks, not one paragraph of it. It is one setting, kept with the other
 * interface settings, so the next window opens at the size the office left.
 *
 * How it is applied was measured in a real Chromium rather than assumed, because CSS `zoom` is not
 * quite what it looks like:
 *
 * - `zoom` on the `<html>` element scales layout as expected and, unlike a `transform`, **percentage
 *   widths follow it** — `width: 100%` on `body` stays the window's width at every zoom. So the root
 *   carries nothing but the zoom (`src/style.css`: `html { zoom: var(--zoom) }`).
 * - The **viewport units do not follow it**: `100vw` and `100dvh` keep answering for the unscaled
 *   window, so a rail that is `height: 100dvh` stands 1600px tall in an 800px window at 200%, a
 *   dropdown capped at `calc(100vw - 16px)` is twice the window wide, and the sticky top bar slides
 *   off. `src/prefs.tsx` therefore sets `--vw` and `--vh` — the viewport divided by the zoom — and the
 *   stylesheet uses them everywhere `vw`/`dvh` used to stand for "the edge of the window".
 * - **`@media` width queries do not follow it either.** At 200% of a 1280px window the page is laid
 *   out at 640px, exactly as a browser at 200% would lay it out — but `@media (max-width: 940px)` still
 *   answers for 1280 and the phone/tablet layout never arrives: the rail stays beside the page in a
 *   640px space and the page's own columns do not fold. **`@container` queries do follow it** (the
 *   container measures the zoomed layout width), so every width media query in `src/style.css` is a
 *   container query on the shell's own box instead. That is what makes zoom behave like the browser's:
 *   zooming in far enough brings the drawer rail and the single-column layout, zooming out brings the
 *   wide one back.
 * - `getBoundingClientRect()` returns **screen** pixels (already scaled), while `position: fixed`
 *   offsets and `window.innerWidth/innerHeight` are **layout** pixels. The two differ by exactly the
 *   zoom, so the two popovers placed from a measured box (`src/ui.tsx` list, `src/datepicker.tsx`
 *   calendar) divide the measurement by `currentZoom()` first — otherwise a dropdown opened at 150%
 *   lands 50% too far from its button.
 */
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5] as const;
export const ZOOM_DEFAULT = 1;
const ZOOM_MIN = ZOOM_STEPS[0];
const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;

/**
 * The zoom the document is carrying right now.
 *
 * `currentCSSZoom` is the browser's own answer and is what Chromium reports in the popover tests; the
 * CSS variable is the fallback for an engine that predates the property (Firefox before 126). Read once
 * per placement, never cached: the reader may have zoomed since the last one.
 */
export function currentZoom(): number {
  const root = document.documentElement;
  const live = (root as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom;
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) return live;
  const raw = getComputedStyle(root).getPropertyValue('--zoom').trim();
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : ZOOM_DEFAULT;
}

/** A screen measurement back in the layout pixels a `position: fixed` element must be given. */
export const layoutPx = (screenPx: number) => screenPx / currentZoom();

/** A zoom a saved setting is allowed to hold, after rounding and clamping it to the ladder's range. */
export function cleanZoom(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return ZOOM_DEFAULT;
  // Two decimals: enough for every rung of the ladder, and short enough for the settings store, which
  // keeps scalars of at most forty characters.
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(n * 100) / 100));
}

/** Whether a value is already exactly one rung of the ladder. The buttons step rung by rung. */
export function onLadder(zoom: number): boolean {
  return ZOOM_STEPS.some((step) => Math.abs(step - zoom) < 0.001);
}

/**
 * The next zoom in a direction (+1 closer, -1 farther).
 *
 * From a rung the next rung is the answer. From a value between rungs (a hand-edited setting) the
 * nearest rung in that direction is taken, and from beyond the end the end stays — so the buttons never
 * stop working and never jump past the nearest step.
 */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const current = cleanZoom(zoom);
  if (direction > 0) return ZOOM_STEPS.find((step) => step > current + 0.001) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((step) => step < current - 0.001) ?? ZOOM_MIN;
}

/**
 * How far the wheel has to turn before one rung is taken.
 *
 * A mouse wheel reports about 100 per notch; a trackpad sends streams of much smaller deltas. Counting
 * to one hundred gives the wheel exactly one rung per notch and the trackpad the same feel without a
 * jitter of rungs from one flick. The remainder is kept so repeated small deltas add up.
 */
export const WHEEL_PER_STEP = 100;

/** A zoom written as the percentage the reader sees: `1.25` → `۱۲۵`. The unit is the caller's to add. */
export function zoomPercent(zoom: number): number {
  return Math.round(cleanZoom(zoom) * 100);
}
