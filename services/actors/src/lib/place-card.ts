/**
 * MC-placecard: the viewer's half of the map's quick card — their lists, band
 * and rank for one place, and whether it is a favourite. `PlaceActor.card`
 * adds the place's own half from its aggregate.
 *
 * Read only. Every list read here is filtered to `created_by_id = viewer` in
 * SQL, so a list id the viewer does not own can never select a row: the
 * `fromListId` the caller names is only ever matched against the viewer's own
 * lists, in {@link pickPlaceCardRank}.
 */
import type { PlaceCardRank } from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";

/** One of the viewer's place lists that holds the place. */
export type PlaceCardListRow = {
  readonly id: string;
  readonly name: string;
  /** How many entries the list holds, this place included. */
  readonly size: number;
  /** The place's 1-based rank on the list: band desc, then position. */
  readonly rank: number;
  readonly band: number;
};

export type PlaceCardViewerFacts = {
  readonly lists: readonly PlaceCardListRow[];
  readonly isFavorite: boolean;
  readonly isVisited: boolean;
  readonly wantToTry: boolean;
};

/** A viewer with no row, or no viewer at all: nothing of theirs. */
export const NO_PLACE_CARD_VIEWER_FACTS: PlaceCardViewerFacts = {
  lists: [],
  isFavorite: false,
  isVisited: false,
  wantToTry: false,
};

/**
 * The viewer's place lists holding `placeId`, biggest first, then the most
 * recently updated (L32), then id so the order is total. A viewer holds a
 * handful of lists, so all of them come back and the pick is in code.
 */
export const loadPlaceCardViewerFacts = async (
  db: DbOrTx,
  placeId: string,
  viewerId: string,
): Promise<PlaceCardViewerFacts> => {
  const [lists, favorite] = await Promise.all([
    db.execute<{
      id: string;
      name: string;
      size: number;
      rank: number;
      band: number;
    }>(sql`
      select tl.id, tl.name, size.n as size, ranked.rank, ranked.band
      from public.tier_lists tl
      cross join lateral (
        select count(*)::int as n
        from public.tier_list_items c
        where c.tier_list_id = tl.id
      ) size
      join lateral (
        select r.rank, r.band
        from (
          select tli.place_id, tli.band,
                 row_number() over (
                   order by tli.band desc, tli.position asc, tli.id asc
                 )::int as rank
          from public.tier_list_items tli
          where tli.tier_list_id = tl.id
        ) r
        where r.place_id = ${placeId}::uuid
        order by r.rank
        limit 1
      ) ranked on true
      where tl.created_by_id = ${viewerId}::uuid
        and tl.list_type = 'place'
      order by size.n desc, tl.updated_at desc nulls last, tl.id asc
    `),
    db.execute<{
      is_favorite: boolean | null;
      is_visited: boolean | null;
      want_to_visit: boolean | null;
    }>(sql`
      select upi.is_favorite, upi.is_visited, upi.want_to_visit
      from public.user_place_interactions upi
      where upi.user_id = ${viewerId}::uuid
        and upi.place_id = ${placeId}::uuid
      limit 1
    `),
  ]);
  return {
    lists: lists.rows.map((row) => ({
      id: row.id,
      name: row.name,
      size: Number(row.size),
      rank: Number(row.rank),
      band: Number(row.band),
    })),
    isFavorite: favorite.rows[0]?.is_favorite === true,
    isVisited: favorite.rows[0]?.is_visited === true,
    wantToTry: favorite.rows[0]?.want_to_visit === true,
  };
};

export type PlaceCardRankPick = {
  readonly yourRank: PlaceCardRank | null;
  readonly myBand: number | null;
  readonly onListsCount: number;
};

/**
 * O-2 / L32. `lists` is in {@link loadPlaceCardViewerFacts}'s order. The rank
 * is on `fromListId` when it names one of `lists`, else on the first (the
 * biggest); `myBand` is that list's band when `fromListId` was honoured, else
 * the best band across every list (the map's rule).
 */
export const pickPlaceCardRank = (
  lists: readonly PlaceCardListRow[],
  fromListId: string | null | undefined,
): PlaceCardRankPick => {
  const from =
    fromListId === null || fromListId === undefined
      ? undefined
      : lists.find((list) => list.id === fromListId);
  const chosen = from ?? lists[0];
  const myBand =
    from !== undefined
      ? from.band
      : lists.length === 0
        ? null
        : Math.max(...lists.map((list) => list.band));
  return {
    yourRank:
      chosen === undefined
        ? null
        : {
            rank: chosen.rank,
            of: chosen.size,
            listId: chosen.id,
            listName: chosen.name,
          },
    myBand,
    onListsCount: lists.length,
  };
};
