"use client";

import Image from "next/image";
import {
  createContext,
  type MouseEvent,
  memo,
  useCallback,
  useContext,
  useState,
} from "react";
import { Cellar, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { useHoldToPeek } from "@/components/app/overlays/useHoldToPeek";
import {
  CellarTile,
  TILE_SCORE_CLASS,
} from "@/components/app/parts/CellarTile";
import { Heart } from "@/components/app/parts/Heart";
import { usePhoto } from "@/components/app/parts/Photo";
import { formatKitScore, StarGlyph, Stars } from "@/components/app/parts/Stars";
import { RatingInput } from "@/components/app/RatingInput";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  type ListBottle,
  locationLabel,
  nameSaysMaker,
  noteDateLabel,
  openBadge,
  tileBadge,
} from "./model";
import { PickBox, PickInput } from "./PickBox";
import type { PickMark } from "./picks";
import { ListOverlayContext, useBottleKeyWrites } from "./rate";
import { useFavorite } from "./useFavorite";

export type TileSelect = "pointer" | "keyboard" | null;

export type ListItemProps = {
  bottle: ListBottle;
  /** Hold to peek (phone): opens the quick look on this tile. */
  onPeek: (key: string) => void;
  /**
   * Desktop: a click selects the tile and opens the pane instead of the
   * page. Absent on a phone, where a tap opens the page.
   */
  onOpen?: (key: string) => void;
  /** How it was selected, for the ring's colour; null when not selected. */
  selected?: TileSelect;
  /** The photo badge in place of the open one ("New" on the rail). */
  badge?: string;
  /**
   * Carries the tile's element id (jumps and keyboard moves scroll to it).
   * False where the same bottle may show twice, as on shelves.
   */
  anchor?: boolean;
  /**
   * DSA-81: the tile's checkbox, drawn while the shelf is selecting;
   * undefined draws none.
   */
  picked?: PickMark;
  /**
   * Cellars-desktop `shelf` (DSA-75): from `md` every tile is one cell; the
   * note's wide tile is the phone's.
   */
  flat?: boolean;
  /**
   * Tick or untick the tile; `range` (Shift-click) ticks the run from the
   * last one ticked. While selecting, a click on the tile picks instead of
   * opening; Shift-click picks at any time.
   */
  onPick?: (key: string, range: boolean) => void;
};

/** The element id a tile carries, for jump-to-letter and keyboard moves. */
export const tileId = (key: string): string => `cellar-tile-${key}`;

/**
 * A click that should pick (selecting, or Shift-click) or open the pane
 * rather than leave for the page.
 */
const paneClick =
  (
    onOpen: ((key: string) => void) | undefined,
    key: string,
    pick?: { picking: boolean; onPick?: (key: string, range: boolean) => void },
  ) =>
  (event: MouseEvent<HTMLElement>) => {
    const onPick = pick?.onPick;
    if (
      onPick !== undefined &&
      (pick?.picking === true || event.shiftKey) &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey
    ) {
      event.preventDefault();
      onPick(key, event.shiftKey);
      return;
    }
    if (onOpen === undefined) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    onOpen(key);
  };

/** "Select Estate Red in Bar Cart, 3 bottles": what one box ticks. */
const pickName = (bottle: ListBottle): string =>
  `Select ${bottle.name}${bottle.where === undefined ? "" : ` in ${bottle.where}`}${bottle.count > 1 ? `, ${bottle.count} bottles` : ""}`;

const selectionClass = (selected: TileSelect | undefined) =>
  selected === "keyboard"
    ? "rounded-md outline-2 outline-act-ink outline-offset-2"
    : selected === "pointer"
      ? "rounded-md outline-2 outline-ring-select outline-offset-2"
      : undefined;

/** DESK-26: the link's own ring goes while the tile or row draws one. */
const linkRing = (selected: TileSelect | undefined) =>
  cn("outline-none", selected && "focus-visible:after:outline-0");

/** The no-photo face: the kit's label plate (amendments). */
export function BottlePlate({ bottle }: { bottle: ListBottle }) {
  return (
    <LabelPlate
      type={bottle.type}
      plate={bottle.plate ?? { name: bottle.name }}
      className="absolute inset-0"
    />
  );
}

