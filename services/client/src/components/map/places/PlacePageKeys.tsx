"use client";

import { useMemo, useRef } from "react";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { copyLink } from "@/components/app/overlays/ShareSheet";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";

export type PlaceKeysOffered = {
  directions: boolean;
  wantToTry: boolean;
  /** False while the place is under review: its link opens for nobody else. */
  copyLink: boolean;
  /** Your own place, not yet shared. */
  edit: boolean;
};

/**
 * What the keys dialog lists for a place (Map-desktop § Keys: "D, V, W, H,
 * R, C, E"), leaving out what this place doesn't offer.
 */
export const placePageKeys = (offered: PlaceKeysOffered): KeyGroup => ({
  title: "On this place",
  rows: [
    ...(offered.directions ? [{ keys: "D", does: "Directions" }] : []),
    { keys: "V", does: "Visited" },
    ...(offered.wantToTry ? [{ keys: "W", does: "Want to try" }] : []),
    { keys: "H", does: "Favorite" },
    { keys: "R", does: "Add to a list" },
    ...(offered.copyLink ? [{ keys: "C", does: "Copy link" }] : []),
    ...(offered.edit ? [{ keys: "E", does: "Edit" }] : []),
  ],
});

/** Presses the place's own control for a key; false when it draws none. */
export const pressPlaceKey = (root: ParentNode, key: string): boolean => {
  const target = root.querySelector<HTMLElement>(`[data-place-key="${key}"]`);
  if (target === null) return false;
  target.click();
  return true;
};

/**
 * A place's keys (DESK-19), on its page and in the map's pane, from `md`.
 * D, V, W and H press the control the place draws; it looks for them beside
 * itself, since a hidden route can hold another place's page.
 */
export function PlacePageKeys({
  url,
  offered: { directions, wantToTry, copyLink: canCopy, edit },
  onAddToList,
  onEdit,
}: {
  url: string;
  offered: PlaceKeysOffered;
  onAddToList: () => void;
  onEdit: () => void;
}) {
  const here = useRef<HTMLSpanElement>(null);
  const desktop = useMediaQuery(breakpointUp("md"));
  const group = useMemo(
    () => placePageKeys({ directions, wantToTry, copyLink: canCopy, edit }),
    [directions, wantToTry, canCopy, edit],
  );
  usePageKeys(desktop ? group : null);
  const press = (key: string) => () => {
    const root = here.current?.parentElement;
    return desktop && root ? pressPlaceKey(root, key) : false;
  };
  const run = (offered: boolean, act: () => void) => () => {
    if (!desktop || !offered) return false;
    act();
  };
  useAppKey("d", press("d"));
  useAppKey("v", press("v"));
  useAppKey("w", press("w"));
  useAppKey("h", press("h"));
  useAppKey("r", run(true, onAddToList));
  useAppKey(
    "c",
    run(canCopy, () => void copyLink(url)),
  );
  useAppKey("e", run(edit, onEdit));
  return <span ref={here} hidden />;
}
