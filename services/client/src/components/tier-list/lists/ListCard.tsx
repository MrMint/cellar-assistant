/**
 * A list on the index. On a phone (Social-Lists 01) yours draw a four-photo
 * strip of the top entries with their rank chips only when all four have a
 * photo (LST-49), the name, "Friends · 113 places", the top three names and
 * the five-band bar (LST-50); an empty list is "Only me · Empty" with no bar
 * (LST-51); someone else's is the compact card, their avatar, "<owner> · 5
 * wines" and the bar.
 *
 * From `md` (Lists-desktop `index`, DSB-45/46) every section draws one card:
 * the light 22/26 name with its chevron, the meta line (someone else's
 * initials before "<owner> · 6 beers"), the top three names, and the band
 * strip at the foot of a 164 card. No photos. The whole card is the link (an
 * overlay); it takes the `raised` fill on hover (`index-hover`) and presses
 * at .97 like every card.
 */

import Image from "next/image";
import { useState } from "react";
import { ChevronRight, ICON_STROKE, Place } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { BAND_FILL, type Band, bandName } from "@/components/app/parts/Rank";
import { MorphTitle } from "@/components/app/RouteTransition";
import { TypeGlyph } from "@/components/app/TypeChip";
import { UserAvatar } from "@/components/app/UserAvatar";
import {
  type ApiItemType,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  type BandStrip as BandStripData,
  bandStripFromCounts,
  cardMeta,
  hasFullStrip,
  kindNoun,
  STRIP_PHOTOS,
  topNames,
} from "./model";
import type { ListCardData } from "./queries";

const isItemType = (value: string): value is ApiItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** The five-band bar: one segment per band, a stub for an empty one. */
export function BandStrip({
  strip,
  className,
}: {
  strip: BandStripData;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      data-slot="band-strip"
      className={cn("flex h-1.5 items-stretch gap-1 md:gap-0.5", className)}
    >
      {strip.segments.map((segment) => (
        <span
          key={segment.band}
          data-band={segment.band}
          className={cn(
            "rounded-full",
            // Lists-desktop draws only the bands that hold something.
            segment.count === 0
              ? "w-1 bg-edge md:hidden"
              : BAND_FILL[segment.band],
          )}
          style={segment.count === 0 ? undefined : { flexGrow: segment.count }}
        />
      ))}
      {strip.unloaded > 0 && (
        <span
          data-slot="band-strip-rest"
          className="rounded-full bg-edge"
          style={{ flexGrow: strip.unloaded }}
        />
      )}
    </div>
  );
}

type TopEntry = NonNullable<ListCardData["top"]>["edges"][number]["node"];

const nameOf = (entry: TopEntry): string | null =>
  entry.item?.name ?? entry.place?.name ?? null;

const photoOf = (entry: TopEntry): string | null =>
  entry.item?.images.edges[0]?.node.file?.url ??
  entry.place?.photos.edges[0]?.node.file?.url ??
  null;

/** An item photo's stored ThumbHash; place photos carry none. */
const placeholderOf = (entry: TopEntry): string | null =>
  entry.item?.images.edges[0]?.node.placeholder ?? null;

function StripCell({ entry, rank }: { entry: TopEntry; rank: number }) {
  const url = photoOf(entry);
  // F-82 (W3-16): a photo that fails to load falls back to the no-photo
  // plate, never the browser's broken-image glyph.
  const [failed, setFailed] = useState<string | null>(null);
  const type = entry.entryType;
  const band = (entry.band >= 1 && entry.band <= 5 ? entry.band : 1) as Band;
  return (
    <div className="relative aspect-square overflow-hidden bg-raised">
      {url !== null && failed !== url ? (
        // A quarter of the card's width: about 90 px on a phone, never
        // more than 200 (the smallest optimiser width) on a wide screen.
        <Image
          src={url}
          alt=""
          fill
          sizes="(min-width: 600px) 200px, 25vw"
          placeholder={getNextPlaceholder(placeholderOf(entry))}
          className="object-cover"
          onError={() => setFailed(url)}
        />
      ) : (
        <span className="flex size-full items-center justify-center">
          {isItemType(type) ? (
            <TypeGlyph type={type} className="size-1/3 text-ink-3" />
          ) : (
            <Place
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-1/3 text-ink-3"
            />
          )}
        </span>
      )}
      {entry.band > 0 && (
        // F-21: the board's small dark chip; the band stays in the strip
        // beneath the card, and in the words for a screen reader.
        <span
          data-slot="rank-chip"
          data-band={band}
          className="t-micro tabular absolute bottom-2 left-2 inline-flex h-5 min-w-8 items-center justify-center rounded-sm bg-glass px-1.5 text-on-glass"
        >
          #{rank}
          <span className="sr-only">, {bandName(band)}</span>
        </span>
      )}
    </div>
  );
}

