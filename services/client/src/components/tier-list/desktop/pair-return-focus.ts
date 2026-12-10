/**
 * F-222 (V2-b-7): Add a place hands its opener to the pair dialog. The
 * picker closes as the pair dialog opens, so the pair dialog's own opener is
 * the picker's "Add N places", gone by the time the pair dialog closes; focus
 * then fell to `<body>`. The picker marks the control that opened it, and the
 * pair dialog returns focus there when it closes. The mark lives on the
 * element itself (one at a time), so nothing outlives the page.
 */
const MARK = "data-pair-return";

/** Marks `element` as where focus goes when the pair dialog closes. */
export function markPairReturn(element: HTMLElement | null): void {
  for (const marked of Array.from(document.querySelectorAll(`[${MARK}]`))) {
    marked.removeAttribute(MARK);
  }
  element?.setAttribute(MARK, "");
}

/** Takes the mark: the marked element, if it is still on the page. */
export function takePairReturn(): HTMLElement | null {
  const element = document.querySelector<HTMLElement>(`[${MARK}]`);
  element?.removeAttribute(MARK);
  return element?.isConnected ? element : null;
}
