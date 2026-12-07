/**
 * Toasts over an open modal. A Radix/vaul modal (`BottomSheet`, the desktop
 * `ui/dialog`) sets `pointer-events: none` on `body` and dismisses on any
 * pointer-down outside its content — and the Toaster is outside it. So an
 * Undo toast raised while a sheet stays open (the Pour sheet's "Finished."
 * and "Moved to …" toasts) could not be tapped: the tap fell through to
 * whatever button of the sheet sat under the toast.
 *
 * `TOASTER_CLASS` takes the toasts back from `body`'s `pointer-events: none`;
 * `keepOpenForToasts` is every modal's `onInteractOutside`, so tapping a
 * toast neither closes the modal nor counts as leaving it.
 */
export const TOASTER_SELECTOR = "[data-sonner-toaster]";

export const TOASTER_CLASS = "pointer-events-auto";

export function isInToaster(target: EventTarget | null): boolean {
  return (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(TOASTER_SELECTOR) !== null
  );
}

export function keepOpenForToasts(event: {
  target: EventTarget | null;
  preventDefault: () => void;
}): void {
  if (isInToaster(event.target)) event.preventDefault();
}

/**
 * Bottom bars (LST-44, WALK-18). A bar pinned to the bottom of the screen
 * (`ActionBar`, an edit bar) declares itself with this attribute, and the
 * Toaster keeps its toasts 12 above the highest one rather than over its
 * buttons. `watchBottomBars` publishes the distance from the viewport bottom
 * to that bar's top edge as `--bottom-bar-inset` on `<html>`, unset with no
 * bar on screen, the same way `BottomSheet` publishes `--sheet-inset`.
 */
export const BOTTOM_BAR_ATTRIBUTE = "data-bottom-bar";
export const BOTTOM_BAR_INSET_PROPERTY = "--bottom-bar-inset";

/** Viewport bottom to the highest declared bar's top edge; 0 with none shown. */
export function bottomBarInset(
  root: ParentNode = document,
  viewport: number = window.innerHeight,
): number {
  let inset = 0;
  for (const bar of Array.from(
    root.querySelectorAll(`[${BOTTOM_BAR_ATTRIBUTE}]`),
  )) {
    const rect = bar.getBoundingClientRect();
    // Hidden (display: none) or scrolled off below the screen: not in the way.
    if (rect.height <= 0 || rect.top >= viewport) continue;
    inset = Math.max(inset, Math.round(viewport - rect.top));
  }
  return inset;
}

/**
 * Publishes `--bottom-bar-inset` and keeps it current: bars mounting and
 * unmounting, scroll (a sticky bar moves until it sticks) and resize, one
 * measure per frame. Returns the cleanup, which also clears the property.
 */
export function watchBottomBars(): () => void {
  const html = document.documentElement;
  const publish = () => {
    const inset = bottomBarInset(document, window.innerHeight);
    if (inset > 0)
      html.style.setProperty(BOTTOM_BAR_INSET_PROPERTY, `${inset}px`);
    else html.style.removeProperty(BOTTOM_BAR_INSET_PROPERTY);
  };
  let frame: number | null = null;
  const schedule = () => {
    if (frame !== null) return;
    frame = window.requestAnimationFrame(() => {
      frame = null;
      publish();
    });
  };
  publish();
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [BOTTOM_BAR_ATTRIBUTE, "hidden", "class"],
  });
  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule);
  return () => {
    observer.disconnect();
    window.removeEventListener("scroll", schedule, { capture: true });
    window.removeEventListener("resize", schedule);
    if (frame !== null) window.cancelAnimationFrame(frame);
    html.style.removeProperty(BOTTOM_BAR_INSET_PROPERTY);
  };
}
