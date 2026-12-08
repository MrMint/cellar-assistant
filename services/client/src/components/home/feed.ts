/**
 * The Activity feed's rows (J-7; Shell-Home "Feed", Landing "end"): the
 * viewer's and friends' events from `me.friendsFeed`, through `/search`'s
 * adapter (`activityEntryFromNode`) for the item's name, picture and link.
 *
 * A row is the board's: an eyebrow of who and the verb ("Maya Chen checked
 * in"), the thing's name, and a meta line of the verdict (stars or the rank
 * chip), the day and where ("Today · Hollow Oak Brewing"). Several check-ins
 * by one person on one day are one row at the newest of them ("You checked
 * in 2"), naming the items; ratings, adds and rankings are never grouped
 * (lead rulings, 2026-12-06). Grouping runs over everything loaded, so a day
 * a page boundary cut in two joins up when the next page lands.
 *
 * Pure — `feed.test.ts`.
 */

import { type Band, bandName } from "@/components/app/parts/Rank";
import { dateFactOptions } from "@/components/common/Timestamp";
import type { ActivityEntry, ActivitySave } from "@/components/search/adapter";
import { activityEntryFromNode } from "@/components/search/adapter";
import type { ResultOf, VariablesOf } from "@/lib/api/graphql";
import type { HomeFriendsFeedQuery } from "./queries";

/** L44: what a Made-it log whose recipe was deleted names. */
export { DELETED_RECIPE_NAME } from "@/components/search/adapter";

export type FeedNode = NonNullable<
  ResultOf<typeof HomeFriendsFeedQuery>["me"]
>["friendsFeed"]["edges"][number]["node"];

type FeedVariables = VariablesOf<typeof HomeFriendsFeedQuery>;
/** `friendsFeed(authors:)`: ALL, VIEWER or FRIENDS. */
export type FeedAuthors = NonNullable<FeedVariables["authors"]>;
/** `friendsFeed(kinds:)`'s element. */
export type FeedKind = NonNullable<FeedVariables["kinds"]>[number];

/** One feed row, with what a burst groups by. */
export type FeedEntry = {
  readonly entry: ActivityEntry;
  /** The cellar (ADDED) or list (TIER_LISTED) it went into. */
  readonly target: {
    readonly id: string;
    readonly name: string;
    readonly href: string;
  } | null;
  /** CHECKED_IN: the place it was had at, or null. */
  readonly place: string | null;
  /** TIER_LISTED: the entry's band (1–5), or null. */
  readonly band: Band | null;
  /**
   * ux-c L08: a "Made it" log — a recipe, not an item ("Sam made Negroni").
   * `activityEntryFromNode` builds them (H-12): the recipe stands for the item.
   */
  readonly made: boolean;
  /** MC-feed: the viewer's own row (`authors: ALL | VIEWER`), named "You". */
  readonly own?: boolean;
};

const isBand = (value: number | null | undefined): value is Band =>
  value === 1 || value === 2 || value === 3 || value === 4 || value === 5;

/** The feed's nodes as entries, skipping any whose edge the server nulled. */
/**
 * How a chip resets the feed (W-10): drop the rows held and read the first
 * page from the network. A page graphcache kept from an earlier visit with
 * the same arguments is stale by every event since, so "back to All" used to
 * show a list missing its newest rows.
 */
export const FEED_RESET = { clear: true, fresh: true } as const;

/**
 * Each event once, in the order given: pages are merged by id, so an event a
 * page boundary or a re-read hands back twice is one row, never two.
 */
