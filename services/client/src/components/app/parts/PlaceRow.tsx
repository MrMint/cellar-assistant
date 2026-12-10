import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { type AppIcon, ICON_STROKE } from "../icons";
import { BAND_FILL, type Band, bandName, Crown } from "./Rank";
import { PublicRating } from "./Stars";

/**
 * KIT § 4 "Place row" (RA-17, Map board R8): no card, no border. A run of
 * rows is one panel parted by hairlines, which the text column draws, so a
 * row in a list after another (`li + li`) shows its rule. The row leads with
 * a 40 × 40 tile: the owner's rank on the band's fill ("#10"), else the
 * place's photo, else its kind glyph on raised. The name in t-body wraps to
 * two lines; under it one t-cap meta line ("Outstanding · Cocktail bar ·
 * 35 m"); the public rating at the right only when the caller passes one.
 * Rows grow from 56. Pressed, the row turns raised. To make it a target, put
 * a button or an `app/Link` with `overlay` in `name`: the row is its
 * positioning context. The tile is not a separate target (L1-03).
 */
export function PlaceRow({
  name,
  glyph: Glyph,
  photoUrl,
  where,
  rating,
  ratingCount,
  rank,
  className,
}: {
  name: ReactNode;
  /** The place's kind glyph (coffee, food, bar…). */
  glyph: AppIcon;
  photoUrl?: string | null;
  /** The meta line: "Outstanding · Cocktail bar · 35 m". */
  where: string;
  rating?: number | null;
  ratingCount?: number | null;
  /** The owner's rank on a list; `crown` only for their own #1. */
  rank?: { rank: number; band: Band; crown?: boolean };
  className?: string;
}) {
  return (
    <div
      data-slot="place-row"
      className={cn(
        "relative flex min-h-14 items-center gap-3 transition-colors duration-(--ca-dur-micro) ease-standard has-[:is(a,button):active]:bg-raised",
        className,
      )}
    >
      {rank !== undefined ? (
        <span
          data-slot="rank-tile"
          data-band={rank.band}
          className={cn(
            "tabular relative flex size-10 shrink-0 items-center justify-center whitespace-nowrap rounded-sm text-on-band ring-1 ring-band-edge ring-inset",
            // F-141 (W-b-10): from 100 up the rank takes the 12 px numeral
            // type, so "#104" stays inside the 40 tile.
            rank.rank >= 100 ? "t-pin" : "t-head",
            BAND_FILL[rank.band],
          )}
        >
          #{rank.rank}
          <span className="sr-only">, {bandName(rank.band)}</span>
          {rank.crown && (
            <Crown className="-top-1.5 -right-1.5 absolute size-3.5" />
          )}
        </span>
      ) : (
        <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised">
          {photoUrl ? (
            <Image
              src={photoUrl}
              alt=""
              fill
              sizes="40px"
              className="object-cover"
            />
          ) : (
            <Glyph
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 text-glyph"
            />
          )}
        </span>
      )}
      <div className="flex min-h-14 min-w-0 flex-1 items-center gap-2 self-stretch border-rule py-2 in-[li+li]:border-t">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="t-body line-clamp-2 break-words text-ink">
            {name}
          </span>
          <span className="t-cap tabular truncate text-ink-2">{where}</span>
        </div>
        {rating !== undefined && rating !== null && (
          <PublicRating value={rating} count={ratingCount} />
        )}
      </div>
    </div>
  );
}
