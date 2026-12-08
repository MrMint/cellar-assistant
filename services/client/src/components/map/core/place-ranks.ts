import type { Band } from "@/components/app/parts/Rank";

/**
 * The viewer's rank for each place on the map's rows (PLC-3, H5-24): the rank
 * tile's number and the band word the row leads its meta with.
 *
 * The server answers it (`myPlaceRanks`, `MapActor.ranks`) through the very
 * SQL the tiles draw the pins with (`services/actors/src/lib/map-tiles.ts`
 * `ranksSql`, O-2 / L32), so a row never disagrees with its pin: the rank is
 * on the list the viewer came from (`fromListId`: a list link, or a one-list
 * filter) when that list holds the place, else on the biggest of their place
 * lists that does (most entries, then the most recently updated). The band is
 * that list's band when it is the list they came from, else the best band
 * across every list of theirs holding the place.
 *
 * H5-90 / F-148: it used to be worked out here from the viewer's first 40
 * lists' first 200 entries, so a place past either cap had no rank. The
 * server reads only the ids asked, with no cap on lists or entries.
 */

export type PlaceRank = {
  readonly rank: number;
  readonly band: Band | null;
  readonly listId: string;
  readonly listName: string;
  /** How many entries the list holds: "of 113". */
  readonly of: number;
};

/** One `myPlaceRanks` row, as the server sends it. */
export type PlaceRankRow = {
  readonly placeId: string;
  readonly rank: number;
  readonly band: number;
  readonly listId: string;
  readonly listName: string;
  readonly of: number;
};

/** How many ids one `myPlaceRanks` call may ask (`MAP_RANKS_MAX_IDS`). */
export const RANK_IDS_PER_CALL = 200;

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

/** The server's rows by place id; a band outside 1–5 is no band. */
export function placeRanks(
  rows: readonly PlaceRankRow[],
): Map<string, PlaceRank> {
  const ranks = new Map<string, PlaceRank>();
  for (const row of rows) {
    ranks.set(row.placeId, {
      rank: row.rank,
      band: asBand(row.band),
      listId: row.listId,
      listName: row.listName,
      of: row.of,
    });
  }
  return ranks;
}

/**
 * The ids to ask about, unique and sorted (so the same places are the same
 * request whatever order the map lists them in), in calls of at most
 * {@link RANK_IDS_PER_CALL}.
 */
export function rankIdBatches(
  placeIds: readonly string[],
): readonly (readonly string[])[] {
  const ids = Array.from(new Set(placeIds)).sort();
  const batches: string[][] = [];
  for (let at = 0; at < ids.length; at += RANK_IDS_PER_CALL) {
    batches.push(ids.slice(at, at + RANK_IDS_PER_CALL));
  }
  return batches;
}

/**
 * The list the ranks are read from, as the tiles read it: a list link, or a
 * filter of exactly one list; none for several.
 */
export function rankFromListId(tierListIds: readonly string[]): string | null {
  return tierListIds.length === 1 ? (tierListIds[0] ?? null) : null;
}
