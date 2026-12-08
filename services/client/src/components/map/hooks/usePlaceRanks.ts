"use client";

import { useEffect, useMemo, useState } from "react";
import { useClient } from "urql";
import {
  type PlaceRank,
  type PlaceRankRow,
  placeRanks,
  rankIdBatches,
} from "../core/place-ranks";
import { MapPlaceRanksQuery } from "../queries";

const NONE: ReadonlyMap<string, PlaceRank> = new Map();

/**
 * The viewer's rank for each of `placeIds` (PLC-3, H5-24), by place id, on
 * the rule the pins are drawn with (`core/place-ranks.ts`): `fromListId` is a
 * list link or a one-list filter. Only the viewer's own place lists count, as
 * the tiles count them: someone else's list never ranks a place.
 *
 * H5-90 / F-148: asks the server about the places shown (`myPlaceRanks`, in
 * calls of 200), so a place deep in a long list, or on the 41st list, is
 * ranked like any other. Ranks already known stay up while the next ask runs.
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
  const client = useClient();
  const batches = useMemo(() => rankIdBatches(placeIds), [placeIds]);
  // One key per set of ids, so a re-render with the same places asks nothing.
  const key = useMemo(
    () => JSON.stringify([fromListId, batches]),
    [fromListId, batches],
  );
  const [ranks, setRanks] = useState<{
    key: string;
    ranks: ReadonlyMap<string, PlaceRank>;
  }>({ key: "", ranks: NONE });

  useEffect(() => {
    if (!active || batches.length === 0) return;
    let current = true;
    void Promise.all(
      batches.map((ids) =>
        client
          .query(MapPlaceRanksQuery, {
            placeIds: [...ids],
            fromListId,
          })
          .toPromise(),
      ),
    ).then((results) => {
      if (!current) return;
      const rows: PlaceRankRow[] = results.flatMap((result) => {
        const answer = result.data?.myPlaceRanks;
        return answer?.__typename === "MapPlaceRankConnection"
          ? answer.edges.map((edge) => edge.node)
          : [];
      });
      setRanks({ key, ranks: placeRanks(rows) });
    });
    return () => {
      current = false;
    };
  }, [client, key, batches, fromListId, active]);

  return active ? ranks.ranks : NONE;
}
