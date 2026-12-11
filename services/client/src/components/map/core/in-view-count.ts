/**
 * L10 (mapperf): "In view" counts exactly up to 10,000 and says "10,000+"
 * beyond. Past that no one compares a count with the map, and counting a
 * box that large costs more than the number is worth
 * (`docs/design/boards/AMENDMENTS.md`, amending DSB-14's "counts that match
 * clusters" for such boxes).
 */
export const IN_VIEW_COUNT_CAP = 10_000;

/** The count as the head writes it: "9,999", or "10,000+" at the cap. */
export function inViewCountText(count: number): string {
  return count >= IN_VIEW_COUNT_CAP
    ? `${IN_VIEW_COUNT_CAP.toLocaleString("en-US")}+`
    : count.toLocaleString("en-US");
}