/**
 * MC-pager: what a tile's link carries so the item page can step through
 * the shelf in its order (`?from=<cellarId>&sort=<arrangement>`). Identity
 * outside a `CellarList`.
 */
export const ShelfHrefContext = createContext<(href: string) => string>(
  (href) => href,
);

/**
 * F-126 (FR-10, Q-23): set on a friend's shelf. Its tiles and rows show the
 * owner's rating (`ownerRating`) in the read-only `other` tone, named for
 * the owner; a tap on it never opens the rate sheet, so it never writes the
 * viewer's rating (the viewer rates from the item page). Null on a shelf
 * you can edit.
 */
export const ShelfVisitorContext = createContext<{
  ownerName: string | null;
} | null>(null);

/** "Sam's rating 4.5 stars", or "Owner's rating …" without a name. */
const ownerRatingLabel = (ownerName: string | null, score: number): string =>
  `${ownerName ?? "Owner"}'s rating ${formatKitScore(score)} stars`;

/** All bottles: a tile's or a row's link is named with its cellar too. */
function WhereName({ where }: { where: string | undefined }) {
  return where === undefined ? null : (
    <span className="sr-only">, {where}</span>
  );
}

/**
 * A tile of the cellar list (Cellars-Shelves `shelf`; CEL-23): the kit's
 * `CellarTile` with the name as the page link over the whole tile
 * (A11Y-15), "year · style" then the maker, the open badge, ×N for
 * identical bottles, the wide note tile when the owner wrote a note, and
 * the verdict foot: your stars open the rating sheet (H5-27, WALK-15), the
 * heart toggles the favourite. Hold 400 ms to peek; on desktop a click
 * selects it and opens the pane.
 */