export const feedEntriesFromNodes = (
  nodes: readonly FeedNode[],
  viewerId: string | null,
): FeedEntry[] => {
  const seen = new Set<string>();
  const unique = nodes.filter((node) => {
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    return true;
  });
  return unique.flatMap((node): FeedEntry[] => {
    const entry = activityEntryFromNode(node, viewerId);
    if (entry === null) return [];
    const list = node.tierListItem?.tierList ?? null;
    const target =
      node.kind === "ADDED" && node.cellar !== null
        ? {
            id: node.cellar.id,
            name: node.cellar.name,
            href: `/cellars/${node.cellar.id}/items`,
          }
        : node.kind === "TIER_LISTED" && list !== null
          ? { id: list.id, name: list.name, href: `/tier-lists/${list.id}` }
          : null;
    return [
      {
        entry,
        target,
        place:
          node.checkIn?.place === null || node.checkIn?.place === undefined
            ? null
            : (node.checkIn.place.displayName ?? node.checkIn.place.name),
        band: isBand(node.tierListItem?.band) ? node.tierListItem.band : null,
        made: entry.kind === "drank" && entry.itemType === "RECIPE",
        own: viewerId !== null && entry.userId === viewerId,
      },
    ];
  });
};

/** What sits first on a row's meta line: someone's stars, or a rank chip. */
export type FeedVerdict =
  | {
      readonly kind: "stars";
      readonly value: number;
      /** The viewer's own stars are gold; a friend's are ink-2. */
      readonly own: boolean;
    }
  | {
      readonly kind: "rank";
      readonly rank: number;
      readonly band: Band | null;
    };

/** The kind glyph's badge on the thumb: what happened. */
export type FeedVerb = "checked-in" | "rated" | "added" | "ranked";

export type FeedRow = {
  /** The newest entry's id — stable as older pages join the row. */
  readonly id: string;
  readonly kind: ActivityEntry["kind"];
  readonly verb: FeedVerb;
  readonly userId: string;
  readonly own: boolean;
  /** The newest entry's instant. */
  readonly timestamp: string;
  /** Newest first; more than one only for a day's check-ins. */
  readonly entries: readonly ActivityEntry[];
  /** "You", or the person's name: the day view's header names them. */
  readonly who: string;
  /** "You checked in 2", "Maya Chen rated". */
  readonly eyebrow: string;
  /** The thing's name; a group's names, each once, comma-separated. */
  readonly title: string;
  readonly verdict: FeedVerdict | null;
  /** The place, cellar or list after the day; null when there is none. */
  readonly where: string | null;
  /** Where the row goes; "" when nowhere (a deleted recipe, L44). */
  readonly href: string;
  /** A friend's single row keeps the bookmark; every other row a chevron. */
  readonly save: ActivitySave | null;
};

/** A day key in UTC: what the server and the first render agree on. */
export const utcDay = (iso: string): string => iso.slice(0, 10);

/** A day key in the browser's own time zone, once mounted. */
export const localDay = (iso: string): string => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * KIT 3.4 `dateAgo`: "Today", "Yesterday", "4 days ago" for the rest of
 * the week, then the date ("Nov 25", with the year when not this one).
 * Calendar days in the browser's zone; call it with a `now` read after
 * mount, never during the server render.
 */
export const dayWord = (iso: string, now: number): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const midnight = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(date)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  // Only ever called with a `now` read after mount (see the doc above), so
  // the browser's locale never meets the server's render.
  return new Intl.DateTimeFormat(
    undefined,
    dateFactOptions(date, new Date(now)),
  ).format(date);
};

const verbOf = (entry: FeedEntry): FeedVerb => {
  switch (entry.entry.kind) {
    case "drank":
      return "checked-in";
    case "reviewed":
      return "rated";
    case "added":
      return "added";
    case "tier-listed":
      return "ranked";
  }
};

const verbWord = (entry: FeedEntry): string => {
  switch (entry.entry.kind) {
    case "drank":
      return entry.made ? "made" : "checked in";
    case "reviewed":
      return entry.entry.score === null ? "reviewed" : "rated";
    case "added":
      return "added";
    case "tier-listed":
      return "ranked";
  }
};

/** Each name once, newest first. */
const distinctNames = (entries: readonly FeedEntry[]): string[] =>
  Array.from(new Set(entries.map((e) => e.entry.itemName)));

