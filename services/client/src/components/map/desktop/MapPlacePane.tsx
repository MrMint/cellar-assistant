"use client";

import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Expand,
  ICON_STROKE,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { Timestamp } from "@/components/common/Timestamp";
import { Button } from "@/components/ui/button";
import { distance, tween } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { placePageHref } from "../hooks/map-url";
import { PlacePane } from "../places/PlacePane";
import type { PlaceResult } from "../types";
import { positionIn, useMapDesk } from "./map-desk";
import { PaneMoreHost } from "./pane-more";

/** Where the pane sits in its list: "3 of 14". */
export type PanePosition = { index: number; total: number };

/**
 * MC-placepane: the shared place pane's props (Q-44, L12). The map mounts
 * it (mapb's renderer) and Lists imports it (lista); mapb fills `children`.
 */
export type MapPlacePaneProps = {
  /** The place shown. Give `place` when you hold it (its name labels the pane). */
  placeId?: string;
  place?: PlaceResult;
  /** Shown; false hides it (the renderer keeps it mounted). Default true. */
  open?: boolean;
  /** FR-16: the list it was opened from, carried to its page. */
  fromListId?: string | null;
  /**
   * "3 of 14". Without it, the map panel's order (`map-desk`) answers when
   * the place is in it.
   */
  position?: PanePosition;
  /** The order the position counts in ("By rank"); else "in view". */
  sortLabel?: string;
  /** When it was added to `fromListId` ("Added Feb 23"), ISO 8601. */
  addedAt?: string;
  /**
   * The previous and next place. Without them, the map panel's J and K
   * (`map-desk`'s stepper) when the place is in its order.
   */
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
  /** @deprecated "Open the page" is a link to `/places/<id>` (FR-14). */
  onExpand?: () => void;
  /** The "…" menu's trigger (Edit, Report, Delete). */
  more?: ReactNode;
  /** The place's rank changed: the map's rows and pins read again (MAP-4). */
  onRankChanged?: () => void;
  /** The pane's content (mapb); `PlacePane` by default. */
  children?: ReactNode;
  className?: string;
};

/** "3 of 14 in view", "3 of 113 · By rank". */
export function positionWords(
  position: PanePosition,
  sortLabel?: string,
): string {
  const at = `${position.index} of ${position.total}`;
  return sortLabel ? `${at} · ${sortLabel}` : `${at} in view`;
}

/**
 * The shared place pane (MC-placepane; Map-desktop `place`): 440 wide over
 * the map's left edge, beside the panel. Its head is Previous and Next (K,
 * J), where it sits ("3 of 14 in view", announced), Open the page (O), the
 * "…" menu and Close (Esc); the place follows. It is an overlay layer, so
 * the first Esc closes it, and focus goes back to the row it opened from.
 */
export function MapPlacePane({
  placeId: placeIdProp,
  place,
  open = true,
  fromListId = null,
  position: positionProp,
  sortLabel,
  addedAt,
  onPrevious,
  onNext,
  onClose,
  more,
  onRankChanged,
  children,
  className,
}: MapPlacePaneProps) {
  const reducedMotion = useReducedMotion() ?? false;
  const desk = useMapDesk();
  const placeId = placeIdProp ?? place?.id ?? "";
  const [moreHost, setMoreHost] = useState<HTMLElement | null>(null);
  useOverlayLayer(open, onClose, { escape: true });

  // F-194: focus goes back to what opened the pane, whether the pane is
  // hidden (`open` false) or unmounted (the map's pane goes as its
  // selection clears, so the hide never runs): the cleanup answers both.
  // A step to the next place keeps the pane open and the opener with it.
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    const opener =
      active instanceof HTMLElement && active !== document.body ? active : null;
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || placeId === "") return null;

  // The panel's order answers what the caller does not.
  const inPanel = positionIn(desk.order, placeId);
  const position = positionProp ?? inPanel ?? undefined;
  const stepper = positionProp === undefined && inPanel ? desk.stepper : null;
  const previous =
    stepper && inPanel
      ? inPanel.index > 1
        ? stepper.previous
        : undefined
      : onPrevious;
  const next =
    stepper && inPanel
      ? inPanel.index < inPanel.total
        ? stepper.next
        : undefined
      : onNext;
  const added = addedAt !== undefined && !Number.isNaN(Date.parse(addedAt));

  return (
    <div
      data-slot="map-place-pane"
      className="absolute inset-y-0 left-0 z-[14] flex max-w-full"
    >
      <motion.section
        id="place-pane"
        aria-label={place?.name || "Place"}
        initial={
          reducedMotion ? { opacity: 0 } : { opacity: 0, x: -distance.list * 3 }
        }
        animate={{ opacity: 1, x: 0 }}
        transition={tween("short", "enter")}
        className={cn(
          "flex h-full w-110 max-w-full shrink-0 flex-col overflow-y-auto border-edge border-r bg-surface-1 text-ink shadow-md",
          className,
        )}
      >
        <header className="sticky top-0 z-10 flex min-h-15 shrink-0 items-center gap-1 bg-surface-1 px-2">
          <IconButton
            variant="outline"
            aria-label="Previous place"
            aria-keyshortcuts="K"
            disabled={previous === undefined}
            onClick={previous}
          >
            <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
          </IconButton>
          <IconButton
            variant="outline"
            aria-label="Next place"
            aria-keyshortcuts="J"
            disabled={next === undefined}
            onClick={next}
          >
            <ChevronRight aria-hidden strokeWidth={ICON_STROKE} />
          </IconButton>
          <p
            aria-live="polite"
            className="t-cap tabular m-0 min-w-0 flex-1 truncate px-1 text-ink-2"
          >
            {position !== undefined ? positionWords(position, sortLabel) : ""}
            {added && (
              <span className="text-ink-3">
                {position !== undefined ? " · " : ""}Added{" "}
                <Timestamp iso={addedAt} precision="date" />
              </span>
            )}
          </p>
          {/* F-246: Open the page says so, not a glyph alone. */}
          <Button asChild variant="outline" size="sm" aria-keyshortcuts="O">
            <Link
              href={placePageHref(placeId, fromListId)}
              data-slot="place-pane-open"
            >
              <Expand aria-hidden strokeWidth={ICON_STROKE} />
              Open page
            </Link>
          </Button>
          {/* F-246: the "…" menu. A caller's own, else the slot the place's
              body fills with its menu (`PaneMoreSlot`). */}
          {more ?? <span data-slot="place-pane-more" ref={setMoreHost} />}
          <IconButton
            aria-label="Close"
            aria-keyshortcuts="Escape"
            onClick={onClose}
          >
            <Close aria-hidden strokeWidth={ICON_STROKE} />
          </IconButton>
        </header>
        <div className="flex flex-col gap-3 px-5 pb-5">
          <PaneMoreHost.Provider value={more === undefined ? moreHost : null}>
            {children ?? (
              <PlacePane
                key={placeId}
                placeId={placeId}
                onRankChanged={onRankChanged}
              />
            )}
          </PaneMoreHost.Provider>
        </div>
      </motion.section>
    </div>
  );
}
