/**
 * F-214 (V3-5): after a move or its Undo in Edit order, the picked row stays
 * in sight, below the sticky band head and above the dock and its toast,
 * never under either and never off screen.
 */

/** A vertical span in viewport pixels. */
export type Span = { top: number; bottom: number };

/** Breathing room kept between the row and what sticks over the list. */
export const KEEP_IN_VIEW_GAP = 8;

/**
 * How far to scroll (positive is down) so `row` lies inside `view`, the part
 * of the scroller nothing sticky covers. Zero when it already does. A row
 * taller than the view lines up with its top.
 */
export function revealDelta(
  row: Span,
  view: Span,
  gap = KEEP_IN_VIEW_GAP,
): number {
  const top = view.top + gap;
  const bottom = view.bottom - gap;
  if (row.top < top) return row.top - top;
  if (row.bottom > bottom) return Math.min(row.bottom - bottom, row.top - top);
  return 0;
}

/** A computed length in pixels, or `fallback` where none is set. */
function px(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** A move's toast over the dock: its 12px lift and one line's card (~68px). */
export const MOVE_TOAST_PX = 80;

/** A move's toast on a desktop, with no dock: it sits 24px up, not 12. */
const DESKTOP_TOAST_PX = MOVE_TOAST_PX + 12;

/** Where the band head sticks when its `top` can't be read. */
const BAND_HEAD_TOP = 56;

/**
 * Scroll the app's scroller so the row `id` shows clear of the sticky band
 * head and the edit dock. The row's outer shell is measured, not the row:
 * the row itself may be mid layout animation, drawn by a transform where it
 * used to be.
 */
export function keepRowInView(id: string): void {
  const row = document.getElementById(id);
  const scroller = row?.closest<HTMLElement>("[data-app-scroller]");
  if (row === null || scroller === null || scroller === undefined) return;
  const shell = row.parentElement ?? row;
  const frame = scroller.getBoundingClientRect();
  // A band head sticks `top` below the scroller's content edge, inside its
  // padding (`bandTop` in TierListView), wherever the row's band has scrolled to.
  const head = scroller.querySelector('[data-slot="band-bar"]');
  const headBottom =
    head === null
      ? 0
      : px(getComputedStyle(scroller).paddingTop, 0) +
        px(getComputedStyle(head).top, BAND_HEAD_TOP) +
        head.getBoundingClientRect().height;
  const dock = scroller.querySelector('[data-slot="edit-bar"]');
  // Every move's toast rises 12px over the dock, so the row clears it too.
  const dockTop =
    dock === null
      ? frame.bottom - DESKTOP_TOAST_PX
      : dock.getBoundingClientRect().top - MOVE_TOAST_PX;
  const delta = revealDelta(shell.getBoundingClientRect(), {
    top: frame.top + headBottom,
    bottom: Math.min(frame.bottom, dockTop),
  });
  if (delta !== 0) scroller.scrollBy({ top: delta, behavior: "smooth" });
}
