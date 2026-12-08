/**
 * The cellar list's model (C1; boards combined/Cellar-flow and
 * areas/Cellars-Shelves): what one tile shows, the arrangements of the
 * Arrange sheet, the kind and Open filters with their counts, the letters of
 * "Jump to a letter", and the shelves. Pure, so every rule here is tested
 * without a page.
 *
 * The list holds the whole cellar (the server page reads every page), so
 * every arrangement is a sort or a grouping of the same bottles: the API
 * sorts by none of maker, style or the owner's rating.
 */

import {
  type ApiItemType,
  ITEM_TYPES,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import type { LabelPlateData } from "@/lib/items/label-plate";

/** One tile: a bottle group (identical bottles are one tile with ×N). */
export type ListBottle = {
  /** The lead bottle's id: the tile's key and its page. */
  key: string;
  itemId: string;
  type: ApiItemType;
  name: string;
  maker: string | null;
  /** The maker's id, for the by-maker group's door to its page (CEL-28). */
  makerId: string | null;
  /** "2016", "NV" for a non-vintage wine; null when it has none. */
  year: string | null;
  style: string | null;
  photoUrl: string | null;
  /** The photo's stored placeholder, blurred while it loads. */
  photoPlaceholder: string | null;
  plate: LabelPlateData | null;
  /** The owner's own rating, or null when not rated. */
  rating: number | null;
  /**
   * F-126: the cellar owner's rating, which a friend's shelf shows in place
   * of `rating` (the viewer's own). Absent where the read does not carry it.
   */
  ownerRating?: number | null;
  publicScore: number | null;
  publicCount: number | null;
  favorite: boolean;
  /** The lead bottle is open (not sealed, not finished). */
  open: boolean;
  /** What is left of the lead bottle, 0 to 100. */
  percent: number;
  /** ×N: how many identical bottles the tile stands for. */
  count: number;
  /** How a search found it: by name, or by meaning ("Similar"). */
  match: "NAME" | "MEANING" | null;
  /** The owner's note, as words, for the wide tile. */
  note: string | null;
  noteDate: string | null;
  addedAt: string | null;
  href: string;
};

/**
 * The API order a shelf reads in: by name, except Activity, which only the
 * server can order (the latest check-in is not on the tile).
 */
export const listSortOf = (
  sort: string | null | undefined,
): "NAME_ASC" | "ACTIVITY_DESC" =>
  parseArrangement(sort) === "activity" ? "ACTIVITY_DESC" : "NAME_ASC";

/**
 * MC-pager: a tile's link with the shelf it came from and its order, so the
 * item page's Previous/Next walks the shelf (`?from=<cellarId>&sort=<sort>`).
 */
export const shelfItemHref = (
  href: string,
  cellarId: string,
  arrangement: Arrangement,
): string =>
  `${href}${href.includes("?") ? "&" : "?"}from=${encodeURIComponent(cellarId)}&sort=${arrangement}`;

/* ------------------------------------------------------------------ */
/* Arrangements                                                        */
/* ------------------------------------------------------------------ */

export const ARRANGEMENTS = [
  { value: "a-z", label: "Name, A to Z", short: "A–Z", group: "order" },
  { value: "maker", label: "By maker", short: "Maker", group: "order" },
  { value: "style", label: "By style", short: "Style", group: "order" },
  { value: "shelves", label: "Shelves", short: "Shelves", group: "order" },
  { value: "newest", label: "Newest first", short: "Newest", group: "sort" },
  {
    value: "activity",
    label: "Latest activity first",
    short: "Activity",
    group: "sort",
  },
  {
    value: "rating",
    label: "My rating, best first",
    short: "Top rated",
    group: "sort",
  },
  {
    value: "unrated",
    label: "Not rated yet first",
    short: "Unrated",
    group: "sort",
  },
  {
    value: "least-left",
    label: "Least left first",
    short: "Least left",
    group: "sort",
  },
] as const;

export type Arrangement = (typeof ARRANGEMENTS)[number]["value"];
export const DEFAULT_ARRANGEMENT: Arrangement = "a-z";

/**
 * A `?sort=` value → an arrangement. The old sort chip's values still land
 * somewhere sensible ("recent" was Recently added, "almost-empty" Almost
 * empty); "open" (Open first) becomes the default, with Open a filter now.
 */
export const parseArrangement = (
  value: string | null | undefined,
): Arrangement => {
  if (value === "recent") return "newest";
  if (value === "almost-empty") return "least-left";
  return (
    ARRANGEMENTS.find((entry) => entry.value === value)?.value ??
    DEFAULT_ARRANGEMENT
  );
};

export const arrangementOf = (value: Arrangement) =>
  ARRANGEMENTS.find((entry) => entry.value === value) ?? ARRANGEMENTS[0];

const collator = new Intl.Collator("en", {
  sensitivity: "base",
  numeric: true,
});

const byName = (a: ListBottle, b: ListBottle): number =>
  collator.compare(a.name, b.name) || a.key.localeCompare(b.key);

const time = (iso: string | null): number => {
  if (iso === null) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** One run of tiles under an optional header (a maker, a style). */
export type ListSection = {
  key: string;
  /** The header; absent for a plain sorted list. */
  title?: string;
  count: number;
  /** The owner's average rating over the rated bottles in it. */
  average: number | null;
  /** A maker group's door: the maker's page (CEL-28). */
  href?: string;
  bottles: readonly ListBottle[];
};

/** The owner's average over the rated ones, or null when none is rated. */
export const averageRating = (
  bottles: readonly ListBottle[],
): number | null => {
  const rated = bottles.filter((b) => b.rating !== null);
  if (rated.length === 0) return null;
  const sum = rated.reduce((total, b) => total + (b.rating ?? 0), 0);
  return Math.round((sum / rated.length) * 10) / 10;
};

/** The bottles in one sort order (the sort arrangements, and A–Z). */
export const sortBottles = (
  bottles: readonly ListBottle[],
  arrangement: Arrangement,
): ListBottle[] => {
  const list = [...bottles];
  switch (arrangement) {
    case "newest":
      return list.sort(
        (a, b) => time(b.addedAt) - time(a.addedAt) || byName(a, b),
      );
    case "rating":
      return list.sort(
        (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byName(a, b),
      );
    case "unrated":
      return list.sort(
        (a, b) =>
          Number(a.rating !== null) - Number(b.rating !== null) || byName(a, b),
      );
    case "least-left":
      return list.sort((a, b) => a.percent - b.percent || byName(a, b));
    case "activity":
      // CEL-26: the server read the shelf by its latest check-in
      // (ACTIVITY_DESC, never-logged last); keep that order.
      return list;
    default:
      return list.sort(byName);
  }
};

/** The name "Others" collects groups of one (Shelves ruling 3). */
export const OTHERS = "Others";

/**
 * Groups by a key (maker or style): groups A to Z by their name, each sorted
 * by name; groups of one drink, and bottles with no key, join "Others" at
 * the end (Shelves ruling 3).
 */
const groupBy = (
  bottles: readonly ListBottle[],
  keyOf: (bottle: ListBottle) => string | null,
  doorOf?: (members: readonly ListBottle[]) => string | undefined,
): ListSection[] => {
  const groups = new Map<string, ListBottle[]>();
  const others: ListBottle[] = [];
  for (const bottle of bottles) {
    const key = keyOf(bottle)?.trim() ?? "";
    if (key === "") {
      others.push(bottle);
      continue;
    }
    const found =
      Array.from(groups.keys()).find(
        (name) => collator.compare(name, key) === 0,
      ) ?? key;
    groups.set(found, [...(groups.get(found) ?? []), bottle]);
  }
  const sections: ListSection[] = [];
  for (const [title, members] of Array.from(groups.entries()).sort(([a], [b]) =>
    collator.compare(a, b),
  )) {
    if (members.length < 2) {
      others.push(...members);
      continue;
    }
    const sorted = members.sort(byName);
    sections.push({
      key: `g:${title}`,
      title,
      count: sorted.length,
      average: averageRating(sorted),
      href: doorOf?.(sorted),
      bottles: sorted,
    });
  }
  if (others.length > 0) {
    const sorted = others.sort(byName);
    sections.push({
      key: "g:\0others",
      title: OTHERS,
      count: sorted.length,
      // CEL-30: the board draws no average on Others.
      average: null,
      bottles: sorted,
    });
  }
  return sections;
};

/**
 * A name under its maker's head, without the maker (CEL-29): "Weingut
 * Lindenhof Alte Reben" under "Weingut Lindenhof" reads "Alte Reben". A
 * name that is the maker alone, or does not start with it, stays whole.
 */
export const withoutMaker = (name: string, maker: string): string => {
  const head = maker.trim();
  if (head === "" || name.length <= head.length) return name;
  const start = name.slice(0, head.length);
  const rest = name.slice(head.length);
  if (collator.compare(start, head) !== 0 || !/^[\s,:–—-]/.test(rest))
    return name;
  const trimmed = rest.replace(/^[\s,:–—-]+/, "");
  return trimmed === "" ? name : trimmed;
};

/**
 * The list as the arrangement draws it: one untitled section for a sort,
 * one section per maker or style for a grouping. Shelves are drawn by
 * `shelvesOf`; here they fall back to A–Z.
 */
export const arrange = (
  bottles: readonly ListBottle[],
  arrangement: Arrangement,
): ListSection[] => {
  if (arrangement === "maker") {
    return groupBy(
      bottles,
      (b) => b.maker,
      (members) => {
        const id = members.find((b) => b.makerId !== null)?.makerId;
        return id ? `/makers/${encodeURIComponent(id)}` : undefined;
      },
    ).map((section) =>
      section.title === OTHERS
        ? section
        : {
            ...section,
            bottles: section.bottles
              .map((b) => ({
                ...b,
                name: withoutMaker(b.name, section.title ?? ""),
              }))
              .sort(byName),
          },
    );
  }
  if (arrangement === "style") return groupBy(bottles, (b) => b.style);
  if (bottles.length === 0) return [];
  const sorted = sortBottles(bottles, arrangement);
  return [
    {
      key: "all",
      count: sorted.length,
      average: averageRating(sorted),
      bottles: sorted,
    },
  ];
};

/**
 * The "Added today" rail (ADD-67, RSH-3): bottles added on `now`'s local
 * day, newest first. Read after mount, so the server and the browser never
 * disagree about the day.
 */
export const addedTodayOf = (
  bottles: readonly ListBottle[],
  now: number,
): ListBottle[] => {
  const today = new Date(now);
  const sameDay = (iso: string | null): boolean => {
    if (iso === null) return false;
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return false;
    const d = new Date(t);
    return (
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate()
    );
  };
  return bottles
    .filter((b) => sameDay(b.addedAt))
    .sort((a, b) => time(b.addedAt) - time(a.addedAt) || byName(a, b));
};

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

/** The count strip's value: a kind, Open, or nothing. */
export type ListFilter = ApiItemType | "OPEN" | null;

export const parseListFilter = (
  types: readonly string[],
  open: string | null | undefined,
): ListFilter => {
  if (open === "1") return "OPEN";
  const type = types.find((t): t is ApiItemType =>
    (ITEM_TYPES as readonly string[]).includes(t),
  );
  return type ?? null;
};

export const filterBottles = (
  bottles: readonly ListBottle[],
  filter: ListFilter,
): readonly ListBottle[] => {
  if (filter === null) return bottles;
  if (filter === "OPEN") return bottles.filter((b) => b.open);
  return bottles.filter((b) => b.type === filter);
};

/**
 * The kinds in the owner's order (amendments: Beer, Wine, Spirit, Coffee,
 * Tea, Sake); a kind with none is hidden by the strip.
 */
export const KIND_ORDER: readonly ApiItemType[] = [
  "BEER",
  "WINE",
  "SPIRIT",
  "COFFEE",
  "TEA",
  "SAKE",
];

/**
 * The strip's cells: Open, then each kind, counted over the bottles shown
 * (a search's matches, not the whole cellar: Shelves ruling 3). Bottles,
 * not tiles: a ×2 tile counts two.
 */
export const stripCounts = (
  bottles: readonly ListBottle[],
): {
  open: { value: "OPEN"; label: string; count: number };
  kinds: { value: ApiItemType; label: string; count: number }[];
} => ({
  open: {
    value: "OPEN",
    label: "Open",
    count: bottles.filter((b) => b.open).length,
  },
  kinds: KIND_ORDER.map((type) => ({
    value: type,
    label: itemTypeLabel(type),
    count: bottles
      .filter((b) => b.type === type)
      .reduce((total, b) => total + b.count, 0),
  })),
});

/** Bottles, not tiles: what "240 bottles" counts. */
export const bottleTotal = (bottles: readonly ListBottle[]): number =>
  bottles.reduce((total, b) => total + b.count, 0);

/* ------------------------------------------------------------------ */
/* Jump to a letter                                                    */
/* ------------------------------------------------------------------ */

/** A name's letter: A to Z without accents, "#" for anything else. */
export const letterOf = (name: string): string => {
  const first = name
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .charAt(0)
    .toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
};

/** The letters present, in order, with how many tiles each holds. */
export const lettersOf = (
  bottles: readonly ListBottle[],
): { letter: string; count: number; firstKey: string }[] => {
  const found = new Map<string, { count: number; firstKey: string }>();
  for (const bottle of sortBottles(bottles, "a-z")) {
    const letter = letterOf(bottle.name);
    const entry = found.get(letter);
    if (entry === undefined) {
      found.set(letter, { count: 1, firstKey: bottle.key });
    } else {
      entry.count += 1;
    }
  }
  return Array.from(found.entries())
    .sort(([a], [b]) => (a === "#" ? -1 : b === "#" ? 1 : a.localeCompare(b)))
    .map(([letter, entry]) => ({ letter, ...entry }));
};

/* ------------------------------------------------------------------ */
/* Shelves                                                             */
/* ------------------------------------------------------------------ */

/** How many tiles a shelf shows before "See all". */
export const SHELF_SIZE = 12;

export type Shelf = {
  key: "open" | "best" | "unrated" | "newest";
  title: string;
  /** How many in all, not how many the shelf shows. */
  count: number;
  bottles: readonly ListBottle[];
  /** What "See all" turns on. */
  seeAll: { arrangement: Arrangement; filter: ListFilter };
};

/** The owner's best: rated 4 and up. */
export const BEST_FROM = 4;

/**
 * Shelves (combined-18): Open now, Your best, Not rated yet, Newest. An
 * empty shelf is left out.
 */
export const shelvesOf = (bottles: readonly ListBottle[]): Shelf[] => {
  const open = sortBottles(
    bottles.filter((b) => b.open),
    "least-left",
  );
  const best = sortBottles(
    bottles.filter((b) => (b.rating ?? 0) >= BEST_FROM),
    "rating",
  );
  const unrated = sortBottles(
    bottles.filter((b) => b.rating === null),
    "newest",
  );
  const newest = sortBottles(bottles, "newest");
  const shelves: Shelf[] = [
    {
      key: "open",
      title: "Open now",
      count: open.length,
      bottles: open.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "least-left", filter: "OPEN" },
    },
    {
      key: "best",
      title: "Your best",
      count: best.length,
      bottles: best.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "rating", filter: null },
    },
    {
      key: "unrated",
      title: "Not rated yet",
      count: unrated.length,
      bottles: unrated.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "unrated", filter: null },
    },
    {
      key: "newest",
      title: "Newest",
      count: newest.length,
      bottles: newest.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "newest", filter: null },
    },
  ];
  return shelves.filter((shelf) => shelf.count > 0);
};

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