export const ListTile = memo(function ListTile({
  bottle,
  onPeek,
  onOpen,
  selected,
  anchor = true,
  badge,
  picked,
  flat = false,
  onPick,
}: ListItemProps) {
  const hold = useHoldToPeek(() => onPeek(bottle.key));
  const overlay = useContext(ListOverlayContext);
  const shelfHref = useContext(ShelfHrefContext);
  const visitor = useContext(ShelfVisitorContext);
  const [rating, setRating] = useState(false);
  const shown = visitor === null ? bottle.rating : (bottle.ownerRating ?? null);
  const itemId = bottle.itemId;
  const recordFavourite = useCallback(
    (favorited: boolean) => {
      if (overlay === null) return;
      overlay.settle(
        itemId,
        "favorite",
        overlay.set(itemId, "favorite", favorited),
      );
    },
    [overlay, itemId],
  );
  const favourite = useFavorite(
    bottle.itemId,
    bottle.type,
    bottle.favorite,
    recordFavourite,
  );
  const glyph = itemTypeTokens[bottle.type].glyph;
  const picking = picked !== undefined;
  // On a phone the whole tile is the box; at a desk the name stays a link, so
  // the keys keep their place in the list.
  const whole = picking && onOpen === undefined;
  return (
    <div
      id={anchor ? tileId(bottle.key) : undefined}
      data-slot="cellar-list-tile"
      data-key={bottle.key}
      data-hold={hold.phase}
      data-selected={selected ?? undefined}
      data-picked={picked ? "" : undefined}
      {...(onOpen === undefined ? hold.handlers : {})}
      className={cn(
        // `touch-none-select`: no iOS link callout or text selection over a
        // hold to peek (touch audit 12), as the row tile has.
        "touch-none-select relative scroll-mt-40 md:scroll-mt-4 md:group-data-picking/shelf:scroll-mt-24 transition-transform duration-(--ca-dur-micro) ease-standard data-[hold=lifted]:scale-103 motion-reduce:data-[hold=lifted]:scale-100",
        bottle.note !== null && !flat && "col-span-2",
        // The box, ×N, or ×N under the box stands in the note's corner: the
        // note starts under them (R-475).
        bottle.count > 1
          ? picking
            ? "[&_.t-quote]:pt-14"
            : "[&_.t-quote]:pt-6"
          : picking && "[&_.t-quote]:pt-9",
        // R-541: with nothing in the corner the badge has the tile's width,
        // and beside ×N what that leaves.
        bottle.count > 1 || picking
          ? "[&_[data-slot=cellar-tile-face]>.t-micro]:max-w-[calc(100%-3.25rem)]"
          : "[&_[data-slot=cellar-tile-face]>.t-micro]:max-w-[calc(100%-1rem)]",
        picked
          ? "rounded-md outline-2 outline-ink outline-offset-2"
          : selectionClass(selected),
        // Desktop hover (KIT § 3): the photo 1.03.
        "[&_img]:transition-transform [&_img]:duration-(--ca-dur-short) [@media(hover:hover)]:[&:hover_img]:scale-103",
      )}
    >
      <CellarTile
        name={
          whole ? (
            bottle.name
          ) : (
            <Link
              href={shelfHref(bottle.href)}
              overlay
              onClick={paneClick(onOpen, bottle.key, { picking, onPick })}
              className={linkRing(picked ? null : selected)}
            >
              {bottle.name}
              <WhereName where={bottle.where} />
            </Link>
          )
        }
        maker={bottle.maker}
        where={bottle.where}
        year={bottle.year}
        // On All bottles the cellar has the maker's line, so a maker the
        // name leaves out follows the style.
        style={
          bottle.where === undefined || nameSaysMaker(bottle.name, bottle.maker)
            ? bottle.style
            : [bottle.style, bottle.maker].filter(Boolean).join(" · ")
        }
        glyph={glyph}
        photoUrl={bottle.photoUrl}
        photoPlaceholder={bottle.photoPlaceholder}
        badge={
          badge ?? (visitor === null ? tileBadge(bottle) : openBadge(bottle))
        }
        verdict={
          visitor !== null ? (
            shown === null ? undefined : (
              <span
                role="img"
                aria-label={ownerRatingLabel(visitor.ownerName, shown)}
                data-slot="cellar-tile-owner-rating"
                className="flex min-w-0 items-center gap-1.5"
              >
                <Stars value={shown} tone="other" size="sm" />
                <span className={TILE_SCORE_CLASS}>
                  {formatKitScore(shown)}
                </span>
              </span>
            )
          ) : picking ||
            overlay === null ||
            bottle.rating === null ? undefined : (
            <RateButton
              bottle={bottle}
              onRate={() => {
                feedback("press");
                setRating(true);
              }}
            />
          )
        }
        rating={shown}
        ratingTone={visitor === null ? "owner" : "other"}
        // Nothing else to hit while a tap ticks (S9).
        heart={
          picking ? undefined : (
            <Heart
              on={favourite.on}
              onToggle={favourite.set}
              label={`Favorite ${bottle.name}`}
            />
          )
        }
        wide={
          bottle.note === null || flat
            ? undefined
            : {
                note: `“${bottle.note}”`,
                date: noteDateLabel(bottle.noteDate),
              }
        }
      />
      {picked !== undefined && onPick !== undefined && (
        <TileCheckbox
          name={pickName(bottle)}
          mark={picked}
          whole={whole}
          onToggle={(range) => onPick(bottle.key, range)}
        />
      )}
      {bottle.count > 1 && (
        <span
          data-slot="cellar-list-count"
          className={cn(
            "t-micro tabular pointer-events-none absolute right-2 rounded-sm bg-glass px-[7px] py-[3px] text-on-glass",
            picking ? "top-11" : "top-2",
          )}
        >
          ×{bottle.count}
        </span>
      )}
      {overlay !== null && visitor === null && rating && (
        <RateSheet bottle={bottle} open={rating} onOpenChange={setRating} />
      )}
    </div>
  );
});

/**
 * The tile's checkbox while selecting: a box on a disc at the top right, so
 * it reads on any photo. `whole` (Select-phone `some`): a tap anywhere on the
 * tile ticks it.
 */
