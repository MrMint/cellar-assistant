"use client";

import { Suspense } from "react";
import { PlaceDetails } from "./PlaceDetails";
import { PlaceDetailsShell } from "./PlaceDetailsShell";

export type PlacePaneProps = {
  placeId: string;
  /** The viewer's rank for it changed: the map around the pane reads again. */
  onRankChanged?: () => void;
};

/**
 * A place's body inside the desktop pane (MC-panes, L32): the place page's
 * own sections in one column at pane width, with no bar of its own (the
 * pane has its chrome). P1 mounts it in F2a's `DesktopPane`.
 */
export function PlacePane({ placeId, onRankChanged }: PlacePaneProps) {
  return (
    <div data-testid="place-pane">
      <Suspense fallback={<PlaceDetailsShell />}>
        <PlaceDetails
          placeId={placeId}
          variant="pane"
          onRankChanged={onRankChanged}
        />
      </Suspense>
    </div>
  );
}