function CardLink({
  id,
  name,
  onNavigate,
  className,
}: {
  id: string;
  name: string;
  onNavigate?: () => void;
  className?: string;
}) {
  const href = `/tier-lists/${id}`;
  return (
    <h3 className={cn("m-0 min-w-0 flex-1 text-ink", className)}>
      <Link
        href={href}
        overlay
        underline="none"
        onClick={onNavigate}
        className="rounded-lg"
      >
        {/* B05: flies into the list page's heading. */}
        <MorphTitle href={href}>
          <span className="line-clamp-2 break-words">{name}</span>
        </MorphTitle>
      </Link>
    </h3>
  );
}

const CARD =
  "relative overflow-hidden rounded-lg bg-card transition-transform duration-(--ca-dur-micro) ease-standard active:scale-97 motion-reduce:active:scale-100 [@media(hover:hover)]:hover:bg-raised md:flex md:min-h-[164px] md:flex-col md:gap-1.5 md:p-4";

/** The card's name: 24/28 light on a phone, 22/26 light from `md`. */
const TITLE =
  "t-title font-light md:text-[22px] md:leading-[26px] md:tracking-[-0.01em]";

/** The desktop card's chevron, beside the name's first line. */
const DESK_CHEVRON = "mt-1 size-5 shrink-0 text-ink-3 md:mt-[5px] md:size-4";

export function ListCard({
  list,
  mine,
  onNavigate,
}: {
  list: ListCardData;
  /** Yours draw the full card; others the compact one. */
  mine: boolean;
  onNavigate?: () => void;
}) {
  // F-181 / H-131: the bar from `bandCounts` (F-85), every entry counted.
  const strip = bandStripFromCounts(list.bandCounts);
  const count = kindNoun(list.listType, list.itemCount);

  if (mine) {
    const top = list.top.edges.map((edge) => edge.node);
    const photos = hasFullStrip(top.map(photoOf));
    const names = topNames(top.slice(0, 3).map(nameOf));
    const empty = list.itemCount === 0;
    return (
      <article data-slot="list-card" className={CARD}>
        {photos && (
          <div className="grid grid-cols-4 gap-0.5 md:hidden" aria-hidden>
            {top.slice(0, STRIP_PHOTOS).map((entry, index) => (
              <StripCell key={entry.id} entry={entry} rank={index + 1} />
            ))}
          </div>
        )}
        <div className="flex flex-col gap-1 px-4 pt-3 pb-4 md:flex-1 md:gap-1.5 md:p-0">
          <div className="flex items-start gap-2 md:gap-3">
            <CardLink
              id={list.id}
              name={list.name}
              onNavigate={onNavigate}
              className={TITLE}
            />
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className={DESK_CHEVRON}
            />
          </div>
          <p className="t-cap tabular m-0 text-ink-2">
            {cardMeta(list.privacy, list.listType, list.itemCount)}
          </p>
          {!empty && names !== null && (
            <p
              data-slot="list-card-top"
              className="t-cap m-0 line-clamp-2 text-ink-2"
            >
              {names}
            </p>
          )}
          {!empty && <BandStrip strip={strip} className="mt-3 md:mt-auto" />}
        </div>
      </article>
    );
  }

  const owner = list.createdBy?.displayName ?? "Someone";
  const names = topNames(
    list.top.edges.slice(0, 3).map((edge) => nameOf(edge.node)),
  );
  return (
    <article
      data-slot="list-card"
      className={cn(
        CARD,
        "flex min-h-11 items-center gap-4 px-4 py-4 md:items-stretch",
      )}
    >
      <UserAvatar
        avatarUrl={list.createdBy?.avatarUrl}
        displayName={owner}
        size="lg"
        className="md:hidden"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1 md:gap-1.5">
        <div className="flex items-start gap-3">
          <CardLink
            id={list.id}
            name={list.name}
            onNavigate={onNavigate}
            // FI3-25: the board's card names are all light, Discover's too.
            className={TITLE}
          />
          <ChevronRight
            aria-hidden
            strokeWidth={ICON_STROKE}
            className={cn(DESK_CHEVRON, "hidden md:block")}
          />
        </div>
        <p className="t-body md:t-cap m-0 flex min-w-0 items-center gap-2 text-ink-2">
          {/* DSB-46: their initials before the meta line, from md. */}
          <span aria-hidden className="hidden md:inline-flex">
            <UserAvatar
              avatarUrl={list.createdBy?.avatarUrl}
              displayName={owner}
              size="sm"
              className="size-6"
            />
          </span>
          <span className="truncate">
            {owner} · <span className="tabular">{count}</span>
          </span>
        </p>
        {names !== null && (
          <p
            data-slot="list-card-top"
            className="t-cap m-0 hidden text-ink-2 md:line-clamp-2"
          >
            {names}
          </p>
        )}
        <BandStrip
          strip={strip}
          className="mt-1 max-w-[30rem] md:mt-auto md:max-w-none"
        />
      </div>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-ink-3 md:hidden"
      />
    </article>
  );
}
