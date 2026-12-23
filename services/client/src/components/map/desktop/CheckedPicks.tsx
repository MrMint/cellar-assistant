"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "urql";
import { placeResultFromNode } from "../adapter";
import { PickedPlaceQuery } from "../queries";
import { type MapDesk, useMapDesk } from "./map-desk";

const GONE: readonly string[] = ["NotFoundError", "ForbiddenError"];

/**
 * LB48: the picks a map comes back with are asked for once, so each has its
 * name and position as they are now, and a pick whose place is gone is
 * dropped. One that couldn't be asked for (offline) stands as it was kept.
 * Draws nothing.
 */
export function CheckedPicks() {
  const { picks, settlePicks } = useMapDesk();
  const now = useRef(picks);
  now.current = picks;
  const [asked, setAsked] = useState<{
    visit: number;
    ids: readonly string[];
  }>({ visit: 0, ids: [] });
  // An effect, so a map the router kept hidden asks again when it is back.
  useEffect(
    () => setAsked(({ visit }) => ({ visit: visit + 1, ids: now.current })),
    [],
  );
  return asked.ids.map((id) => (
    <CheckedPick
      key={`${asked.visit}-${id}`}
      id={id}
      settlePicks={settlePicks}
    />
  ));
}

function CheckedPick({
  id,
  settlePicks,
}: { id: string } & Pick<MapDesk, "settlePicks">) {
  const [{ data }] = useQuery({
    query: PickedPlaceQuery,
    variables: { id },
    requestPolicy: "network-only",
  });
  const place = data?.place;
  useEffect(() => {
    if (!place) return;
    if (place.__typename === "Place")
      settlePicks([placeResultFromNode(place)], []);
    else if (GONE.includes(place.__typename)) settlePicks([], [id]);
  }, [id, place, settlePicks]);
  return null;
}
