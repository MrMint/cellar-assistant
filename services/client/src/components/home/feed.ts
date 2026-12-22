/**
 * The Activity feed's rows (J-7; Shell-Home "Feed", Landing "end"): the
 * viewer's and friends' events from `me.friendsFeed`, through `/search`'s
 * adapter (`activityEntryFromNode`) for the item's name, picture and link.
 *
 * A row is the board's: an eyebrow of who and the verb ("Maya Chen checked
 * in"), the thing's name, and a meta line of the verdict (stars or the rank
 * chip), the day and where ("Today · Hollow Oak Brewing"). Several check-ins
 * by one person on one day are one row at the newest of them ("You checked
 * in 2"), naming the items; rankings on one list in one day are one row
 * naming the list ("You ranked 65", FRESH-25). Ratings and adds are never
 * grouped (lead rulings, 2026-12-06), except that copies of one item added
 * that day are one row, "You added 2" (F-65), whatever cellars they are in
 * now: a move is not news (V1-24). A round shared by
 * people with nothing else that day is one row naming them ("You and Sam Lee
 * checked in"). Grouping runs over everything loaded, so a day a page
 * boundary cut in two joins up when the next page lands, and says no number
 * until then (HOME-6, V3-15).
 *
 * Pure — `feed.test.ts`.
 */

import { type Band, bandName } from "@/components/app/parts/Rank";
import { dateFactOptions } from "@/components/common/Timestamp";
import type { ActivityEntry, ActivitySave } from "@/components/search/adapter";
import { activityEntryFromNode } from "@/components/search/adapter";
import type { ResultOf } from "@/lib/api/graphql";
import type { HomeFriendsFeedQuery } from "./queries";

/** L44: what a Made-it log whose recipe was deleted names. */
export { DELETED_RECIPE_NAME } from "@/components/search/adapter";

export type FeedNode = NonNullable<
  ResultOf<typeof HomeFriendsFeedQuery>["me"]
>["friendsFeed"]["edges"][number]["node"];

export {
  ACTIVITY_CHIPS,
  type ActivityChip,
  AUTHOR_CHIPS,
  AUTHORS_OF_CHIP,
  type AuthorChip,
  activityChipsOf,
  activityHref,
  chipLabel,
  type FeedAuthors,
  type FeedKind,
  KINDS_OF_CHIP,
} from "./activity-chips";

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
  /** The table a shared check-in was at, the same on each drinker's row. */
  readonly round?: string | null;
  /** MC-feed: the viewer's own row (`authors: ALL | VIEWER`), named "You". */
  readonly own?: boolean;
};

const isBand = (value: number | null | undefined): value is Band =>
  value === 1 || value === 2 || value === 3 || value === 4 || value === 5;

/** One occasion has one time, one thing and one set of people. */
const roundOf = (node: FeedNode, entry: ActivityEntry): string | null => {
  const others = node.checkIn?.companionIds ?? [];
  if (others.length === 0) return null;
  const people = [entry.userId, ...others].sort().join(",");
  return `${entry.timestamp}|${entry.itemHref}|${people}`;
};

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
        round: roundOf(node, entry),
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
  /** Newest first; more than one for a day's check-ins or a list's rankings. */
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
  /** The entries with their place, cellar and band: the day pane's rows. */
  readonly sources: readonly FeedEntry[];
  /** More of this group may be on a page not loaded yet: it says no count. */
  readonly more: boolean;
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

/** A group's verb: "made" only when all of it was (HOME-7). */
const groupVerb = (group: readonly FeedEntry[], first: FeedEntry): string =>
  verbWord(group.find((entry) => !entry.made) ?? first);

/** "You and Sam Lee", "You, Sam Lee and Ana". */
const namesLine = (names: readonly string[]): string =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const personOf = (entry: FeedEntry): string =>
  entry.own === true ? "You" : entry.entry.userName || "A friend";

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
  // V1-24: bottles moved apart since are in no one cellar.
  const cellars = new Set(group.map((e) => e.target?.id));
  return cellars.size === 1 ? (first.target?.name ?? null) : null;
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
  more = false,
  who?: string,
): FeedRow => {
  const [first] = group;
  if (first === undefined) throw new Error("an empty row");
  const { entry } = first;
  const own = first.own === true;
  const person = who ?? personOf(first);
  // F-65: copies of one item added together are one thing, not a day.
  const copies = entry.kind === "added" && group.length > 1;
  const many = group.length > 1 && !copies;
  // FRESH-25: a list's rankings name the list and go to it.
  const list = many && entry.kind === "tier-listed" ? first.target : null;
  const count = group.length > 1 && !more ? ` ${group.length}` : "";
  return {
    id: entry.id,
    kind: entry.kind,
    verb: verbOf(first),
    userId: entry.userId,
    own,
    timestamp: entry.timestamp,
    entries: copies ? [entry] : group.map((e) => e.entry),
    who: person,
    eyebrow: `${person} ${groupVerb(group, first)}${count}`,
    title: list?.name ?? distinctNames(group).join(", "),
    verdict: many ? null : verdictOf(first),
    where: list === null ? whereOf(group) : null,
    // A grouped check-in row opens its day view; a single one its item.
    href:
      list?.href ??
      (many
        ? dayViewHref(entry.userId, dayOf(entry.timestamp))
        : entry.itemHref),
    save: !many && !own ? (entry.save ?? null) : null,
    sources: group,
    more: more && group.length > 1,
  };
};

