import { Fragment, type ReactNode } from "react";
import {
  Cellar,
  ChevronRight,
  Cocktail,
  ICON_STROKE,
  Lists,
  Place,
  Store,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ExternalPhoto, Photo } from "@/components/app/parts/Photo";
import { BAND_FILL, bandName } from "@/components/app/parts/Rank";
import { PublicRating, Stars } from "@/components/app/parts/Stars";
import { itemTypeTokens, TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { DistanceText } from "@/components/user/units";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  HERE_METRES,
  type LinePart,
  type RowThumb,
  type SearchRow,
} from "../universal-search";

const isItemType = (value: string): value is ApiItemType =>
  value in itemTypeTokens;

const ICONS = {
  place: Place,
  recipe: Cocktail,
  brand: Store,
  list: Lists,
  cellar: Cellar,
} as const;

/**
 * The row's lead (Shell-Home "Search results"): a photo, a well on the
 * raised fill holding the kind's glyph, or a place's rank tile in its band's
 * colour (HOM-43). All are 56, so the titles line up (HOME-24). A photo that
 * does not load is its kind's glyph (VJ-6): `itemType` says which.
 */
export function Plate({
  thumb,
  itemType,
}: {
  thumb: RowThumb;
  itemType?: ApiItemType;
}) {
  const well =
    "relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised text-glyph";
  switch (thumb.kind) {
    case "image":
      return (
        <span className={well}>
          <Photo
            url={thumb.url}
            fallback={
              itemType === undefined ? null : (
                <TypeGlyph type={itemType} className="size-6" />
              )
            }
            sizes="56px"
            placeholder={getNextPlaceholder(thumb.placeholder)}
            className="object-cover"
          />
        </span>
      );
    case "external":
      return (
        <span className={well}>
          <ExternalPhoto
            url={thumb.url}
            fallback={
              <Cocktail
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6"
              />
            }
            className="size-full object-cover"
          />
        </span>
      );
    case "item":
      return (
        <span className={well}>
          {isItemType(thumb.itemType) && (
            <TypeGlyph type={thumb.itemType} className="size-6" />
          )}
        </span>
      );
    case "icon": {
      const Glyph = ICONS[thumb.icon];
      return (
        <span className={well}>
          <Glyph aria-hidden strokeWidth={ICON_STROKE} className="size-6" />
        </span>
      );
    }
    case "rank":
      return (
        <span
          data-search-rank={thumb.rank}
          data-band={thumb.band}
          className={cn(
            "t-head tabular flex size-14 shrink-0 items-center justify-center rounded-sm text-on-band ring-1 ring-band-edge ring-inset",
            BAND_FILL[thumb.band],
          )}
        >
          #{thumb.rank}
          <span className="sr-only">, {bandName(thumb.band)}</span>
        </span>
      );
    case "avatar":
      return <span className={cn(well, "rounded-full")} />;
  }
}

/**
 * One row of a grouped card (HOM-42, RA-17 (1)): the lead, the name over
 * its line, a chevron when it opens something. The text column holds the
 * inset rule between rows, and `min-w-0` keeps a long name inside the
 * column (WALK-24). Pressed, the row turns raised. `trailing` replaces the
 * chevron (a person's action).
 */
export function SearchListRow({
  rowKey,
  lead,
  title,
  href,
  line,
  trailing,
  className,
}: {
  rowKey: string;
  lead: ReactNode;
  title: string;
  href?: string;
  line?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-search-row={rowKey}
      className={cn(
        "relative flex min-h-16 items-center gap-3 pl-3 transition-colors duration-(--ca-dur-micro) ease-standard has-[a[data-slot=link]:active]:bg-raised",
        className,
      )}
    >
      {lead}
      <div className="flex min-h-16 min-w-0 flex-1 items-center gap-2 self-stretch border-rule py-2 pr-3 in-[li+li]:border-t">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="t-body line-clamp-2 break-words text-ink">
            {href === undefined ? (
              title
            ) : (
              <Link href={href} overlay underline="none" className="text-ink">
                {title}
              </Link>
            )}
          </span>
          {line}
        </div>
        {trailing ??
          (href !== undefined && (
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 shrink-0 text-ink-3"
            />
          ))}
      </div>
    </div>
  );
}

/**
 * A line with a distance in it: the words as they are, the distance in the
 * device's units (F-158), joined with " · " as the description is.
 */
function LineParts({ parts }: { parts: readonly LinePart[] }) {
  return parts.map((part, index) => (
    // The parts are a fixed, ordered line; nothing reorders them.
    // biome-ignore lint/suspicious/noArrayIndexKey: positional parts
    <Fragment key={index}>
      {index > 0 && " · "}
      {typeof part === "string" ? (
        part
      ) : (
        <DistanceText metres={part.metres} hereWithin={HERE_METRES} />
      )}
    </Fragment>
  ));
}

/**
 * One result (Shell-Home "Search results"): the lead, the name, then your
 * own stars in gold, or everyone's average in ink with the people glyph
 * when you have not rated it (FRESH-6), and its line ("Whiskey · Chattanooga Whiskey
 * Co.", "Whiskey bar · Milwaukee · Outstanding"). The whole row is the link.
 */
export function ResultRow({ row }: { row: SearchRow }) {
  const hasLine =
    row.description !== undefined || row.myScore != null || row.score != null;
  return (
    <SearchListRow
      rowKey={row.key}
      lead={
        <Plate
          thumb={row.thumb}
          itemType={row.look?.kind === "item" ? row.look.itemType : undefined}
        />
      }
      title={row.title}
      href={row.href}
      line={
        hasLine ? (
          <span className="flex min-w-0 items-center gap-1.5">
            {row.myScore != null ? (
              <Stars value={row.myScore} size="sm" />
            ) : (
              <PublicRating value={row.score} />
            )}
            {row.description !== undefined && (
              <span className="t-cap min-w-0 truncate text-ink-2">
                {row.lineParts === undefined ? (
                  row.description
                ) : (
                  <LineParts parts={row.lineParts} />
                )}
              </span>
            )}
          </span>
        ) : undefined
      }
    />
  );
}
