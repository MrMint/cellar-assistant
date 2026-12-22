"use client";

/**
 * The place page's sections (Places-Place 01, 02, desktop 01), shared by the
 * page and `PlacePane`: Your rank, where it is with Directions, the
 * Visited / Want to try / Share row, On your lists, the Menu card and Info.
 * Each is a card (surface-1, r8) or a plain block, as the board draws it.
 */

import type { ReactNode } from "react";
import { useQuery } from "urql";
import {
  Camera,
  Check,
  ChevronRight,
  Directions,
  ICON_STROKE,
  Love,
  People,
  Phone,
  Place,
  Public,
  Schedule,
  ShareOut,
  WantToTry,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import {
  type Band,
  bandName,
  Crown,
  RankChip,
} from "@/components/app/parts/Rank";
import { rankOf } from "@/components/tier-list/lists/model";
import { ListRanksQuery } from "@/components/tier-list/lists/queries";
import { Button } from "@/components/ui/button";
import { useWantToTry } from "@/components/want-to-try/useWantToTry";
import { unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { formatTimeString } from "./place-utils";

export type PlaceListEntry = {
  id: string;
  band: number;
  tier_list: { id: string; name: string } | null;
};

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

/** A card head on the place page: 20/24 300 in ink (Refined 2026-12-05). */
export const CARD_HEAD = "m-0 text-[20px] leading-6 font-light text-ink";

/** A card on the page: surface-1, r8, 16 in (KIT § 3). */
export function PlaceCard({
  label,
  action,
  className,
  children,
  ...props
}: {
  label?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
} & Omit<React.ComponentProps<"section">, "children">) {
  return (
    <section
      // The card is a named region (the boards' outline): its label, unless
      // the caller names it.
      aria-label={props["aria-labelledby"] === undefined ? label : undefined}
      {...props}
      className={cn(
        "flex flex-col gap-3 rounded-lg bg-surface-1 p-4",
        className,
      )}
    >
      {(label !== undefined || action !== undefined) && (
        <div className="flex items-baseline gap-2">
          {label !== undefined && <h2 className={CARD_HEAD}>{label}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * An entry's place on its list: "#48" and "of 113", read from the list
 * itself (`ListRanksQuery`, 100 rows, the same read Add to a list makes),
 * so the page and the list never disagree about a rank (CROSS-LOT).
 */
function useEntryRank(entry: PlaceListEntry): {
  rank: number | null;
  total: number | null;
} {
  const listId = entry.tier_list?.id ?? "";
  const [{ data }] = useQuery({
    query: ListRanksQuery,
    variables: { id: listId },
    pause: listId === "",
    // MAP-4: a cached list read before the place joined it has no rank for it.
    requestPolicy: "cache-and-network",
  });
  const list = unwrapResult(data?.tierList, "TierList");
  if (!list.ok) return { rank: null, total: null };
  return {
    rank: rankOf(
      list.data.items.edges.map((edge) => edge.node),
      entry.id,
    ),
    total: list.data.itemCount,
  };
}

/** The public rating: the people glyph, "4.7 (240)", ink-3 — never gold. */
export function PlacePublicRating({
  rating,
  count,
}: {
  rating: number | null | undefined;
  count: number | null | undefined;
}) {
  if (rating === null || rating === undefined) return null;
  return (
    <p
      data-slot="public-rating"
      className="t-cap tabular inline-flex items-center gap-1 text-ink-2"
    >
      <People aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
      <span className="t-head text-ink-2">{rating.toFixed(1)}</span>
      {count !== null && count !== undefined && <span>({count})</span>}
      <span className="sr-only">public rating</span>
    </p>
  );
}

/** The rank "Your rank" reports (O-2): on one list, named in the line. */
export type PlaceRankView = {
  rank: number;
  of: number;
  band: Band;
  listId: string;
  listName: string;
};

/** "of 113 · Every place I've been, ranked" (O-2: the line names its list). */
export const rankLine = (view: Pick<PlaceRankView, "of" | "listName">) =>
  `of ${view.of} · ${view.listName}`;

/**
 * The place's one solid button (D10, Places-Place (c) round): "Add to a
 * list" while not ranked, Directions once ranked and 50 m or more away,
 * Fix it on your place that was not approved; none on a closed place that
 * is ranked, nor beside it. Under review, Directions stays solid.
 */
export type PlacePrimary = "add" | "directions" | "fix" | null;

export const placePrimary = ({
  ranked,
  closed,
  distanceMeters,
  review,
}: {
  ranked: boolean;
  closed: boolean;
  /** Null when the viewer's position is unknown: treated as away. */
  distanceMeters: number | null;
  review: "PENDING" | "APPROVED" | "REJECTED";
}): PlacePrimary => {
  if (review === "REJECTED") return "fix";
  if (review === "PENDING") return closed ? null : "directions";
  if (!ranked) return "add";
  if (closed) return null;
  if (distanceMeters !== null && distanceMeters < 50) return null;
  return "directions";
};

/**
 * "Your rank" (Places-Place R8 L3-11): one block. Ranked, the rank tile
 * ("#12", the crown on the owner's #1, D23), the band, and the line naming
 * its list (O-2); the row opens the band sheet. Not ranked: "Not ranked"
 * and "Add to a list", solid when it is the page's primary (D10).
 */
export function PlaceRankBlock({
  rank,
  loading = false,
  addSolid,
  onAddToList,
  onOpenBand,
}: {
  rank: PlaceRankView | null;
  loading?: boolean;
  addSolid: boolean;
  onAddToList: () => void;
  onOpenBand?: () => void;
}) {
  return (
    <section
      data-slot="your-rank"
      aria-label="Your rank"
      className="flex flex-col gap-3 rounded-lg bg-surface-1 p-4"
    >
      <h2 id="place-your-rank" className={CARD_HEAD}>
        Your rank
      </h2>
      {rank !== null ? (
        <RankRow rank={rank} onOpenBand={onOpenBand} />
      ) : loading ? (
        <div aria-hidden className="flex min-h-11 items-center gap-3">
          <span className="h-11 w-[70px] shrink-0 rounded-lg bg-skel" />
          <span className="h-4 w-24 rounded-sm bg-skel" />
        </div>
      ) : (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <p className="t-body m-0 text-ink-2">Not ranked</p>
          <Button
            variant={addSolid ? "default" : "outline"}
            onClick={onAddToList}
          >
            Add to a list
          </Button>
        </div>
      )}
    </section>
  );
}

function RankRow({
  rank,
  onOpenBand,
}: {
  rank: PlaceRankView;
  onOpenBand?: () => void;
}) {
  const crowned = rank.rank === 1;
  const body = (
    <>
      <span className="relative shrink-0">
        {crowned && (
          <span
            aria-hidden
            data-slot="rank-crown"
            className="absolute -top-3 left-1/2 flex -translate-x-1/2 rounded-full bg-surface-1 px-1 group-active:bg-raised"
          >
            <Crown className="size-4" />
          </span>
        )}
        <RankChip
          rank={rank.rank}
          band={rank.band}
          className="t-title h-11 min-w-[52px] rounded-lg px-2"
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="t-head text-ink">{bandName(rank.band)}</span>
        <span className="t-cap truncate text-ink-2">{rankLine(rank)}</span>
      </span>
    </>
  );
  if (onOpenBand === undefined) {
    return <div className="flex min-h-14 items-center gap-3">{body}</div>;
  }
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Your rank, ${bandName(rank.band)}, #${rank.rank} in ${rank.listName}`}
      onClick={onOpenBand}
      className="group -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 outline-none transition-colors duration-(--ca-dur-micro) focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-raised"
    >
      {body}
    </button>
  );
}

/** One row of "On your lists": the chip, the list, the band. */
function ListRow({ entry }: { entry: PlaceListEntry }) {
  const band = asBand(entry.band);
  const { rank } = useEntryRank(entry);
  const list = entry.tier_list;
  if (list === null) return null;
  return (
    <li className="relative flex min-h-14 items-center gap-3">
      {band !== null && rank !== null ? (
        <RankChip rank={rank} band={band} />
      ) : (
        <span
          aria-hidden
          className="h-6 w-[38px] shrink-0 rounded-sm bg-skel"
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-head truncate text-ink">
          <Link href={`/tier-lists/${list.id}`} overlay underline="none">
            {list.name}
          </Link>
        </span>
        {band !== null && (
          <span className="t-cap text-ink-2">{bandName(band)}</span>
        )}
      </span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-glyph"
      />
    </li>
  );
}

/** "On your lists" — only lists the viewer may see (G8). */
export function PlaceListsCard({
  entries,
}: {
  entries: readonly PlaceListEntry[];
}) {
  const shown = entries.filter((entry) => entry.tier_list !== null);
  if (shown.length === 0) return null;
  return (
    <PlaceCard label="On your lists" data-slot="on-your-lists">
      <ul className="-my-1 flex flex-col">
        {shown.map((entry) => (
          <ListRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </PlaceCard>
  );
}

export type PlaceWhere = {
  id: string;
  name: string;
  street_address: string | null;
  locality: string | null;
  region: string | null;
  postcode: string | null;
  location: { coordinates: [number, number] } | null;
};

/**
 * Directions go to the street address; with none, to the pin's coordinates
 * and say so (Places-Place ruling 5).
 */
export const directionsTarget = (
  place: PlaceWhere,
): { url: string; label: string } => {
  // MAP-5: a street with no town could be in any city: the pin instead.
  if (place.street_address && (place.locality || !place.location)) {
    const address = [place.street_address, place.locality, place.region]
      .filter(Boolean)
      .join(", ");
    return {
      url: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`,
      label: "Directions",
    };
  }
  const coordinates = place.location?.coordinates;
  if (coordinates) {
    const [lng, lat] = coordinates;
    return {
      url: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
      label: place.street_address ? "Directions" : "To the pin",
    };
  }
  return {
    url: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.name)}`,
    label: "Directions",
  };
};

/**
 * Where it is (Places-Place R8, PLC-31): the street, then the town and how
 * far ("Madison, WI · 502 m"), with Directions as the row's trailing button —
 * solid when it is the page's primary (D10), a ghost otherwise, and gone on
 * a closed place (PLC-39). The address opens the map at the place.
 */
export function PlaceWhereCard({
  place,
  distance,
  directions: directionsShown = "ghost",
  children,
  label,
}: {
  /** Map-desktop `page`: the card's "Address" head (the pane draws none). */
  label?: string;
  place: PlaceWhere;
  /** "502 m", or null when the viewer's position is unknown. */
  distance?: string | null;
  /** How Directions shows: the page's primary, a ghost, or not at all. */
  directions?: "solid" | "ghost" | "none";
  /** The desktop column puts Visited / Want to try in the same card. */
  children?: ReactNode;
}) {
  const directions = directionsTarget(place);
  const cityLine = [place.locality, place.region].filter(Boolean).join(", ");
  const address = place.street_address || cityLine || "No street address";
  const meta = [place.street_address ? cityLine : "", distance ?? ""]
    .filter((part) => part !== "")
    .join(" · ");
  return (
    <PlaceCard data-slot="place-where" aria-label="Address" label={label}>
      <div className="flex items-center gap-3">
        <Place
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-glyph"
        />
        <div className="relative flex min-h-11 min-w-0 flex-1 flex-col justify-center">
          <Link
            href={`/map?placeId=${place.id}`}
            overlay
            underline="none"
            aria-label={`${address}, show ${place.name} on the map`}
            className="t-body text-ink"
          >
            {address}
          </Link>
          {meta !== "" && <p className="t-cap m-0 text-ink-2">{meta}</p>}
        </div>
        {directionsShown !== "none" && (
          <Button
            asChild
            variant={directionsShown === "solid" ? "default" : "outline"}
            className="shrink-0"
          >
            <a
              href={directions.url}
              target="_blank"
              rel="noopener noreferrer"
              data-place-key="d"
            >
              <Directions aria-hidden strokeWidth={ICON_STROKE} />
              {directions.label}
            </a>
          </Button>
        )}
      </div>
      {children}
    </PlaceCard>
  );
}

/**
 * One action tile (Places-Place `.qa`): glyph over label, equal widths, at
 * least 44 tall, an edge-2 outline; on, the selected fill and an ink outline.
 * `disabledWhy` makes it `aria-disabled` and names the reason's element.
 */
function ActionTile({
  label,
  glyph,
  on,
  pending = false,
  onPress,
  disabledWhy,
  lockedWhy,
  placeKey,
}: {
  label: string;
  glyph: ReactNode;
  on?: boolean;
  pending?: boolean;
  onPress: () => void;
  disabledWhy?: string;
  /** Held in its state (not dimmed): names the reason's element. */
  lockedWhy?: string;
  /** The desktop key that presses it (`PlacePageKeys`). */
  placeKey?: string;
}) {
  const disabled = disabledWhy !== undefined;
  const locked = lockedWhy !== undefined;
  return (
    <button
      type="button"
      data-place-key={placeKey}
      aria-pressed={on}
      aria-busy={pending || undefined}
      aria-disabled={disabled || locked || undefined}
      aria-describedby={disabledWhy ?? lockedWhy}
      onClick={disabled || locked ? undefined : onPress}
      className={cn(
        "t-micro flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border-2 border-edge-2 px-1 py-2 text-ink outline-none transition-[background-color,transform] duration-(--ca-dur-micro) focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-97 motion-reduce:active:scale-100",
        on === true && "border-ink bg-sel",
        disabled && "cursor-not-allowed opacity-50 active:scale-100",
      )}
    >
      <span aria-hidden className="flex size-5 items-center justify-center">
        {glyph}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

const PLACE_SHARE_WHY = "place-share-why";
const PLACE_RANKED_VISITED_WHY = "place-ranked-visited-why";

/**
 * The Visited tile (W3-3, FI3-17): one word, "Visited", pressed when the
 * place is visited. A place on one of your lists counts as visited (the
 * board's S6), so it is drawn pressed even before a visit is recorded, and
 * it can't be turned off while it's ranked (the sr-only reason says why).
 */
export const visitedTile = ({
  visited,
  ranked,
}: {
  visited: boolean;
  ranked: boolean;
}): { on: boolean; locked: boolean } => ({
  on: visited || ranked,
  locked: ranked,
});

/**
 * The four action tiles, in fixed slots (Places-Place rule 2, PLC-30): Want
 * to try, Visited, Favorite, Share. Favorite is the old title heart. A closed
 * place cannot be wanted (PLC-39); Share is off until the place is checked,
 * with the reason under the row (L1-18). A place you added has no Want to try
 * in the board's set: it is yours already, so slot 1 is left out.
 */
/**
 * The action row's first slot: Want to try until the place is visited (a
 * ranked place counts) or yours, then Add photo. A place of your own with no
 * photo path has no slot one (it can't go on Want to try).
 */
export const actionSlotOne = ({
  mine,
  visited,
  canAddPhoto,
}: {
  mine: boolean;
  visited: boolean;
  canAddPhoto: boolean;
}): "want-to-try" | "add-photo" | null => {
  if ((mine || visited) && canAddPhoto) return "add-photo";
  return mine ? null : "want-to-try";
};

export function PlaceActionsRow({
  placeId,
  placeName,
  visited,
  loved,
  wantToTry,
  onShare,
  closed = false,
  shareable = true,
  mine = false,
  ranked = false,
  onAddPhoto,
}: {
  placeId: string;
  placeName: string;
  visited: { on: boolean; pending: boolean; toggle: () => void };
  /** On one of the viewer's own lists: counts as visited (FI3-17). */
  ranked?: boolean;
  loved: { on: boolean; pending: boolean; toggle: () => void };
  wantToTry: boolean;
  onShare: () => void;
  closed?: boolean;
  /** False while the place is under review or not approved. */
  shareable?: boolean;
  mine?: boolean;
  /**
   * F-75: slot 1 turns to Add photo once visited (or ranked) or yours
   * (Places-Place: "Want to try (Add photo once visited or yours)").
   */
  onAddPhoto?: () => void;
}) {
  const want = useWantToTry({
    target: { kind: "PLACE", placeId },
    initial: wantToTry,
    name: placeName,
  });
  const visitTile = visitedTile({ visited: visited.on, ranked });
  const slotOne = actionSlotOne({
    mine,
    visited: visitTile.on,
    canAddPhoto: onAddPhoto !== undefined,
  });
  // MAP-18: a closed place can't go on the list; one that is on it comes off.
  const cantWant = closed && !want.saved && slotOne === "want-to-try";
  return (
    <div data-slot="place-actions" className="flex flex-col gap-2">
      {/* biome-ignore lint/a11y/useSemanticElements: a row of toggles, not a form; the boards' outline reads it as the Actions group. */}
      <div
        role="group"
        aria-label="Actions"
        className={cn(
          "grid gap-2",
          slotOne === null ? "grid-cols-3" : "grid-cols-4",
        )}
      >
        {slotOne === "add-photo" && onAddPhoto && (
          <ActionTile
            label="Add photo"
            onPress={onAddPhoto}
            glyph={<Camera strokeWidth={ICON_STROKE} className="size-5" />}
          />
        )}
        {slotOne === "want-to-try" && (
          <ActionTile
            label="Want to try"
            on={want.saved}
            pending={want.pending}
            onPress={() => void want.toggle()}
            disabledWhy={cantWant ? PLACE_CLOSED_WHY : undefined}
            placeKey="w"
            glyph={
              <WantToTry
                strokeWidth={ICON_STROKE}
                className={cn("size-5", want.saved && "fill-current")}
              />
            }
          />
        )}
        <ActionTile
          label="Visited"
          on={visitTile.on}
          pending={visited.pending}
          onPress={visited.toggle}
          placeKey="v"
          lockedWhy={visitTile.locked ? PLACE_RANKED_VISITED_WHY : undefined}
          glyph={<Check strokeWidth={ICON_STROKE} className="size-5" />}
        />
        <ActionTile
          label="Favorite"
          on={loved.on}
          pending={loved.pending}
          onPress={loved.toggle}
          placeKey="h"
          glyph={
            <Love
              strokeWidth={ICON_STROKE}
              className={cn("size-5", loved.on && "fill-current text-heart")}
            />
          }
        />
        <ActionTile
          label="Share"
          onPress={onShare}
          disabledWhy={shareable ? undefined : PLACE_SHARE_WHY}
          glyph={<ShareOut strokeWidth={ICON_STROKE} className="size-5" />}
        />
      </div>
      {!shareable && (
        <p id={PLACE_SHARE_WHY} className="t-cap m-0 text-center text-ink-2">
          Share opens once it’s checked
        </p>
      )}
      {visitTile.locked && (
        <p id={PLACE_RANKED_VISITED_WHY} className="sr-only">
          It’s on your list, so it counts as visited. Take it off the list to
          unmark it
        </p>
      )}
      {cantWant && (
        <p id={PLACE_CLOSED_WHY} className="t-cap m-0 text-center text-ink-2">
          It’s closed, so it can’t go on Want to try
        </p>
      )}
    </div>
  );
}

const PLACE_CLOSED_WHY = "place-closed-why";

/**
 * MAP-36: a phone number as Google writes the ones it gives: a North American
 * number stored as "+16125550199" reads "(612) 555-0199". Any other number
 * stays as it is.
 */
export const phoneWords = (phone: string): string => {
  const parts = /^\+?1(\d{3})(\d{3})(\d{4})$/.exec(phone.trim());
  return parts ? `(${parts[1]}) ${parts[2]}-${parts[3]}` : phone;
};

// ── Info ───────────────────────────────────────────────────────────────

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** An opening-hours point as "9:00 AM". */
function formatOpeningPoint(point: {
  hour?: number;
  minute?: number;
  time?: string;
}): string {
  // Google Places API (New): { hour, minute }
  if (point.hour != null) {
    const hours = point.hour;
    const minutes = String(point.minute ?? 0).padStart(2, "0");
    const period = hours >= 12 ? "PM" : "AM";
    const displayHours = hours > 12 ? hours - 12 : hours === 0 ? 12 : hours;
    return `${displayHours}:${minutes} ${period}`;
  }
  // Legacy format: { time: "0900" }
  if (point.time) return formatTimeString(point.time);
  return "";
}

type HourPeriod = {
  open: { day: number; hour?: number; minute?: number; time?: string };
  close?: { day: number; hour?: number; minute?: number; time?: string };
};

/** Each day's hours as printed lines, from either Google shape or a string. */
export const hoursLines = (hours: unknown): string[] => {
  if (typeof hours === "string") return hours === "" ? [] : [hours];
  if (!hours || typeof hours !== "object") return [];
  const h = hours as {
    weekdayDescriptions?: unknown;
    periods?: unknown;
  };
  if (
    Array.isArray(h.weekdayDescriptions) &&
    h.weekdayDescriptions.length > 0
  ) {
    return h.weekdayDescriptions.filter(
      (line): line is string => typeof line === "string",
    );
  }
  if (Array.isArray(h.periods)) {
    const byDay = new Map<number, HourPeriod[]>();
    for (const period of h.periods as HourPeriod[]) {
      const day = period.open.day;
      byDay.set(day, [...(byDay.get(day) ?? []), period]);
    }
    return DAY_NAMES.map((name, day) => {
      const periods = byDay.get(day);
      const text = periods
        ? periods
            .map(
              (p) =>
                `${formatOpeningPoint(p.open)}${p.close ? ` – ${formatOpeningPoint(p.close)}` : ""}`,
            )
            .join(", ")
        : "Closed";
      return `${name}: ${text}`;
    });
  }
  return [];
};

/** A tappable phone / website line. */
function ContactRow({
  icon: Icon,
  href,
  children,
}: {
  icon: typeof Phone;
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target={href.startsWith("tel:") ? undefined : "_blank"}
      rel="noopener noreferrer"
      className="t-body flex min-h-11 items-center gap-3 rounded-sm text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Icon
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-glyph"
      />
      <span className="min-w-0 truncate">{children}</span>
    </a>
  );
}

const websiteHref = (website: string): string =>
  /^https?:\/\//.test(website) ? website : `https://${website}`;

/**
 * Info: hours, then Call and Web only when the place has them (Places-Place
 * ruling 3). Nothing at all when there is nothing to say.
 */
export function PlaceInfoCard({
  hours,
  phone,
  website,
}: {
  hours: unknown;
  phone: string | null | undefined;
  website: string | null | undefined;
}) {
  const lines = hoursLines(hours);
  if (lines.length === 0 && !phone && !website) return null;
  return (
    <PlaceCard label="Info" data-slot="place-info">
      {lines.length > 0 && (
        <div className="flex gap-3">
          <Schedule
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="mt-0.5 size-5 shrink-0 text-glyph"
          />
          <ul className="flex flex-col gap-1">
            {lines.map((line) => (
              <li key={line} className="t-body tabular text-ink">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      {phone && (
        <ContactRow icon={Phone} href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
          {phoneWords(phone)}
        </ContactRow>
      )}
      {website && (
        <ContactRow icon={Public} href={websiteHref(website)}>
          {website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
        </ContactRow>
      )}
    </PlaceCard>
  );
}
