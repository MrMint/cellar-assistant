import type { Band } from "@/components/app/parts/Rank";

/**
 * The viewer's rank for each place on the map's rows (PLC-3, H5-24): the rank
 * tile's number and the band word the row leads its meta with.
 *
 * The same rule the tiles draw the pins with (`services/actors/src/lib/
 * map-tiles.ts` `ranksSql`, O-2 / L32), so a row never disagrees with its pin:
 * the rank is on the list the viewer came from (`fromListId`: a list link, or
 * a one-list filter) when that list holds the place, else on the biggest of
 * their place lists that does (most entries, then the most recently updated).
 * The band is that list's band when it is the list they came from, else the
 * best band across every list of theirs holding the place.
 */

/** One place list, its entries in rank order (band desc, then position). */
export type RankList = {
  readonly id: string;
  readonly name: string;
  readonly itemCount: number;
  /** ISO time; the tie-break between two lists of one size. */
  readonly updatedAt: string;
  readonly entries: readonly { placeId: string; band: number }[];
};

export type PlaceRank = {
  readonly rank: number;
  readonly band: Band | null;
  readonly listId: string;
  readonly listName: string;
  /** How many entries the list holds: "of 113". */
  readonly of: number;
};

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

export function placeRanks(
  lists: readonly RankList[],
  fromListId: string | null,
): Map<string, PlaceRank> {
  const best = new Map<string, number>();
  for (const list of lists) {
    for (const entry of list.entries) {
      best.set(
        entry.placeId,
        Math.max(best.get(entry.placeId) ?? 0, entry.band),
      );
    }
  }
  const order = [...lists].sort((a, b) => {
    const fromA = a.id === fromListId ? 1 : 0;
    const fromB = b.id === fromListId ? 1 : 0;
    if (fromA !== fromB) return fromB - fromA;
    if (a.itemCount !== b.itemCount) return b.itemCount - a.itemCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  const ranks = new Map<string, PlaceRank>();
  for (const list of order) {
    const isFrom = list.id === fromListId;
    list.entries.forEach((entry, index) => {
      if (ranks.has(entry.placeId)) return;
      ranks.set(entry.placeId, {
        rank: index + 1,
        band: asBand(isFrom ? entry.band : (best.get(entry.placeId) ?? 0)),
        listId: list.id,
        listName: list.name,
        of: Math.max(list.itemCount, list.entries.length),
      });
    });
  }
  return ranks;
}

/**
 * The list the ranks are read from, as the tiles read it: a list link, or a
 * filter of exactly one list; none for several.
 */
export function rankFromListId(tierListIds: readonly string[]): string | null {
  return tierListIds.length === 1 ? (tierListIds[0] ?? null) : null;
}
