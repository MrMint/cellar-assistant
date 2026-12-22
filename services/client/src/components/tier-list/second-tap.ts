/** How long after a tap, and how near it, another counts as its double. */
const SECOND_TAP_MS = 500;
const SECOND_TAP_PX = 40;

/**
 * RESILIENCE-20: call from the click that swaps one step for the next in the
 * same sheet. The second tap of a double tap would land on whatever the new
 * step put under the finger (Close, a band), so presses at the same spot are
 * dropped for a moment. A press anywhere else, or from the keyboard or a
 * screen reader (`detail` 0), is never touched.
 */
export function dropSecondTap(tap: {
  detail: number;
  clientX: number;
  clientY: number;
}): void {
  if (tap.detail === 0) return;
  const drop = (event: MouseEvent) => {
    // A pointerdown's `detail` is always 0; only a click's says keyboard.
    if (event.type === "click" && event.detail === 0) return;
    const away = Math.hypot(
      event.clientX - tap.clientX,
      event.clientY - tap.clientY,
    );
    if (away > SECOND_TAP_PX) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const types = ["pointerdown", "mousedown", "click"] as const;
  for (const type of types) window.addEventListener(type, drop, true);
  setTimeout(() => {
    for (const type of types) window.removeEventListener(type, drop, true);
  }, SECOND_TAP_MS);
}