function TileCheckbox({
  name,
  mark,
  whole,
  onToggle,
}: {
  name: string;
  mark: PickMark;
  whole: boolean;
  onToggle: (range: boolean) => void;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: PickInput is its checkbox
    <label
      data-slot="cellar-tile-check"
      className={cn(
        "absolute z-10 flex cursor-pointer rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-act-ink",
        whole
          ? "inset-0 items-start justify-end p-2.5"
          : "top-1 right-1 size-11 items-center justify-center",
      )}
    >
      <PickInput name={name} mark={mark} onToggle={onToggle} />
      <PickBox mark={mark} disc />
    </label>
  );
}

/**
 * The foot's stars and score as a button (H5-27): a tap opens the rating
 * sheet. Only a rated tile has one; an unrated foot holds just the heart
 * (CEL-43), and rating it is the item page's.
 */
function RateButton({
  bottle,
  onRate,
}: {
  bottle: ListBottle;
  onRate: () => void;
}) {
  const score = formatKitScore(bottle.rating ?? 0);
  return (
    <button
      type="button"
      data-slot="cellar-tile-rate"
      aria-label={`Your rating for ${bottle.name}, ${score}, change it`}
      onClick={onRate}
      className="relative z-10 -ml-1.5 flex h-11 min-w-0 items-center gap-1.5 rounded-md pl-1.5 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
    >
      <Stars value={bottle.rating} size="sm" />
      <span className={TILE_SCORE_CLASS}>{score}</span>
    </button>
  );
}

/**
 * The rating sheet (H5-27, WALK-15): five stars, one tap rates and closes.
 * It writes through the list's key writes, so the tile shows the new stars
 * at once and goes back if the write is refused. The stars wait until your
 * own review has been read, so a rating updates it rather than adding one.
 */
