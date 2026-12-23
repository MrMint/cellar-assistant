import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { Photo } from "@/components/app/parts/Photo";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { PressLink } from "@/components/home/PressLink";
import { ALL_BOTTLES_HREF } from "@/lib/links";
import { getNextPlaceholder } from "@/utilities";
import type { IndexCard, MosaicCell } from "./index-card";
import { formatCount } from "./model";

const CELLS = 4;

/**
 * The door's four pictures: the newest of each cellar in turn, a photo
 * before a bottle without one.
 */
export const doorCells = (
  cards: readonly Pick<IndexCard, "mosaic">[],
): MosaicCell[] => {
  const seen = new Set<string>();
  const inTurn: MosaicCell[] = [];
  const deepest = Math.max(0, ...cards.map((card) => card.mosaic.length));
  for (let at = 0; at < deepest; at++) {
    for (const card of cards) {
      const cell = card.mosaic[at];
      if (cell === undefined || seen.has(cell.key)) continue;
      seen.add(cell.key);
      inTurn.push(cell);
    }
  }
  return [
    ...inTurn.filter((cell) => cell.photoUrl !== null),
    ...inTurn.filter((cell) => cell.photoUrl === null),
  ].slice(0, CELLS);
};

/** "225 bottles · 34 open"; no "0 open" (D18). */
export const doorLine = (
  bottles: number,
  open: number,
  finished = false,
): string =>
  bottles === 0
    ? finished
      ? "No bottles left"
      : "No bottles yet"
    : [
        `${formatCount(bottles)} ${bottles === 1 ? "bottle" : "bottles"}`,
        open > 0 ? `${formatCount(open)} open` : null,
      ]
        .filter(Boolean)
        .join(" · ");

/** Cellars' way to every bottle at once (All-bottles `door-cellars`). */
export function AllBottlesRow({
  bottles,
  open,
  finished = false,
  cells,
}: {
  bottles: number;
  open: number;
  /** Some are finished (YB-8). */
  finished?: boolean;
  cells: readonly MosaicCell[];
}) {
  return (
    <PressLink
      href={ALL_BOTTLES_HREF}
      data-slot="cellars-all-bottles"
      className="flex min-h-[72px] items-center gap-3 rounded-lg bg-card px-3 py-2 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised [@media(hover:hover)]:hover:bg-raised"
    >
      <span
        aria-hidden
        className="grid size-[54px] shrink-0 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-sm"
      >
        {Array.from({ length: CELLS }, (_, at) => {
          const cell = cells[at];
          const Glyph =
            cell === undefined ? null : itemTypeTokens[cell.type].glyph;
          return (
            <span
              key={cell?.key ?? `well-${at}`}
              className="relative flex items-center justify-center overflow-hidden bg-raised"
            >
              {cell !== undefined && Glyph !== null && (
                <Photo
                  url={cell.photoUrl}
                  fallback={
                    <Glyph
                      strokeWidth={ICON_STROKE}
                      className="size-4 text-glyph"
                    />
                  }
                  sizes="26px"
                  placeholder={getNextPlaceholder(cell.photoPlaceholder)}
                  className="object-cover"
                />
              )}
            </span>
          );
        })}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-head text-ink">All bottles</span>
        <span className="t-cap tabular text-ink-2">
          {doorLine(bottles, open, finished)}
        </span>
      </span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-ink-3"
      />
    </PressLink>
  );
}
