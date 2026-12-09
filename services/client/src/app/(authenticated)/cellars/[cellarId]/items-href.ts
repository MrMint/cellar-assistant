/**
 * Where `/cellars/<id>` sends you: the cellar home at `/items`, with the
 * query you came with (RV2-7 / F-197) — `?view=rows` from a link or a board
 * step must still open rows, not tiles.
 */
export const cellarItemsHref = (
  cellarId: string,
  searchParams: Record<string, string | string[] | undefined>,
): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) {
      query.append(key, one);
    }
  }
  const search = query.toString();
  return `/cellars/${encodeURIComponent(cellarId)}/items${search ? `?${search}` : ""}`;
};
