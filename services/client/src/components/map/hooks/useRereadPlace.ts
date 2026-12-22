"use client";

import { useCallback } from "react";
import { useQuery } from "urql";
import { PlaceListOwnersQuery } from "../places/own-list-entries";
import { PLACE_TIER_LIST_ENTRIES_PAGE_SIZE, PlaceCardQuery } from "../queries";

/**
 * MAP-4: what a change to the viewer's lists changes about a place, read
 * again: its card (the rank) and which of its entries are the viewer's. The
 * cache can't know a list write moved them. The page's own read is its
 * caller's to repeat.
 */
export function useRereadPlace(
  placeId: string,
  fromListId: string | null,
): () => void {
  // Paused: each asks only when a change calls for it.
  const [, rereadCard] = useQuery({
    query: PlaceCardQuery,
    variables: { id: placeId, fromListId },
    pause: true,
  });
  const [, rereadOwners] = useQuery({
    query: PlaceListOwnersQuery,
    variables: {
      id: placeId,
      tierListEntries: PLACE_TIER_LIST_ENTRIES_PAGE_SIZE,
    },
    pause: true,
  });
  return useCallback(() => {
    rereadCard({ requestPolicy: "network-only" });
    rereadOwners({ requestPolicy: "network-only" });
  }, [rereadCard, rereadOwners]);
}
