/**
 * Which width breakpoints the document is currently in, as attributes on the root.
 *
 * The interface zoom is CSS `zoom` on the `<html>` element, and CSS `zoom` scales layout without
 * changing the *viewport* — so `@media (max-width: 940px)` still answers for the raw window and never
 * notices that a 1280px window at 200% is being laid out in 640px. A browser at its own 200% zoom
 * reflows to its narrow layout; this app has to do the same to feel like that, and the only query that
 * sees the zoomed layout is the one asked in JavaScript.
 *
 * So the root carries `data-width`, a list of the breakpoints the *effective* width (the window
 * divided by the zoom) satisfies. `src/style.css` reads those attributes in place of the former width
 * media queries — `html[data-width~='max940'] .sidebar { … }` — and each one answers for the layout the
 * reader is really looking at, at any zoom.
 *
 * The thresholds must match the former media queries exactly. Both sets are written once here, and the
 * stylesheet is read back by `tests/zoom.test.ts` so a rule added for a new breakpoint cannot drift
 * from the list. The conditions are inclusive on both sides, as the CSS was: 940px is `max940` (and
 * not `min941`), 941px is `min941`.
 */
export const WIDTH_BREAKS = [
  { id: 'min700', at: 700, min: true },
  { id: 'min941', at: 941, min: true },
  { id: 'min1001', at: 1001, min: true },
  { id: 'min1180', at: 1180, min: true },
  { id: 'max365', at: 365, min: false },
  { id: 'max430', at: 430, min: false },
  { id: 'max620', at: 620, min: false },
  { id: 'max660', at: 660, min: false },
  { id: 'max730', at: 730, min: false },
  { id: 'max750', at: 750, min: false },
  { id: 'max940', at: 940, min: false },
  { id: 'max1000', at: 1000, min: false },
  { id: 'max1150', at: 1150, min: false },
] as const;

/** The breakpoints an effective width is inside, as the attribute's value. */
export function widthTokens(effective: number): string {
  return WIDTH_BREAKS.filter((b) => (b.min ? effective >= b.at : effective <= b.at))
    .map((b) => b.id)
    .join(' ');
}

/** The width the page is really laid out in: the window, divided by the zoom. */
export function effectiveWidth(innerWidth: number, zoom: number): number {
  return zoom > 0 ? innerWidth / zoom : innerWidth;
}

/**
 * Keep `data-width` on the root current: once on start, on every resize and whenever the zoom changes.
 * Returns the undo function, for the effect that owns it.
 */
export function watchWidth(getZoom: () => number): () => void {
  const root = document.documentElement;
  const apply = () => {
    root.dataset.width = widthTokens(effectiveWidth(window.innerWidth, getZoom()));
  };
  apply();
  window.addEventListener('resize', apply);
  // The zoom is a style on the root (`--zoom`), so a change to it is a change to its `style` attribute.
  const observer = new MutationObserver(apply);
  observer.observe(root, { attributes: true, attributeFilter: ['style'] });
  return () => {
    window.removeEventListener('resize', apply);
    observer.disconnect();
  };
}
