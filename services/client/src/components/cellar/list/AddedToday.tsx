"use client";

import { CELLARS_SECTION_HEAD } from "./index-card";
import type { ListView as View } from "./ListBody";
import { ListRow, ListTile } from "./ListTile";
import { bottleTotal, type ListBottle } from "./model";

/**
 * "Added today" (Add-bottle `landed`; ADD-67, RSH-3): a rail of 160 tiles
 * badged "New" over the shelf, so a fresh add lands somewhere visible.
 */
export function AddedToday({
  bottles,
  view = "tiles",
  onPeek,
  onOpen,
}: {
  bottles: readonly ListBottle[];
  /** Under Rows it is rows too (V3-23). */
  view?: View;
  onPeek: (key: string) => void;
  onOpen?: (key: string) => void;
}) {
  return (
    <section
      aria-label="Added today"
      data-slot="cellar-added-today"
      className="flex flex-col gap-3"
    >
      <h2 className="m-0 flex min-h-11 items-center gap-2">
        <span className={CELLARS_SECTION_HEAD}>Added today</span>
        <span className="t-cap tabular text-ink-3">{bottleTotal(bottles)}</span>
      </h2>
      {view === "rows" ? (
        <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md bg-card">
          {bottles.map((bottle) => (
            <ListRow
              key={bottle.key}
              bottle={bottle}
              anchor={false}
              onPeek={onPeek}
              onOpen={onOpen}
              selected={null}
            />
          ))}
        </div>
      ) : (
        <div className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-1">
          {bottles.map((bottle) => (
            // F-130 (W2-13): a grid column's width (half the shelf less half
            // the grid's 16 gap), so the rail's edges line up with the grid's.
            <div
              key={bottle.key}
              data-slot="cellar-added-today-tile"
              className="w-[calc(50%-0.5rem)] shrink-0 snap-start md:w-46"
            >
              <ListTile
                bottle={{ ...bottle, note: null }}
                badge={bottle.open ? undefined : "New"}
                anchor={false}
                onPeek={onPeek}
                onOpen={onOpen}
                selected={null}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
