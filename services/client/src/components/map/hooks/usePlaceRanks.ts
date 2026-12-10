"use client";

import { useMemo, useRef } from "react";
import { useQuery } from "urql";
import { type PlaceRank, placeRanks, rankIdBatches } from "../core/place-ranks";
import { MapPlaceRanksQuery } from "../queries";

const NONE: ReadonlyMap<string, PlaceRank> = new Map();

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
}): ReadonlyMap<string, PlaceRank> {
  const ids = useMemo(
    () => [...(rankIdBatches(placeIds)[0] ?? [])],
    [placeIds],
  );
  const [{ data }] = useQuery({
    query: MapPlaceRanksQuery,
    variables: { placeIds: ids, fromListId },
    pause: !active || ids.length === 0,
  });
  const answer = data?.myPlaceRanks;
  const last = useRef<ReadonlyMap<string, PlaceRank>>(NONE);
  const ranks = useMemo(() => {
    if (answer?.__typename !== "MapPlaceRankConnection") return null;
    return placeRanks(answer.edges.map((edge) => edge.node));
  }, [answer]);
  if (ranks !== null) last.current = ranks;
  return active ? last.current : NONE;
}