export function RateSheet({
  bottle,
  open,
  onOpenChange,
  onRated = () => onOpenChange(false),
}: {
  bottle: ListBottle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stars were given; it closes, unless the caller does that itself. */
  onRated?: () => void;
}) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Rate ${bottle.name}`}
    >
      {open && <RateChoices bottle={bottle} onDone={onRated} />}
    </ResponsiveDialog>
  );
}

function RateChoices({
  bottle,
  onDone,
}: {
  bottle: ListBottle;
  onDone: () => void;
}) {
  const overlay = useContext(ListOverlayContext);
  const writes = useBottleKeyWrites(
    bottle,
    overlay ?? { set: () => 0, settle: () => {}, drop: () => {} },
  );
  // F-128 (FR-9): the one rating scale, half stars 0.5 to 5, showing the
  // true current value (never rounded), as the item page's Check in sheet.
  return (
    <div
      aria-busy={!writes.ready}
      data-slot="cellar-rate-choices"
      className="flex justify-center py-4"
    >
      <RatingInput
        value={bottle.rating}
        label={`Your rating for ${bottle.name}`}
        disabled={!writes.ready}
        onChange={(score) => {
          writes.rate(bottle, score);
          onDone();
        }}
      />
    </div>
  );
}

/**
 * A row of the rows view (Cellar-flow `list`; CEL-34, RA-17): a 64 thumb,
 * the name on up to two lines (CELLAR-37), a meta line led by your rating
 * ("4.5 ★"), then the badge, year and style, and a line for the maker and
 * where it lives (CELLAR-10); a chevron at the end. Unrated says nothing. No
 * heart: rows are for scanning.
 */
export const ListRow = memo(function ListRow({
  bottle,
  onPeek,
  onOpen,
  selected,
  anchor = true,
  picked,
  onPick,
}: ListItemProps) {
  const hold = useHoldToPeek(() => onPeek(bottle.key));
  const shelfHref = useContext(ShelfHrefContext);
  const visitor = useContext(ShelfVisitorContext);
  // F-126: a friend's shelf leads with the owner's rating, in ink-2.
  const shown = visitor === null ? bottle.rating : (bottle.ownerRating ?? null);
  const photo = usePhoto(bottle.photoUrl);
  const badge = visitor === null ? tileBadge(bottle) : openBadge(bottle);
  const line = [badge, bottle.year, bottle.style].filter(Boolean).join(" · ");
  // All bottles leads with the cellar, and leaves the place in it out.
  const whose = (
    bottle.where === undefined
      ? [bottle.maker, locationLabel(bottle)]
      : [bottle.where, bottle.maker]
  )
    .filter(Boolean)
    .join(" · ");
  const picking = picked !== undefined && onPick !== undefined;
  return (
    <div
      id={anchor ? tileId(bottle.key) : undefined}
      data-slot="cellar-list-row"
      data-key={bottle.key}
      data-hold={hold.phase}
      data-selected={selected ?? undefined}
      data-picked={picked ? "" : undefined}
      {...(onOpen === undefined ? hold.handlers : {})}
      className={cn(
        "touch-none-select relative flex min-h-[76px] scroll-mt-40 md:scroll-mt-4 md:group-data-picking/shelf:scroll-mt-24 items-center gap-3 py-1.5 pr-1 pl-3 transition-[background-color,transform] duration-(--ca-dur-micro) ease-standard has-[a[data-slot=link]:active]:scale-99 has-[a[data-slot=link]:active]:bg-raised data-[hold=lifted]:scale-101 [@media(hover:hover)]:hover:bg-raised",
        // Clear of the box, which lies over the row's end.
        picking && "pr-12",
        picked && "bg-sel [@media(hover:hover)]:hover:bg-sel",
        selectionClass(selected),
      )}
    >
      <div className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-raised">
        {photo.url !== null ? (
          <Image
            src={photo.url}
            onError={photo.onError}
            alt=""
            fill
            sizes="64px"
            placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
            className="object-cover"
          />
        ) : (
          <BottlePlate bottle={bottle} />
        )}
        {bottle.count > 1 && (
          <span className="t-micro tabular absolute top-1 left-1 rounded-sm bg-glass px-1 text-on-glass">
            ×{bottle.count}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {picking ? (
          <span className="t-head line-clamp-2 text-ink">{bottle.name}</span>
        ) : (
          <Link
            href={shelfHref(bottle.href)}
            overlay
            onClick={paneClick(onOpen, bottle.key)}
            className={cn("t-head line-clamp-2 text-ink", linkRing(selected))}
          >
            {bottle.name}
            <WhereName where={bottle.where} />
          </Link>
        )}
        <span className="t-cap flex min-w-0 items-center gap-1 text-ink-2">
          {shown !== null && (
            <span
              data-slot="cellar-row-rating"
              className="inline-flex shrink-0 items-center gap-0.5 text-ink"
            >
              <span className="tabular">{formatKitScore(shown)}</span>
              <StarGlyph
                fraction={1}
                fillClass={visitor === null ? "text-gold" : "text-ink-2"}
                className="size-3.5"
              />
              <span className="sr-only">
                {visitor === null
                  ? "your rating"
                  : `${visitor.ownerName ?? "Owner"}'s rating`}
              </span>
              {line !== "" && (
                <span aria-hidden className="text-ink-2">
                  {" "}
                  ·
                </span>
              )}
            </span>
          )}
          {/* A count and what is left of the open one ("1 of 3 to drink soon ·
              Open 40%") need two lines on a narrow phone. */}
          <span
            className={
              badge !== null && bottle.count > 1 ? "line-clamp-2" : "truncate"
            }
          >
            {line}
          </span>
        </span>
        {whose !== "" && (
          <span className="t-cap flex min-w-0 items-center gap-1.5 text-ink-2">
            {bottle.where !== undefined && (
              <Cellar
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-3.5 shrink-0"
              />
            )}
            <span className="truncate">{whose}</span>
          </span>
        )}
      </div>
      {picking ? (
        <RowCheckbox
          name={pickName(bottle)}
          mark={picked}
          onToggle={(range) => onPick(bottle.key, range)}
        />
      ) : (
        <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
      )}
    </div>
  );
});

/** A row's box, in the chevron's place (`rows`); the whole row ticks it. */
export function RowCheckbox({
  name,
  mark,
  onToggle,
}: {
  name: string;
  mark: PickMark;
  onToggle: (range: boolean) => void;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: PickInput is its checkbox
    <label
      data-slot="cellar-row-check"
      className="absolute inset-0 z-10 flex cursor-pointer items-center justify-end rounded-md pr-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-act-ink has-[:focus-visible]:-outline-offset-2"
    >
      <PickInput name={name} mark={mark} onToggle={onToggle} />
      <PickBox mark={mark} />
    </label>
  );
}
