/**
 * L10 (mapperf): "In view" counts exactly up to 10,000 and says "10,000+"
 * beyond. Past that no one compares a count with the map, and counting a
 * box that large costs more than the number is worth
 * (`docs/design/boards/AMENDMENTS.md`, amending DSB-14's "counts that match
 * clusters" for such boxes).
 */
export const IN_VIEW_COUNT_CAP = 10_000;

/**
 * W2-D3 (FR-3): the most rows "In view" lists. Past it no later page is read
 * and the list's foot counts the rest. It sits under the count's cap, so past
 * that cap the rest is always "more than" a positive number: paging on to
 * 21,179 unvirtualised rows took the desktop tab's heap to 525 MB, and no one
 * reads past a few hundred rows; zooming in lists the rest.
 */
export const IN_VIEW_LIST_CAP = 5_000;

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

/**
 * C-1 (FR-3): the places in view past `listed` rows, as the list's foot says
 * them. Under the cap the remainder is exact ("2,565"); past it the count is
 * a lower bound, so the remainder is too: "more than 9,500", never an
 * exact-looking number.
 */
export function inViewRemainderText(total: number, listed: number): string {
  if (total > IN_VIEW_COUNT_CAP) {
    return `more than ${grouped(Math.max(0, IN_VIEW_COUNT_CAP - listed))}`;
  }
  return grouped(Math.max(0, total - listed));
}

/**
 * W2-D3: the desktop list's foot once it holds every row it will (the
 * server's last page, or `IN_VIEW_LIST_CAP`): the places in view it does not
 * list, as `inViewRemainderText` says them, or null when it lists them all.
 */
export function inViewRestWords(total: number, listed: number): string | null {
  if (total <= listed) return null;
  const count = inViewRemainderText(total, listed);
  const capped = count.startsWith("more than");
  const places = !capped && total - listed === 1 ? "place" : "places";
  const words = `${count} ${capped ? "other" : "more"} ${places} in view. Zoom in to list them.`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * R-476: offline the count stays what it was online, so when the list kept
 * fewer rows than it says, the list's foot says how many it has. Null when
 * they agree.
 */
export function offlineRestWords(total: number, listed: number): string | null {
  if (total <= listed) return null;
  return `Offline, ${grouped(listed)} of ${inViewCountText(total)} are listed.`;
}
