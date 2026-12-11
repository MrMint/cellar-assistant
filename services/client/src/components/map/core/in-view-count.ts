/**
 * L10 (mapperf): "In view" counts exactly up to 10,000 and says "10,000+"
 * beyond. Past that no one compares a count with the map, and counting a
 * box that large costs more than the number is worth
 * (`docs/design/boards/AMENDMENTS.md`, amending DSB-14's "counts that match
 * clusters" for such boxes).
 */
export const IN_VIEW_COUNT_CAP = 10_000;

/** "9999" → "9,999": fixed, so the server and the phone write it alike. */
const grouped = (count: number): string =>
  String(Math.trunc(count)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * The count as the head writes it: "10,000" exactly, or "10,000+" past the
 * cap. The server counts to 10,001 and stops (`totalCount` 10,001 means more
 * than 10,000), so only a count past the cap is a lower bound.
 */
export function inViewCountText(count: number): string {
  return count > IN_VIEW_COUNT_CAP
    ? `${grouped(IN_VIEW_COUNT_CAP)}+`
    : grouped(count);
}
