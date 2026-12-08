"use client";

import { useMemo } from "react";
import { useQuery } from "urql";
import { type PlaceRank, placeRanks, type RankList } from "../core/place-ranks";
import { MapPlaceRanksQuery } from "../queries";

/**
 * The viewer's rank for each place (PLC-3, H5-24), by place id, on the rule
 * the pins are drawn with (`core/place-ranks.ts`): `fromListId` is a list
 * link or a one-list filter. Only the viewer's own place lists count, as the
 * tiles count them: someone else's list never ranks a place. One read
 * (`MapPlaceRanksQuery`): each list's first 200 entries.
 */
export function usePlaceRanks({
  fromListId,
  active,
}: {
  fromListId: string | null;
  active: boolean;
}): ReadonlyMap<string, PlaceRank> {
  const [{ data }] = useQuery({
    query: MapPlaceRanksQuery,
    pause: !active,
  });
  const lists = useMemo((): RankList[] => {
    const connection = data?.myTierLists;
    if (connection?.__typename !== "TierListConnection") return [];
    const viewerId = data?.me?.id ?? null;
    return connection.edges.flatMap(({ node }) =>
      node.listType === "place" && node.createdById === viewerId
        ? [
            {
              id: node.id,
              name: node.name,
              itemCount: node.itemCount,
              updatedAt: String(node.contentUpdatedAt ?? ""),
              entries: [...node.first.edges, ...node.second.edges].flatMap(
                (edge) =>
                  edge.node.place
                    ? [{ placeId: edge.node.place.id, band: edge.node.band }]
                    : [],
              ),
            },
          ]
        : [],
    );
  }, [data]);
  return useMemo(() => placeRanks(lists, fromListId), [lists, fromListId]);
}