/**
 * The feed, newest first, as rows: each person's check-ins on one day fold
 * into one row at the newest of them, and so do their rankings on one list;
 * everything else is a row of its own. `more` says older events are not
 * loaded yet, so the oldest day here may be cut short.
 * `dayOf` keys the day: {@link utcDay} for the server render and the first
 * client pass, {@link localDay} once mounted.
 */
export const groupRows = (
  entries: readonly FeedEntry[],
  dayOf: (iso: string) => string = utcDay,
  more = false,
): FeedRow[] => {
  const groups: FeedEntry[][] = [];
  const days = new Map<string, FeedEntry[]>();
  for (const entry of entries) {
    const { kind } = entry.entry;
    if (
      kind === "reviewed" ||
      (kind === "tier-listed" && entry.target === null)
    ) {
      groups.push([entry]);
      continue;
    }
    const day = `${entry.entry.userId}|${dayOf(entry.entry.timestamp)}`;
    // F-65 (W-a-14): an add of quantity 2 is two events, one per bottle;
    // they fold when they are the same item that day, in any cellar (V1-24).
    // Different items stay rows of their own (lead rulings, 2026-12-06).
    const key =
      kind === "drank"
        ? day
        : kind === "tier-listed"
          ? `${day}|ranked|${entry.target?.id ?? ""}`
          : `${day}|added|${entry.entry.itemHref}`;
    const group = days.get(key);
    if (group === undefined) {
      const fresh = [entry];
      days.set(key, fresh);
      groups.push(fresh);
    } else {
      group.push(entry);
    }
  }
  // A round whose drinkers have nothing else that day: one row, not one each.
  const rounds = new Map<string, FeedEntry[]>();
  const roundOfGroup = (group: readonly FeedEntry[]) =>
    group.length === 1 ? (group[0]?.round ?? null) : null;
  for (const group of groups) {
    const round = roundOfGroup(group);
    if (round !== null)
      rounds.set(round, [...(rounds.get(round) ?? []), ...group]);
  }
  const last = entries.at(-1);
  const cutDay =
    more && last !== undefined ? dayOf(last.entry.timestamp) : null;
  return groups.flatMap((group) => {
    const table = rounds.get(roundOfGroup(group) ?? "") ?? [];
    if (table.length > 1) {
      if (table[0] !== group[0]) return [];
      const people = [...table].sort(
        (a, b) => Number(b.own === true) - Number(a.own === true),
      );
      return [
        rowOf(
          people.slice(0, 1),
          dayOf,
          false,
          namesLine(people.map(personOf)),
        ),
      ];
    }
    const [first] = group;
    const cut = first !== undefined && dayOf(first.entry.timestamp) === cutDay;
    return [rowOf(group, dayOf, cut)];
  });
};

/**
 * One row per entry, never folded: the day view (H5-29), and the Rated chip,
 * where a folded day would hide the stars (HOME-8).
 */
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

/** Home shows this many rows, then See all (Landing "end", HOM-67). */
export const HOME_FEED_ROWS = 6;

/**
 * From `md` Home's Activity runs to 13 rows, then See all activity
 * (Home-desktop `home-more`: the column is taller).
 */
export const HOME_FEED_ROWS_DESKTOP = 13;

/** A grouped row: a day's check-ins, which the 440 pane opens (DSA-13). */
export const isDayRow = (row: FeedRow): boolean =>
  row.kind === "drank" && row.entries.length > 1;

/**
 * The day pane's head (Home-desktop `activity`): "Today · You" over
 * "2 check-ins" ("Check-ins" while more may load), and the places they were had at, each once.
 */
export const dayPaneHead = (
  row: FeedRow,
  now: number,
): {
  readonly eyebrow: string;
  readonly title: string;
  readonly places: string;
} => {
  const day = dayWord(row.timestamp, now);
  const count = row.sources.length;
  const places = Array.from(
    new Set(
      row.sources
        .map((source) => source.place)
        .filter((place): place is string => place !== null && place !== ""),
    ),
  );
  return {
    eyebrow: [day, row.who].filter((part) => part !== "").join(" · "),
    title: row.more
      ? "Check-ins"
      : `${count} check-in${count === 1 ? "" : "s"}`,
    places: places.join(" · "),
  };
};

/** "7:53 PM": a check-in's time in the browser's zone (after mount only). */
export const timeOfDay = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
};
