"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { type AppIcon, Cellar, ICON_STROKE } from "../icons";
import { usePhoto } from "./Photo";
import { formatKitScore, Stars } from "./Stars";

export type CellarTileProps = {
  /** The name; put an `app/Link` with `overlay` here to make the tile a link. */
  name: ReactNode;
  maker?: string | null;
  /** Where it is, its cellar's name: takes the maker's line (All bottles). */
  where?: string | null;
  /** The year ("2016", "NV"), first on the meta line. */
  year?: string | null;
  /** The style, after the year on the meta line ("2016 · Barbera"). */
  style?: string | null;
  /** The kind's glyph: the no-photo face draws it at 64. */
  glyph?: AppIcon;
  /** The photo, or the no-photo face when there is none. */
  photoUrl?: string | null;
  /**
   * The photo's stored placeholder (`item_image.placeholder`: a ThumbHash or
   * a legacy data URL), shown blurred while the photo loads.
   */
  photoPlaceholder?: string | null;
  /** The no-photo face when no `glyph` is given (a `LabelPlate`). */
  plate?: ReactNode;
  /** The rating the foot shows; null or absent draws no stars (CEL-43). */
  rating?: number | null;
  /** Whose stars: gold for yours, `ink-2` for someone else's (Q-23). */
  ratingTone?: "owner" | "other";
  /**
   * In place of the foot's stars and score: e.g. a button around them that
   * opens the rating sheet (H5-27).
   */
  verdict?: ReactNode;
  /** The photo badge, e.g. "Open · 16%". */
  badge?: string | null;
  /** A `Heart`, the last mark of the verdict foot. */
  heart?: ReactNode;
  /** Wide tile: spans two columns with the note beside the photo. */
  wide?: { note: string; date?: string };
  className?: string;
};

/**
 * The score beside a tile's stars. Under 152 wide (a 320 phone) the stars,
 * the score and the 44 heart do not fit, so the score goes: the stars carry
 * the rating (VD-2). A wide tile's photo half is half of it, hence twice.
 */
export const TILE_SCORE_CLASS =
  "t-head tabular @max-[9.5rem]/tile:hidden @max-[20rem]/wide:hidden";

/**
 * The caption over a photo (VD-1). The fade is the caption's own background,
 * so it starts above the name however many lines the name takes: at least
 * 75% black behind every line, 90% behind the foot, which holds white at
 * 4.5:1 over a pure white photo; above the caption the photo is untouched.
 * The glyph and second ink are the light ones in both themes here, for the
 * heart's outline and the stars. A background, never a positioned layer: see
 * OWNER-1 below.
 */
const PHOTO_CAPTION =
  "bg-linear-to-t from-black/90 from-[2.75rem] via-black/75 via-[calc(100%-2.5rem)] to-transparent pt-11 text-on-glass [--ca-glyph:var(--ca-on-glass)] [--ca-ink-2:var(--ca-on-glass)]";

/**
 * KIT § 2 "Cellar tile", as Cellars-Shelves draws it (N-05, N-06, CEL-23): no
 * outline; the photo fills the tile, 173 by 300, with the caption on its
 * fade. A tile without a photo is the raised face with the kind's glyph at
 * 64 (S4). The caption: the name, always two lines tall so a row of tiles
 * ends level; the meta "year · style"; the maker; then one verdict foot of
 * the stars, the score and the heart as its last mark. An unrated tile's
 * foot holds just the heart (CEL-43, L3-14). Nothing sits over the caption
 * (CEL-45). The wide tile spans two columns and sets the note in t-quote
 * beside it, cut to the tile's height. Press .97 while its link is held.
 *
 * OWNER-1: the name's overlay link covers the nearest positioned box around
 * it, and that must be the tile itself. So nothing between the tile and the
 * name is positioned: the picture is a layer behind (`-z-10` inside the
 * tile's own `isolate`) and the caption is in the flow.
 */