const verdictOf = (entry: FeedEntry): FeedVerdict | null => {
  const { entry: e } = entry;
  const own = entry.own === true;
  if ((e.kind === "reviewed" || e.kind === "drank") && e.score !== null) {
    return { kind: "stars", value: e.score, own };
  }
  if (e.kind === "tier-listed") {
    return { kind: "rank", rank: e.rank, band: entry.band };
  }
  return null;
};

const whereOf = (group: readonly FeedEntry[]): string | null => {
  const [first] = group;
  if (first === undefined) return null;
  if (first.entry.kind === "drank") {
    const places = new Set(group.map((e) => e.place));
    return places.size === 1 ? first.place : null;
  }
  if (first.entry.kind === "tier-listed") {
    const parts = [
      first.band === null ? null : bandName(first.band),
      first.target?.name ?? null,
    ].filter((part): part is string => part !== null && part !== "");
    return parts.length === 0 ? null : parts.join(" · ");
  }
  return first.target?.name ?? null;
};

/**
 * "2026-12-7" (a {@link localDay} key) or "2026-12-07" as "2026-12-07": the
 * day view's `day=` parameter.
 */
const paddedDay = (key: string): string =>
  key
    .split("-")
    .map((part, index) => (index === 0 ? part : part.padStart(2, "0")))
    .join("-");

/**
 * The day view (Landing "Doors", H5-29): `/activity` scoped to one person
 * and one calendar day, the day the grouped row was keyed by.
 */
export const dayViewHref = (userId: string, day: string): string =>
  `/activity?${new URLSearchParams({ person: userId, day: paddedDay(day) })}`;

const rowOf = (
  group: readonly FeedEntry[],
  dayOf: (iso: string) => string = utcDay,
): FeedRow => {
  const [first] = group;
  if (first === undefined) throw new Error("an empty row");
  const { entry } = first;
  const own = first.own === true;
  const who = own ? "You" : entry.userName || "A friend";
  const many = group.length > 1;
  return {
    id: entry.id,
    kind: entry.kind,
    verb: verbOf(first),
    userId: entry.userId,
    own,
    timestamp: entry.timestamp,
    entries: group.map((e) => e.entry),
    who,
    eyebrow: `${who} ${verbWord(first)}${many ? ` ${group.length}` : ""}`,
    title: distinctNames(group).join(", "),
    verdict: many ? null : verdictOf(first),
    where: whereOf(group),
    // A grouped check-in row opens its day view; a single one its item.
    href: many
      ? dayViewHref(entry.userId, dayOf(entry.timestamp))
      : entry.itemHref,
    save: !many && !own ? (entry.save ?? null) : null,
  };
};

/**
 * The feed, newest first, as rows: each person's check-ins on one day fold
 * into one row at the newest of them; everything else is a row of its own.
 * `dayOf` keys the day: {@link utcDay} for the server render and the first
 * client pass, {@link localDay} once mounted.
 */
export const groupRows = (
  entries: readonly FeedEntry[],
  dayOf: (iso: string) => string = utcDay,
): FeedRow[] => {
  const groups: FeedEntry[][] = [];
  const days = new Map<string, FeedEntry[]>();
  for (const entry of entries) {
    if (entry.entry.kind !== "drank") {
      groups.push([entry]);
      continue;
    }
    const key = `${entry.entry.userId}|${dayOf(entry.entry.timestamp)}`;
    const group = days.get(key);
    if (group === undefined) {
      const fresh = [entry];
      days.set(key, fresh);
      groups.push(fresh);
    } else {
      group.push(entry);
    }
  }
  return groups.map((group) => rowOf(group, dayOf));
};

/** The day view's rows: one per entry, never folded (H5-29). */
export const singleRows = (entries: readonly FeedEntry[]): FeedRow[] =>
  entries.map((entry) => rowOf([entry]));

const DAY_PARAM = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The day view's window: a "yyyy-mm-dd" as the browser's own midnight to the
 * next, as ISO instants for `friendsFeed(from:, until:)`. Null for anything
 * that is not a real calendar day. Call it after mount: the zone is the
 * browser's.
 */
