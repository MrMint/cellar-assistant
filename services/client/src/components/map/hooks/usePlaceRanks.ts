"use client";

import { useCallback, useMemo, useRef } from "react";
import { useQuery } from "urql";
import { useReread } from "@/hooks/useReread";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import {
  type PlaceRank,
  type PlaceRankRow,
  placeRanks,
  rankIdBatches,
} from "../core/place-ranks";

/**
 * A place's rank as the map holds it: the pins' rank, and when the place
 * joined the ranking list (F-5, `MapPlaceRank.addedAt`), ISO 8601, for the
 * pane's "Added Feb 23"; null when the server has none.
 */
export type MapRank = PlaceRank & { readonly addedAt: string | null };

/**
 * `myPlaceRanks` with the added date (F-118): the map's one ranks query,
 * whose one ask answers the pins, the rows and the pane. It replaced the
 * rank-only query `queries.ts` held (F-140).
 */
export const MapPlaceRanksAddedQuery = graphql(
  `
  query MapPlaceRanksAdded($placeIds: [ID!]!, $fromListId: ID) {
    myPlaceRanks(placeIds: $placeIds, fromListId: $fromListId) {
      __typename
      ... on MapPlaceRankConnection {
        edges {
          node {
            placeId
            rank
            band
            listId
            listName
            of
            addedAt
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The server's rows by place id, each with its added date (F-118). */
export function mapRanks(
  rows: readonly (PlaceRankRow & { readonly addedAt?: unknown })[],
): Map<string, MapRank> {
  const ranks = placeRanks(rows);
  const out = new Map<string, MapRank>();
  for (const row of rows) {
    const rank = ranks.get(row.placeId);
    if (rank === undefined) continue;
    const added =
      typeof row.addedAt === "string" && !Number.isNaN(Date.parse(row.addedAt))
        ? row.addedAt
        : null;
    out.set(row.placeId, { ...rank, addedAt: added });
  }
  return out;
}

/**
 * When `placeId` joined the list the map was opened from (`listId`): the
 * pane's "Added" date, only on that list's map and only for its own list.
 */
export function addedOnList(
  ranks: ReadonlyMap<string, MapRank>,
  placeId: string | null | undefined,
  listId: string | null,
): string | undefined {
  if (listId === null || placeId == null) return undefined;
  const rank = ranks.get(placeId);
  if (rank === undefined || rank.listId !== listId) return undefined;
  return rank.addedAt ?? undefined;
}

const NONE: ReadonlyMap<string, MapRank> = new Map();

/**
 * The viewer's rank for each of `placeIds` (PLC-3, H5-24), by place id, on
 * the rule the pins are drawn with (`core/place-ranks.ts`): `fromListId` is a
 * list link or a one-list filter. Only the viewer's own place lists count, as
 * the tiles count them: someone else's list never ranks a place.
 *
 * H5-90 / F-148: asks the server about the places shown (`myPlaceRanks`), so
 * a place deep in a long list, or on the 41st list, is ranked like any
 * other. One call: the places shown are one `mapBrowse` page (at most
 * `MAP_PAGE_SIZE`, 100) or a search's results (50), inside the field's 200;
 * the ids are sorted so the same places ask the same question. Ranks already
 * known stay up while the next ask runs.
 */
export function usePlaceRanks({
  placeIds,
  fromListId,
  active,
}: {
  placeIds: readonly string[];
  fromListId: string | null;
  active: boolean;
}): {
  readonly ranks: ReadonlyMap<string, MapRank>;
  /** Ask again: a list write changed a rank (MAP-4). */
  readonly refetch: () => void;
} {
  const ids = useMemo(
    () => [...(rankIdBatches(placeIds)[0] ?? [])],
    [placeIds],
  );
  const [{ data }] = useQuery({
    query: MapPlaceRanksAddedQuery,
    variables: { placeIds: ids, fromListId },
    pause: !active || ids.length === 0,
  });
  const reread = useReread(MapPlaceRanksAddedQuery, {
    placeIds: ids,
    fromListId,
  });
  const answer = data?.myPlaceRanks;
  const last = useRef<ReadonlyMap<string, MapRank>>(NONE);
  const ranks = useMemo(() => {
    if (answer?.__typename !== "MapPlaceRankConnection") return null;
    return mapRanks(answer.edges.map((edge) => edge.node));
  }, [answer]);
  if (ranks !== null) last.current = ranks;
  const asking = active && ids.length > 0;
  const refetch = useCallback(() => {
    if (asking) void reread();
  }, [asking, reread]);
  return { ranks: active ? last.current : NONE, refetch };
}