const COUNT = new Intl.NumberFormat("en-US");

/** "2,000": a count with its thousands grouped, the same on server and client. */
export const formatCount = (count: number): string => COUNT.format(count);

/**
 * "240 bottles", "1 bottle", "Empty" (lot-cellars-shelves shelf-empty), or
 * "2,000+ bottles" when the read was capped.
 */
export const bottlesLabel = (count: number, capped = false): string => {
  if (count === 0 && !capped) return "Empty";
  const noun = count === 1 && !capped ? "bottle" : "bottles";
  return `${COUNT.format(count)}${capped ? "+" : ""} ${noun}`;
};

/**
 * The shelf header's count line (D18, CEL-31, CEL-42): "27 bottles · 5 open"
 * on your own shelf, "Test Two · 10 bottles" on a friend's (the owner named,
 * as the board draws it), "2 finished" under Finished. Null on an empty
 * cellar, which draws no count (CEL-38).
 */
export const shelfCountLine = ({
  count,
  open,
  status,
  owner,
  capped = false,
}: {
  count: number;
  /** Open bottles; null when unknown (a search narrows the list). */
  open: number | null;
  status: "in-cellar" | "finished" | "all";
  /** A friend's shelf: the owner's name. */
  owner?: string | null;
  capped?: boolean;
}): string | null => {
  if (status === "finished") return `${COUNT.format(count)} finished`;
  if (count === 0 && !capped) return null;
  const bottles = bottlesLabel(count, capped);
  if (owner) return `${owner} · ${bottles}`;
  return open !== null && open > 0
    ? `${bottles} · ${COUNT.format(open)} open`
    : bottles;
};

/** The badge on an open bottle's photo: "Open · 16%". */
export const openBadge = (bottle: ListBottle): string | null =>
  bottle.open ? `Open · ${Math.round(bottle.percent)}%` : null;

/** The To finish link's count (IA §3: drafts are "To finish"). */
export const needsDetailsLabel = (count: number): string =>
  `${COUNT.format(count)} to finish`;

/** The empty search's title, in the board's words (CEL-36). */
export const noMatchTitle = (search: string): string =>
  `No item matches “${search.trim()}”`;

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** The wide tile's date: "Nov 21, 2023"; undefined when unreadable. */
export const noteDateLabel = (iso: string | null): string | undefined => {
  if (iso === null) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : DAY.format(t);
};

/** A group's average, one decimal: "4.1". */
export const formatAverage = (value: number): string => value.toFixed(1);
