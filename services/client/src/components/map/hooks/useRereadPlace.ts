"use client";

import { useCallback } from "react";
import { useClient } from "urql";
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
  const client = useClient();
  return useCallback(() => {
    const options = { requestPolicy: "network-only" } as const;
    void client
      .query(PlaceCardQuery, { id: placeId, fromListId }, options)
      .toPromise();
    void client
      .query(
        PlaceListOwnersQuery,
        { id: placeId, tierListEntries: PLACE_TIER_LIST_ENTRIES_PAGE_SIZE },
        options,
      )
      .toPromise();
  }, [client, placeId, fromListId]);
}