export const localDayWindow = (
  day: string,
): { from: string; until: string } | null => {
  const match = DAY_PARAM.exec(day);
  if (match === null) return null;
  const [year, month, date] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const start = new Date(year, month - 1, date);
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month - 1 ||
    start.getDate() !== date
  ) {
    return null;
  }
  const end = new Date(year, month - 1, date + 1);
  return { from: start.toISOString(), until: end.toISOString() };
};

/**
 * The row's accessible name (Landing § Accessibility): verb, name, stars,
 * day — "You checked in, Kenya Nyeri, your stars 4, Today". A group says
 * where it goes.
 */
export const rowLabel = (row: FeedRow, day: string): string => {
  const verdict =
    row.verdict === null
      ? null
      : row.verdict.kind === "stars"
        ? `${row.own ? "your" : "their"} stars ${row.verdict.value}`
        : `#${row.verdict.rank}`;
  const head =
    row.entries.length > 1
      ? `${row.eyebrow}, ${day === "" ? "" : `${day}: `}${row.title}`
      : row.eyebrow;
  return [
    head,
    row.entries.length > 1 ? null : row.title,
    verdict,
    row.entries.length > 1 ? null : day === "" ? null : day,
    row.where,
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(", ");
};

/**
 * The feed's chips (O-5, RA-19(2), L47): whose activity, mapped to
 * `friendsFeed(authors:)`. Home and `/activity` both read `ALL` first.
 */
export const AUTHOR_CHIPS = ["All", "You", "Friends"] as const;
export type AuthorChip = (typeof AUTHOR_CHIPS)[number];
export const AUTHORS_OF_CHIP = {
  All: "ALL",
  You: "VIEWER",
  Friends: "FRIENDS",
} as const satisfies Record<AuthorChip, FeedAuthors>;

/**
 * `/activity`'s kind chips (L47: they live there alone): what kind of thing
 * happened, mapped to `friendsFeed(kinds:)` so the filter pages with the
 * feed. "Had" is a logged drink; "Rated" a review.
 */
export const ACTIVITY_CHIPS = [
  "All",
  "Rated",
  "Ranked",
  "Had",
  "Added",
] as const;
export type ActivityChip = (typeof ACTIVITY_CHIPS)[number];
export const KINDS_OF_CHIP = {
  All: [],
  Rated: ["REVIEWED"],
  Ranked: ["TIER_LISTED"],
  Had: ["CHECKED_IN"],
  Added: ["ADDED"],
} as const satisfies Record<ActivityChip, readonly FeedKind[]>;

/**
 * `/activity`'s chips from its URL (H5-118): `?who=you|friends` and
 * `?kind=rated|ranked|had|added`, so a door can open the page already
 * narrowed (Me's check-ins tile: your own check-ins). Anything else is All.
 */
export const activityChipsOf = (params: {
  who?: string | string[];
  kind?: string | string[];
}): { author: AuthorChip; chip: ActivityChip } => {
  const pick = <T extends string>(
    value: string | string[] | undefined,
    from: readonly T[],
  ): T | undefined =>
    typeof value === "string"
      ? from.find((name) => name.toLowerCase() === value.toLowerCase())
      : undefined;
  return {
    author: pick(params.who, AUTHOR_CHIPS) ?? "All",
    chip: pick(params.kind, ACTIVITY_CHIPS) ?? "All",
  };
};

/** The `/activity` URL that opens on these chips; plain when both are All. */
export const activityHref = (
  author: AuthorChip,
  chip: ActivityChip,
): string => {
  const query = new URLSearchParams();
  if (author !== "All") query.set("who", author.toLowerCase());
  if (chip !== "All") query.set("kind", chip.toLowerCase());
  const search = query.toString();
  return search === "" ? "/activity" : `/activity?${search}`;
};

/** Home shows this many rows, then See all (Landing "end", HOM-67). */
export const HOME_FEED_ROWS = 6;
