import Image from "next/image";
import { Cellar } from "@/components/app/icons";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { UserAvatar } from "@/components/app/UserAvatar";
import { feedback } from "@/lib/feedback";
import { getNextPlaceholder } from "@/utilities";
import { CellarAccess } from "./CellarAccess";
import {
  cardCountLine,
  cardKindsLine,
  type IndexCard,
  type MosaicCell,
  sharedWithLabel,
} from "./index-card";

const MOSAIC_CELLS = 4;

/**
 * The card's picture strip (Cellars-Shelves: 184 px, four portrait cells,
 * no chips): the four newest bottles, each its photo or its label plate; a
 * cellar with fewer shows bare wells. An empty cellar's card is one quiet
 * well with the cellar glyph in a disc, never four skeleton cells (L3-16,
 * CEL-11, STATES-4).
 */
function Mosaic({
  cells,
  empty,
}: {
  cells: readonly MosaicCell[];
  empty: boolean;
}) {
  if (empty) {
    return (
      <div
        aria-hidden
        data-slot="cellar-card-mosaic"
        data-empty=""
        className="flex h-[184px] items-center justify-center bg-card md:h-[132px]"
      >
        <span className="flex size-24 items-center justify-center rounded-full bg-background text-glyph">
          <Cellar strokeWidth={1.5} className="size-12" />
        </span>
      </div>
    );
  }
  const squares = Array.from(
    { length: MOSAIC_CELLS },
    (_, i) => cells[i] ?? null,
  );
  return (
    <div
      aria-hidden
      data-slot="cellar-card-mosaic"
      className="grid h-[184px] grid-cols-4 gap-0.5 bg-card md:h-[132px]"
    >
      {squares.map((cell, i) =>
        cell === null ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: empty wells have no identity
          <div key={`well-${i}`} className="bg-raised" />
        ) : (
          <div key={cell.key} className="relative overflow-hidden bg-raised">
            {cell.photoUrl ? (
              <Image
                src={cell.photoUrl}
                alt=""
                fill
                sizes="(min-width: 900px) 100px, 25vw"
                placeholder={getNextPlaceholder(cell.photoPlaceholder)}
                className="object-cover transition-transform duration-(--ca-dur-short) ease-standard group-hover/card:scale-103 motion-reduce:group-hover/card:scale-100"
              />
            ) : (
              <LabelPlate
                type={cell.type}
                plate={cell.plate ?? { name: cell.name }}
                className="absolute inset-0"
              />
            )}
          </div>
        ),
      )}
    </div>
  );
}

/**
 * A card of the cellars index (Cellars-Shelves card, RA-17): the picture
 * strip, the name (the card's link, two lines at most, CELLAR-38), then the
 * count, "27 bottles · 5 open" (D18),
 * after whose it is on a friend's card or who keeps it with you on a shared
 * one; the kinds, "3 beers · 21 wines", or "Wine" for one kind; then who can
 * look and where it is (CELLAR-21). No
 * outline (containers lose theirs) and no Edit: Edit lives on the shelf
 * (CEL-5, DSA-64). The whole card is the one door to the shelf.
 *
 * From `md` (Cellars-desktop `index`, `index-hover`): four to a row, the
 * strip 132 high, the name at 22; under the pointer the card fills `sel`
 * with the `dash` ring and its photos grow to 1.03.
 */
export function CellarIndexCard({ card }: { card: IndexCard }) {
  const empty = card.bottles === 0;
  const shared = sharedWithLabel(card.sharedWith);
  const count = cardCountLine(card);
  return (
    <article
      data-slot="cellar-card"
      aria-label={card.name}
      className="group/card relative flex flex-col overflow-hidden rounded-lg bg-card transition-transform hover:bg-sel hover:outline hover:outline-dash duration-(--ca-dur-micro) ease-standard has-[a:active]:scale-97 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-act-ink has-[a:focus-visible]:outline-offset-2 motion-reduce:has-[a:active]:scale-100"
    >
      <Mosaic cells={card.mosaic} empty={empty} />
      <div className="flex flex-col gap-1 px-4 pt-3.5 pb-4 [article:has(a:active)_&]:bg-raised">
        <Link
          overlay
          underline="none"
          href={`/cellars/${card.id}/items`}
          onClick={() => feedback("press")}
          className="t-title line-clamp-2 min-w-0 font-light tracking-[-0.015em] text-ink outline-none md:t-section"
        >
          {card.name}
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          {/* A friend's card: one 32 px avatar spanning both lines. */}
          {card.owner !== null && (
            <UserAvatar
              avatarUrl={card.owner.avatarUrl ?? ""}
              displayName={card.owner.name}
              size="sm"
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-px">
            <p
              data-slot="cellar-card-count"
              className="t-cap tabular m-0 truncate text-ink-2"
            >
              {card.owner !== null
                ? `${card.owner.name} · ${count}`
                : shared !== null
                  ? `${shared} · ${count}`
                  : count}
            </p>
            <p
              data-slot="cellar-card-kinds"
              className="t-cap tabular m-0 min-h-[17px] truncate text-ink-3"
            >
              {cardKindsLine(card)}
            </p>
            <CellarAccess
              privacy={card.privacy}
              place={card.place}
              className="truncate text-ink-3"
            />
          </div>
        </div>
      </div>
    </article>
  );
}
