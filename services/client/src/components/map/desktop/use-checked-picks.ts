"use client";

import { useEffect, useRef } from "react";
import { useClient } from "urql";
import { placeResultFromNode } from "../adapter";
import { PickedPlaceQuery } from "../queries";
import type { PlaceResult } from "../types";
import type { MapDesk } from "./map-desk";

const GONE: readonly string[] = ["NotFoundError", "ForbiddenError"];

/**
 * LB48: the picks a map comes back with are asked for once, so each has its
 * name and position as they are now, and a pick whose place is gone is
 * dropped. One that couldn't be asked for (offline) stands as it was kept.
 */
export function useCheckedPicks({
  picks,
  settlePicks,
}: Pick<MapDesk, "picks" | "settlePicks">): void {
  const client = useClient();
  const now = useRef(picks);
  now.current = picks;
  useEffect(() => {
    const ids = now.current;
    if (ids.length === 0) return;
    let live = true;
    const ask = async (id: string) => {
      const { data } = await client
        .query(PickedPlaceQuery, { id }, { requestPolicy: "network-only" })
        .toPromise();
      return { id, place: data?.place };
    };
    void Promise.all(ids.map(ask)).then((answers) => {
      if (!live) return;
      const found: PlaceResult[] = [];
      const gone: string[] = [];
      for (const { id, place } of answers) {
        if (place?.__typename === "Place")
          found.push(placeResultFromNode(place));
        else if (place && GONE.includes(place.__typename)) gone.push(id);
      }
      settlePicks(found, gone);
    });
    return () => {
      live = false;
    };
  }, [client, settlePicks]);
}
