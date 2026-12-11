"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Expand, ICON_STROKE } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { OwnPoint, TownChip } from "../core/own-places";
import {
  MINE_DISC_PX,
  MINE_EDGE_PX,
  MINE_GAP_PX,
  MINE_RING_PX,
} from "../maplibre/mark-size";

type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};
type Point = { readonly x: number; readonly y: number };

/** W2-D7: how far one of your places' pins reaches from its point, in px. */
export const MINE_REACH_PX =
  MINE_DISC_PX / 2 + MINE_GAP_PX + MINE_RING_PX + MINE_EDGE_PX;

/**
 * W2-D7: the town chips that would cover one of your places, by town. A
 * chip is covering when a place of yours, drawn `reach` px round its point,
 * meets the chip's box. Boxes and points are in the map's own pixels.
 */
export function coveringTowns(
  chips: readonly { readonly town: string; readonly box: Box }[],
  points: readonly Point[],
  reach = MINE_REACH_PX,
): ReadonlySet<string> {
  const covering = new Set<string>();
  for (const { town, box } of chips) {
    const hides = points.some(
      ({ x, y }) =>
        x + reach > box.left &&
        x - reach < box.right &&
        y + reach > box.top &&
        y - reach < box.bottom,
    );
    if (hides) covering.add(town);
  }
  return covering;
}

const NONE: ReadonlySet<string> = new Set();
const NO_POINTS: readonly OwnPoint[] = [];

/**
 * F-182 (FR-16, Map-desktop `places` and every list step): the row of town
 * chips along the map's top edge, where the board draws it (`.m-towns`,
 * 12 in from the map's edges). It replaced the edge arrows: their job, how
 * many of yours lie past the frame, is the chips' counts now. A town you can
 * see part of says how many more it holds and its chip fits them all; any
 * other town's arrow points its way and the chip moves the map there.
 *
 * The chips are the phone's model (`townChips` in `core/own-places`, the one
 * chip model both sizes share); this is the desktop's drawing of them. Each
 * chip is a button outlined in edge-2 (3:1, H-17) with a 2 px paper rim
 * outside it so the outline holds over any paint (A74). Nothing when no
 * place of yours lies beyond the view.
 *
 * F-247: while the place pane is open it covers the map's first 440, so the
 * row starts 12 past it, in the part of the map still in sight.
 *
 * One row, like the phone's (`TownChips`, mapperf P5): wrapped, the row
 * ran to six lines over the map at 1440 × 900. It scrolls sideways under
 * the filter row's edge fade (`PlaceFilters`), so a chip past the map's
 * right edge shows as fading out rather than cut (F-272), and a chip
 * reached by Tab scrolls into view. The gaps between chips, and the fade's
 * own run-out, pass drags through to the map.
 *
 * W2-D7 (F-20): chrome never hides your places. A chip over one of yours
 * goes see-through and lets the tap through, so the place under it shows
 * and opens; it comes back once the map moves the place clear.
 */
export function EdgeCounts({
  towns,
  onShowPoints,
  paneOpen = false,
  own = NO_POINTS,
  project = null,
  viewKey,
}: {
  towns: readonly TownChip[];
  onShowPoints: (points: readonly OwnPoint[]) => void;
  /** The place pane covers the map's left edge (F-247). */
  paneOpen?: boolean;
  /** W2-D7: your places in view, and where the map draws a point. */
  own?: readonly OwnPoint[];
  project?: ((lngLat: [number, number]) => Point) | null;
  /** Changes when the map settles somewhere new. */
  viewKey?: unknown;
}) {
  const row = useRef<HTMLFieldSetElement | null>(null);
  const [covering, setCovering] = useState<ReadonlySet<string>>(NONE);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chips' boxes move with `towns` and `paneOpen`, and the places' points with the view; each is a reason to measure again.
  useLayoutEffect(() => {
    void viewKey;
    const field = row.current;
    const host = field?.parentElement;
    if (!field || !host || !project || own.length === 0) {
      setCovering(NONE);
      return;
    }
    const origin = host.getBoundingClientRect();
    const chips = Array.from(
      field.querySelectorAll<HTMLElement>('[data-slot="map-town"]'),
    ).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        town: el.dataset.town ?? "",
        box: {
          left: r.left - origin.left,
          top: r.top - origin.top,
          right: r.right - origin.left,
          bottom: r.bottom - origin.top,
        },
      };
    });
    const next = coveringTowns(
      chips,
      own.map((p) => project([p.lng, p.lat])),
    );
    setCovering((now) =>
      now.size === next.size && Array.from(next).every((t) => now.has(t))
        ? now
        : next,
    );
  }, [towns, own, project, viewKey, paneOpen]);
  if (towns.length === 0) return null;
  return (
    <fieldset
      ref={row}
      data-slot="map-towns"
      aria-label="Places beyond this view"
      className={cn(
        "pointer-events-none absolute top-3 right-3 z-[12] m-0 flex min-w-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain border-0 p-1 pr-8 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)] [&::-webkit-scrollbar]:hidden",
        paneOpen ? "left-113" : "left-3",
      )}
    >
      {towns.map((chip) => (
        <button
          key={chip.town}
          type="button"
          data-slot="map-town"
          data-fit={chip.fit || undefined}
          data-town={chip.town}
          data-covering={covering.has(chip.town) || undefined}
          aria-label={chip.aria}
          onClick={() => {
            feedback("tick");
            onShowPoints(chip.points);
          }}
          className={cn(
            "pointer-events-auto flex h-11 flex-none items-center gap-1.5 rounded-md border border-edge-2 bg-surface-1/90 pr-3 pl-2.5 text-ink shadow-md outline-none ring-2 ring-background backdrop-blur active:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink",
            // W2-D7: see-through, and the tap goes to the place under it.
            covering.has(chip.town) && "pointer-events-none opacity-30",
          )}
        >
          {chip.fit ? (
            <Expand
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-ink-2"
            />
          ) : (
            <ArrowUp
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-ink-2"
              style={{ transform: `rotate(${chip.turn}deg)` }}
            />
          )}
          <span className="t-cap whitespace-nowrap">{chip.town}</span>
          <span className="t-cap tabular text-ink-2">{chip.label}</span>
        </button>
      ))}
    </fieldset>
  );
}