export function CellarTile({
  name,
  maker,
  where,
  year,
  style,
  glyph: Glyph,
  photoUrl: givenUrl,
  photoPlaceholder,
  plate,
  rating,
  ratingTone = "owner",
  verdict,
  badge,
  heart,
  wide,
  className,
}: CellarTileProps) {
  const rated = rating !== null && rating !== undefined;
  const { url: photoUrl, onError } = usePhoto(givenUrl);
  const photo = photoUrl !== null;
  const meta = [year, style].filter(Boolean).join(" · ");
  const quiet = photo ? "text-on-glass/80" : "text-ink-2";
  const face = (
    <div
      data-slot="cellar-tile-face"
      data-photo={photo ? "" : undefined}
      className="flex aspect-[173/300] w-full flex-col justify-end"
    >
      <div
        className={cn(
          "-z-10 absolute inset-y-0 left-0 overflow-hidden bg-raised",
          wide === undefined ? "w-full" : "w-1/2",
        )}
      >
        {photoUrl ? (
          <Image
            src={photoUrl}
            alt=""
            fill
            sizes={wide ? "180px" : "(min-width: 600px) 240px, 50vw"}
            placeholder={getNextPlaceholder(photoPlaceholder)}
            onError={onError}
            className="object-cover"
          />
        ) : Glyph !== undefined ? (
          <span className="absolute inset-x-0 top-0 flex h-3/5 items-center justify-center">
            <Glyph
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-16 text-glyph"
            />
          </span>
        ) : (
          plate
        )}
      </div>
      {badge && (
        <span className="t-micro tabular pointer-events-none absolute top-2 left-2 z-10 max-w-[calc(100%-3.5rem)] rounded-sm bg-glass px-[7px] py-[3px] text-on-glass">
          {badge}
        </span>
      )}
      <div
        className={cn(
          "flex flex-col pr-1.5 pl-3",
          photo ? PHOTO_CAPTION : "pt-2 text-ink",
        )}
      >
        {/* FI2-23 (H5-160): up to two lines, none reserved (the board's
            `.tile .nm2` is height:auto), so a short name leaves no blank
            line above the meta. */}
        <h3 className="m-0 line-clamp-2 break-words font-light text-lg leading-5">
          {name}
        </h3>
        <span className={cn("t-cap truncate", quiet)}>{meta || " "}</span>
        {where ? (
          <span
            data-slot="cellar-tile-where"
            className={cn("t-cap flex min-w-0 items-center gap-1.5", quiet)}
          >
            <Cellar
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-3.5 shrink-0"
            />
            <span className="truncate">{where}</span>
          </span>
        ) : (
          <span className={cn("t-cap truncate", quiet)}>{maker || " "}</span>
        )}
        {/* The board's foot (F-127, FI2-9): 75-wide stars, 6 apart, so a
            rated foot keeps the 44 heart inside a 171 tile. */}
        <div
          data-slot="cellar-tile-foot"
          className="flex h-11 min-w-0 items-center gap-1.5"
        >
          {verdict ??
            (rated && (
              <>
                <Stars value={rating} tone={ratingTone} size="sm" />
                <span className={TILE_SCORE_CLASS}>
                  {formatKitScore(rating)}
                </span>
              </>
            ))}
          {heart !== undefined && (
            // Only the heart itself sits over the tile's link: its box is
            // square and the heart is round, so the corners tap through.
            <span className="pointer-events-none relative z-10 -mr-1.5 ml-auto flex shrink-0 *:pointer-events-auto">
              {heart}
            </span>
          )}
        </div>
      </div>
    </div>
  );
  return (
    <article
      data-slot="cellar-tile"
      data-wide={wide !== undefined ? "" : undefined}
      className={cn(
        "touch-none-select relative isolate overflow-hidden rounded-md bg-card transition-transform duration-(--ca-dur-micro) ease-standard has-[a[data-slot=link]:active]:scale-97 motion-reduce:has-[a[data-slot=link]:active]:scale-100",
        wide === undefined
          ? "@container/tile"
          : "@container/wide col-span-2 grid grid-cols-2",
        className,
      )}
    >
      {face}
      {wide !== undefined && (
        <div className="flex min-w-0 flex-col justify-between gap-2 px-3.5 py-3">
          <p className="t-quote m-0 line-clamp-6 break-words text-ink min-[375px]:line-clamp-8">
            {wide.note}
          </p>
          {wide.date !== undefined && (
            <span className="t-cap tabular text-ink-3">{wide.date}</span>
          )}
        </div>
      )}
    </article>
  );
}
