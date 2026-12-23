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

/** One bottle of a tile: what can differ between identical ones. */
export type HeldBottle = {
  id: string;
  /** Where it lives, in the owner's words; owners only, null to a friend. */
  location: string | null;
  open: boolean;
  /** Already finished: Show All lists it beside the bottles still here. */
  finished?: boolean;
  /** What is left, 0 to 100. */
  percent: number;
  /** When to drink it by, `yyyy-mm-dd`; null when nothing says. */
  drinkBy: string | null;
  /** On Drink soon: its window is closing, or has closed. */
  due: Due | null;
};
export type Due = "soon" | "past";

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
  /** A wine's colour or make, "Red", "Sparkling" (`style` is its grape). */
  wineStyle?: string | null;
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
  /** How many of its bottles are open, as the index counts them. */
  openCount?: number;
  /** What is left of the lead bottle, 0 to 100. */
  percent: number;
  /** ×N: how many identical bottles the tile stands for. */
  count: number;
  /** How a search found it: by name, or by meaning ("Similar"). */
  match: "NAME" | "MEANING" | null;
  /** The owner's note, as words, for the wide tile. */
  note: string | null;
  noteDate: string | null;
  /**
   * FR-10 (H5-162): the cellar owner's own note (`CellarItem.ownerReview`),
   * which a friend's shelf shows in place of `note` (the viewer's own).
   */
  ownerNote?: string | null;
  ownerNoteDate?: string | null;
  /** Every bottle the tile stands for (×N), for the bulk writes. */
  bottleIds?: readonly string[];
  /** The same bottles, each with where it lives and when to drink it. */
  bottles?: readonly HeldBottle[];
  /** CELLAR-9: the first of its bottles to drink, and whether it is due. */
  drinkBy?: string | null;
  due?: Due | null;
  addedAt: string | null;
  href: string;
  /** All bottles: the cellar it is in. Absent on one cellar's own list. */
  cellar?: ListCellar;
  /**
   * The cellar's name where the tile says it: on All bottles, but not under
   * By cellar, whose heads say it.
   */
  where?: string;
};

export type ListCellar = { id: string; name: string };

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
  { value: "a-z", label: "Name, A to Z", short: "A–Z" },
  { value: "maker", label: "By maker", short: "Maker" },
  // All bottles only: one cellar's own list has the one.
  { value: "cellar", label: "By cellar", short: "Cellar" },
  // A wine's is its grape; its colour is the strip's (FRESH-2).
  { value: "style", label: "By variety", short: "Variety" },
  { value: "location", label: "By location", short: "Location" },
  // Picks, not places: a real shelf is a location (CELLAR-33).
  { value: "shelves", label: "Highlights", short: "Highlights" },
  { value: "newest", label: "Newest first", short: "Newest" },
  { value: "activity", label: "Latest activity first", short: "Activity" },
  { value: "rating", label: "My rating, best first", short: "Top rated" },
  { value: "unrated", label: "Not rated yet first", short: "Unrated" },
  { value: "drink-by", label: "Drink by, soonest first", short: "Drink by" },
  { value: "least-left", label: "Least left first", short: "Least left" },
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
  /** Bottles, as every count on the page (CELLAR-23). */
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
      return list.sort(
        (a, b) => spokenOf(a).percent - spokenOf(b).percent || byName(a, b),
      );
    case "drink-by":
      // No date sorts last: "9" is after every year.
      return list.sort((a, b) => {
        const x = a.drinkBy ?? "9";
        const y = b.drinkBy ?? "9";
        return x < y ? -1 : x > y ? 1 : byName(a, b);
      });
    case "activity":
      // CEL-26: the server read the shelf by its latest check-in
      // (ACTIVITY_DESC, never-logged last); keep that order.
      return list;
    case "a-z":
    case "cellar":
    case "location":
    case "maker":
    case "shelves":
    case "style":
      return list.sort(byName);
  }
};

/* ------------------------------------------------------------------ */
/* Where it lives, and when to drink it                                */
/* ------------------------------------------------------------------ */

/** The first of the bottles to drink: a tile's own `drinkBy` and `due`. */
export const soonestOf = (
  bottles: readonly HeldBottle[],
): { drinkBy: string | null; due: Due | null } => {
  const dates = bottles.flatMap((b) => (b.drinkBy === null ? [] : [b.drinkBy]));
  return {
    drinkBy: dates.length === 0 ? null : dates.sort()[0],
    due: bottles.some((b) => b.due === "past")
      ? "past"
      : bottles.some((b) => b.due === "soon")
        ? "soon"
        : null,
  };
};

/** The places a tile's bottles live in, in order, each once. */
export const locationsOf = (bottle: ListBottle): string[] =>
  Array.from(
    new Set((bottle.bottles ?? []).flatMap((b) => b.location ?? [])),
  ).sort(collator.compare);

/** The tile's bottles still here; every one of them when all are finished. */
const heldOf = (bottle: ListBottle): readonly HeldBottle[] => {
  const all = bottle.bottles ?? [];
  const here = all.filter((held) => held.finished !== true);
  return here.length === 0 ? all : here;
};

/**
 * VK-1: the bottle a tile's line, its Left and the least-left order speak
 * about: of the bottles held, an open one, which need not lead the tile.
 */
export const spokenOf = (
  bottle: ListBottle,
): { open: boolean; percent: number } =>
  bottle.open ? bottle : (heldOf(bottle).find((held) => held.open) ?? bottle);

/**
 * VA-2: a line about several bottles speaks for all of them. A value shows
 * alone when every bottle has it; else how many have it ("1 of 3 in Rack
 * B"), or how many values there are ("2 locations").
 */
const sharedValue = (
  held: readonly HeldBottle[],
  readValue: (held: HeldBottle) => string | null,
  words: {
    one: (value: string) => string;
    some: (value: string) => string;
    many: string;
  },
): string | null => {
  const values = held.flatMap((b) => readValue(b) ?? []);
  const distinct = Array.from(new Set(values));
  const [first] = distinct;
  if (first === undefined) return null;
  if (distinct.length > 1) return `${distinct.length} ${words.many}`;
  return values.length === held.length
    ? words.one(first)
    : `${values.length} of ${held.length} ${words.some(first)}`;
};

/**
 * "Rack C, row 8" when every bottle is there; "1 of 3 in Rack C, row 8",
 * "2 locations"; null when none is set.
 */
export const locationLabel = (bottle: ListBottle): string | null =>
  sharedValue(heldOf(bottle), (held) => held.location, {
    one: (place) => place,
    some: (place) => `in ${place}`,
    many: "locations",
  });

/** The table's Drink by: "Mar 2027", "1 of 3 by Mar 2027", "2 dates". */
export const drinkByLine = (
  bottle: ListBottle,
  format: (iso: string) => string,
): string | null => {
  const held = heldOf(bottle);
  if (held.length < 2) return bottle.drinkBy ? format(bottle.drinkBy) : null;
  return sharedValue(
    held,
    (b) => (b.drinkBy === null ? null : format(b.drinkBy)),
    { one: (day) => day, some: (day) => `by ${day}`, many: "dates" },
  );
};

/** Whether any bottle here has a location or a drink-by date to show. */
export const hasLocations = (bottles: readonly ListBottle[]): boolean =>
  bottles.some((b) => (b.bottles ?? []).some((held) => held.location !== null));
export const hasDrinkBy = (bottles: readonly ListBottle[]): boolean =>
  bottles.some((b) => (b.drinkBy ?? null) !== null);

/**
 * A tile's link to another of its bottles. The bottle is the last part of the
 * path, whichever one it names now: under Open that is no longer the tile's
 * key (R-339).
 */
const bottleHref = (href: string, id: string): string =>
  href.replace(/[^/?#]+(?=$|[?#])/, id);

/**
 * Identical bottles that differ in what the arrangement sorts by are one
 * tile per value, each standing for its own bottles: per place under By
 * location (CELLAR-10), per date under Drink by.
 */
const splitTile = (
  bottle: ListBottle,
  groupOf: (held: HeldBottle) => string | null,
): ListBottle[] => {
  const parts = new Map<string | null, HeldBottle[]>();
  for (const held of bottle.bottles ?? []) {
    const value = groupOf(held);
    parts.set(value, [...(parts.get(value) ?? []), held]);
  }
  if (parts.size < 2) return [bottle];
  return Array.from(parts.values()).flatMap((held) => {
    const lead = held.find((b) => b.id === bottle.key) ?? held[0];
    if (lead === undefined) return [];
    return [
      {
        ...bottle,
        key: lead.id,
        href: bottleHref(bottle.href, lead.id),
        open: lead.open,
        openCount: held.filter((b) => b.open).length,
        percent: lead.percent,
        count: held.length,
        bottleIds: held.map((b) => b.id),
        bottles: held,
        ...soonestOf(held),
      },
    ];
  });
};

/** The head over the bottles with no location. */
export const NO_LOCATION = "No location";

/** One section per place, in natural order ("Rack 2" before "Rack 10"). */
const byLocation = (bottles: readonly ListBottle[]): ListSection[] => {
  const places = new Map<string, ListBottle[]>();
  const nowhere: ListBottle[] = [];
  for (const bottle of bottles.flatMap((b) =>
    splitTile(b, (held) => held.location),
  )) {
    const [place] = locationsOf(bottle);
    if (place === undefined) nowhere.push(bottle);
    else places.set(place, [...(places.get(place) ?? []), bottle]);
  }
  const section = (key: string, title: string, members: ListBottle[]) => ({
    key,
    title,
    count: bottleTotal(members),
    average: null,
    bottles: members.sort(byName),
  });
  return [
    ...Array.from(places.entries())
      .sort(([a], [b]) => collator.compare(a, b))
      .map(([place, members]) => section(`g:${place}`, place, members)),
    ...(nowhere.length > 0
      ? [section("g:\0nowhere", NO_LOCATION, nowhere)]
      : []),
  ];
};

/** The first place a tile's bottles live in; no place sorts last. */
const byPlace = (a: ListBottle, b: ListBottle): number => {
  const [x] = locationsOf(a);
  const [y] = locationsOf(b);
  if (x === undefined || y === undefined)
    return Number(x === undefined) - Number(y === undefined) || byName(a, b);
  return collator.compare(x, y) || byName(a, b);
};

/**
 * All bottles by cellar: a section per cellar, in the order Cellars lists
 * them, each a door to that cellar and sorted by place, then name. The head
 * says where, so the tiles say the maker instead.
 */
const byCellar = (
  bottles: readonly ListBottle[],
  order: readonly ListCellar[],
): ListSection[] => {
  const groups = new Map<string, ListBottle[]>();
  for (const bottle of bottles) {
    const id = bottle.cellar?.id ?? "";
    const group = groups.get(id);
    if (group === undefined) groups.set(id, [bottle]);
    else group.push(bottle);
  }
  const at = new Map(order.map((cellar, index) => [cellar.id, index]));
  const placeOf = (id: string) => at.get(id) ?? order.length;
  return Array.from(groups.entries())
    .sort(([a], [b]) => placeOf(a) - placeOf(b))
    .map(([id, members]) => ({
      key: `g:${id}`,
      title: members[0]?.cellar?.name,
      count: bottleTotal(members),
      average: null,
      href: id === "" ? undefined : `/cellars/${encodeURIComponent(id)}/items`,
      bottles: members.sort(byPlace).map((b) => ({ ...b, where: undefined })),
    }));
};

/** V3-12: some variety holds two tiles or more; else grouping by it is one heap. */
export const hasSharedStyle = (bottles: readonly ListBottle[]): boolean =>
  groupBy(bottles, (b) => b.style).some((group) => group.key !== OTHERS_KEY);

/** The name "Others" collects groups of one (Shelves ruling 3). */
export const OTHERS = "Others";
/** The same under By maker, where they run in maker order (CELLAR-32). */
export const OTHER_MAKERS = "Other makers";
/** Either one's section key. */
export const OTHERS_KEY = "g:\0others";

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
      count: bottleTotal(sorted),
      average: averageRating(sorted),
      href: doorOf?.(sorted),
      bottles: sorted,
    });
  }
  if (others.length > 0) {
    const sorted = others.sort(byName);
    sections.push({
      key: OTHERS_KEY,
      title: OTHERS,
      count: bottleTotal(sorted),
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

/** By maker, then name; bottles with no maker last. */
const byMaker = (a: ListBottle, b: ListBottle): number => {
  const x = a.maker?.trim() ?? "";
  const y = b.maker?.trim() ?? "";
  if (x === "" || y === "")
    return Number(x === "") - Number(y === "") || byName(a, b);
  return collator.compare(x, y) || byName(a, b);
};

/**
 * The list as the arrangement draws it: one untitled section for a sort,
 * one section per maker or style for a grouping. Shelves are drawn by
 * `shelvesOf`; here they fall back to A–Z.
 */
export const arrange = (
  bottles: readonly ListBottle[],
  arrangement: Arrangement,
  /** Your cellars as Cellars lists them, for By cellar. */
  cellars: readonly ListCellar[] = [],
): ListSection[] => {
  if (arrangement === "cellar") return byCellar(bottles, cellars);
  if (arrangement === "maker") {
    return groupBy(
      bottles,
      (b) => b.maker,
      (members) => {
        const id = members.find((b) => b.makerId !== null)?.makerId;
        return id ? `/makers/${encodeURIComponent(id)}` : undefined;
      },
    ).map((section, _, all) =>
      section.key === OTHERS_KEY
        ? {
            ...section,
            // "Other" only beside a maker of its own.
            title: all.length > 1 ? OTHER_MAKERS : undefined,
            bottles: [...section.bottles].sort(byMaker),
          }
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
  if (arrangement === "style") {
    return groupBy(bottles, (b) => b.style).map((section, _, all) =>
      // "Others" only beside a variety of its own (V3-12).
      all.length === 1 && section.key === OTHERS_KEY
        ? { ...section, title: undefined }
        : section,
    );
  }
  if (arrangement === "location" && hasLocations(bottles)) {
    return byLocation(bottles);
  }
  if (bottles.length === 0) return [];
  const sorted = sortBottles(
    arrangement === "drink-by"
      ? bottles.flatMap((b) => splitTile(b, (held) => held.drinkBy))
      : bottles,
    arrangement,
  );
  return [
    {
      key: "all",
      count: bottleTotal(sorted),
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

/** What the count strip shows only: a kind, a wine's style, open ones. */
export type ListFilter = {
  type: ApiItemType | null;
  /** A wine's `wineStyle`; only while `type` is WINE. */
  style: string | null;
  open: boolean;
};
export const NO_FILTER: ListFilter = { type: null, style: null, open: false };

export const isFiltered = (filter: ListFilter): boolean =>
  filter.open || filter.type !== null;

export const parseListFilter = (
  types: readonly string[],
  open: string | null | undefined,
  style?: string | null,
): ListFilter => {
  const type = types.find((t): t is ApiItemType =>
    (ITEM_TYPES as readonly string[]).includes(t),
  );
  return {
    type: type ?? null,
    style: type === "WINE" ? (style ?? null) : null,
    open: open === "1",
  };
};

export const filterBottles = (
  bottles: readonly ListBottle[],
  filter: ListFilter,
): readonly ListBottle[] => {
  if (!isFiltered(filter)) return bottles;
  const kept = bottles.filter(
    (b) =>
      (!filter.open || openTotal([b]) > 0) &&
      (filter.type === null || b.type === filter.type) &&
      (filter.style === null || b.wineStyle === filter.style),
  );
  return filter.open ? kept.map(onlyOpen) : kept;
};

/**
 * A tile under Open: it stands for its open bottles alone, so its ×N, what is
 * left and where it leads are theirs. Its key stays, so turning Open on moves
 * neither focus nor the selection.
 */
export const onlyOpen = (bottle: ListBottle): ListBottle =>
  standingFor(bottle, (held) => held.open);

/** Select and See them: a tile stands for those of its bottles alone. */
export const onlyThese = (
  bottle: ListBottle,
  ids: ReadonlySet<string>,
): ListBottle => standingFor(bottle, (held) => ids.has(held.id));

const standingFor = (
  bottle: ListBottle,
  stays: (held: HeldBottle) => boolean,
): ListBottle => {
  const held = (bottle.bottles ?? []).filter(stays);
  if (held.length === 0 || held.length === (bottle.bottles ?? []).length)
    return bottle;
  const lead = held.find((b) => b.id === bottle.key) ?? held[0];
  if (lead === undefined) return bottle;
  return {
    ...bottle,
    href: bottleHref(bottle.href, lead.id),
    open: lead.open,
    openCount: held.filter((b) => b.open).length,
    percent: lead.percent,
    count: held.length,
    bottleIds: held.map((b) => b.id),
    bottles: held,
    ...soonestOf(held),
  };
};

/** "No open beer", "No open bottles", "No sparkling wine": a filter's miss. */
export const noFilteredTitle = (filter: ListFilter): string => {
  const what =
    filter.type === null
      ? "bottles"
      : [filter.style?.toLowerCase(), itemTypeLabel(filter.type).toLowerCase()]
          .filter(Boolean)
          .join(" ");
  return `No ${filter.open ? "open " : ""}${what}`;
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
 * not tiles: a ×2 tile counts two, and two open ones are "2 Open" (HOME-14).
 * Each counts inside the other: Open in the kind chosen, and All and the
 * kinds the open ones while Open is on (V3-11). A kind the list holds at all
 * (`held`, or among the bottles) keeps its cell at 0, so nothing moves when
 * Open or a search empties it; one it never held has none.
 */
export const stripCounts = (
  bottles: readonly ListBottle[],
  { type, open: openOnly }: Pick<ListFilter, "type" | "open"> = NO_FILTER,
  held: readonly ApiItemType[] = [],
): {
  open: { value: "OPEN"; label: string; count: number };
  all: { label: string; count: number };
  kinds: { value: ApiItemType; label: string; count: number }[];
} => ({
  open: {
    value: "OPEN",
    label: "Open",
    count: openTotal(
      type === null ? bottles : bottles.filter((b) => b.type === type),
    ),
  },
  all: { label: "All", count: countedTotal(bottles, openOnly) },
  kinds: KIND_ORDER.flatMap((kind) => {
    const those = bottles.filter((b) => b.type === kind);
    return those.length === 0 && !held.includes(kind) && kind !== type
      ? []
      : [
          {
            value: kind,
            label: itemTypeLabel(kind),
            count: countedTotal(those, openOnly),
          },
        ];
  }),
});

/** The wine styles here with their bottles, most first (FRESH-2). */
export const wineStyleCounts = (
  bottles: readonly ListBottle[],
  openOnly = false,
): { value: string; label: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const b of bottles) {
    const style = b.wineStyle ?? null;
    if (b.type !== "WINE" || style === null) continue;
    counts.set(style, (counts.get(style) ?? 0) + countedTotal([b], openOnly));
  }
  return Array.from(counts, ([value, count]) => ({
    value,
    label: value,
    count,
  })).sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
};

/** Bottles, not tiles: what "240 bottles" counts. */
export const bottleTotal = (bottles: readonly ListBottle[]): number =>
  bottles.reduce((total, b) => total + b.count, 0);

/** The open bottles in the tiles. */
export const openTotal = (bottles: readonly ListBottle[]): number =>
  bottles.reduce(
    (total, b) => total + (b.openCount ?? Number(spokenOf(b).open)),
    0,
  );

/** The bottles, or only the open ones while Open is on. */
export const countedTotal = (
  bottles: readonly ListBottle[],
  openOnly: boolean,
): number => (openOnly ? openTotal(bottles) : bottleTotal(bottles));

/* ------------------------------------------------------------------ */
/* Jump to a letter                                                    */
/* ------------------------------------------------------------------ */

/** Letters NFD keeps whole, as the A to Z order files them (CELLAR-45). */
const WHOLE_LETTERS: Readonly<Record<string, string>> = {
  Æ: "A",
  Œ: "O",
  Ø: "O",
  Ł: "L",
  Đ: "D",
  Þ: "T",
  ẞ: "S",
};

/** A name's letter: A to Z without accents, "#" for anything else. */
export const letterOf = (name: string): string => {
  const letter = name.trim().charAt(0).toLocaleUpperCase("en");
  const first = (WHOLE_LETTERS[letter] ?? letter)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .charAt(0)
    .toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
};

/** The letters present, in order, with how many bottles each holds. */
export const lettersOf = (
  bottles: readonly ListBottle[],
): { letter: string; count: number; firstKey: string }[] => {
  const found = new Map<string, { count: number; firstKey: string }>();
  for (const bottle of sortBottles(bottles, "a-z")) {
    const letter = letterOf(bottle.name);
    const entry = found.get(letter);
    if (entry === undefined) {
      found.set(letter, { count: bottle.count, firstKey: bottle.key });
    } else {
      entry.count += bottle.count;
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
  /** Its bottles (the open ones under Open), not how many tiles it shows. */
  count: number;
  /** It holds more tiles than it shows: "See all". */
  more: boolean;
  bottles: readonly ListBottle[];
  /** What "See all" turns on. */
  seeAll: { arrangement: Arrangement; filter: ListFilter };
};

/** The owner's best: rated 4 and up. */
export const BEST_FROM = 4;

/**
 * Shelves (combined-18): Open now, Your best, Not rated yet, Newest. An
 * empty shelf is left out. While Open is on each counts its open bottles, as
 * the strip above it does.
 */
export const shelvesOf = (
  bottles: readonly ListBottle[],
  openOnly = false,
): Shelf[] => {
  const open = sortBottles(
    bottles.filter((b) => openTotal([b]) > 0),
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
      count: openTotal(open),
      more: open.length > SHELF_SIZE,
      bottles: open.slice(0, SHELF_SIZE),
      seeAll: {
        arrangement: "least-left",
        filter: { ...NO_FILTER, open: true },
      },
    },
    {
      key: "best",
      title: "Your best",
      count: countedTotal(best, openOnly),
      more: best.length > SHELF_SIZE,
      bottles: best.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "rating", filter: NO_FILTER },
    },
    {
      key: "unrated",
      title: "Not rated yet",
      count: countedTotal(unrated, openOnly),
      more: unrated.length > SHELF_SIZE,
      bottles: unrated.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "unrated", filter: NO_FILTER },
    },
    {
      key: "newest",
      title: "Newest",
      count: countedTotal(newest, openOnly),
      more: newest.length > SHELF_SIZE,
      bottles: newest.slice(0, SHELF_SIZE),
      seeAll: { arrangement: "newest", filter: NO_FILTER },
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

/** A count's noun, one and many: "bottle"/"bottles", "bag"/"bags". */
export type CountNoun = readonly [one: string, many: string];

const BOTTLES: CountNoun = ["bottle", "bottles"];
const BAGS: CountNoun = ["bag", "bags"];
const BAGGED: readonly ApiItemType[] = ["COFFEE", "TEA"];

/**
 * F-161 (W2-7, D18, L7): the one noun a cellar is counted in, on every
 * screen that counts it, as the index card counts it (`cardCountNoun`):
 * "bags" when everything in it comes in bags (coffee, tea), else "bottles".
 * Never "items".
 */
export const cellarNoun = (types: readonly ApiItemType[]): CountNoun =>
  types.length > 0 && types.every((type) => BAGGED.includes(type))
    ? BAGS
    : BOTTLES;

/** A cellar's `itemCounts`: bottles per kind, keyed lower-case. */
export type KindCounts = Partial<
  Record<Lowercase<ApiItemType>, number | null | undefined>
>;

/** The kinds a cellar holds, from its per-kind counts, in the kit's order. */
export const kindsHeld = (counts: KindCounts | null): ApiItemType[] =>
  counts === null
    ? []
    : KIND_ORDER.filter(
        (type) =>
          (counts[type.toLowerCase() as Lowercase<ApiItemType>] ?? 0) > 0,
      );

/**
 * "240 bottles", "1 bottle", "Empty" (lot-cellars-shelves shelf-empty), or
 * "2,000+ bottles" when the read was capped; "24 bags" in a bag noun.
 */
export const bottlesLabel = (
  count: number,
  capped = false,
  noun: CountNoun = BOTTLES,
): string => {
  if (count === 0 && !capped) return "Empty";
  const word = count === 1 && !capped ? noun[0] : noun[1];
  return `${COUNT.format(count)}${capped ? "+" : ""} ${word}`;
};

/**
 * The shelf header's count line (D18, CEL-31, CEL-42): "27 bottles · 5 open"
 * on your own shelf, "Test Two · 10 bottles · 2 open" on a friend's (the
 * owner named, and what its card says, V3-23), "2 finished" under Finished.
 * An empty cellar draws no count (CEL-38): the owner alone on somebody
 * else's (V3-24), null on your own.
 */
export const shelfCountLine = ({
  count,
  open,
  status,
  owner,
  capped = false,
  noun = BOTTLES,
  match = null,
}: {
  count: number;
  /**
   * The whole cellar's open bottles; null when unknown. A search does not
   * change it (W2-11): the line is the cellar's own summary.
   */
  open: number | null;
  status: "in-cellar" | "finished" | "all";
  /** A friend's shelf: the owner's name. */
  owner?: string | null;
  capped?: boolean;
  /** The cellar's noun (`cellarNoun`). */
  noun?: CountNoun;
  /**
   * F-158 (FI2-8): how many bottles a search or a filter shows, drawn as
   * "· 1 match" after the summary; null when nothing narrows the shelf.
   */
  match?: number | null;
}): string | null => {
  const narrowed =
    match !== null && match > 0 ? ` · ${COUNT.format(match)} match` : "";
  if (status === "finished")
    return `${COUNT.format(count)} finished${narrowed}`;
  if (count === 0 && !capped) return owner || null;
  const whose = owner ? `${owner} · ` : "";
  const opened =
    open !== null && open > 0 ? ` · ${COUNT.format(open)} open` : "";
  return `${whose}${bottlesLabel(count, capped, noun)}${opened}${narrowed}`;
};

/** The badge on an open bottle's photo: "Open · 16%". */
export const openBadge = (bottle: ListBottle): string | null => {
  const { open, percent } = spokenOf(bottle);
  return open ? `Open · ${Math.round(percent)}%` : null;
};

/** Whether every bottle of the tile is as due as the tile says. */
const allDue = (bottle: ListBottle): boolean =>
  heldOf(bottle).every((held) => held.due === bottle.due);

/**
 * CELLAR-9: the words Drink soon and the item page use. VA-2: when only some
 * of several bottles are due it counts them, "2 of 3 past their best".
 */
export const dueLabel = (bottle: ListBottle): string | null => {
  const due = bottle.due ?? null;
  if (due === null) return null;
  if (allDue(bottle)) return due === "past" ? "Past its best" : "Drink soon";
  const held = heldOf(bottle);
  const count = held.filter((b) => b.due === due).length;
  const words =
    due === "soon"
      ? "to drink soon"
      : count === 1
        ? "past its best"
        : "past their best";
  return `${count} of ${held.length} ${words}`;
};

/**
 * The badge on a tile's photo: when it is due that leads, "Past its best",
 * with what is left of an open one, "Drink soon · 40%", or "1 of 3 to drink
 * soon · Open 40%" when only some are due; else "Open · 40%".
 */
export const tileBadge = (bottle: ListBottle): string | null => {
  const due = dueLabel(bottle);
  if (due === null) return openBadge(bottle);
  const { open, percent } = spokenOf(bottle);
  if (!open) return due;
  const left = `${Math.round(percent)}%`;
  // A count is about several bottles, what is left about the open one.
  return allDue(bottle) ? `${due} · ${left}` : `${due} · Open ${left}`;
};

/** The To finish link's count (IA §3: drafts are "To finish"). */
export const needsDetailsLabel = (count: number): string =>
  `${COUNT.format(count)} to finish`;

/** What one of a kind comes in, as the board's kit counts it (`UNIT`). */
const UNIT_ONE: Readonly<Record<ApiItemType, string>> = {
  WINE: "bottle",
  SPIRIT: "bottle",
  SAKE: "bottle",
  BEER: "beer",
  COFFEE: "bag",
  TEA: "bag",
};

/**
 * The empty search's title, in the board's words (CEL-36, Cellars-Shelves
 * `no-match`): "No bottle matches “zzqx”", or the cellar's one unit when its
 * kinds share it ("No beer matches …"). Mixed kinds are bottles, as the
 * header counts them (`cellarNoun`, CELLAR-47).
 */
export const noMatchTitle = (
  search: string,
  types: readonly ApiItemType[] = [],
): string => {
  const units = Array.from(new Set(types.map((type) => UNIT_ONE[type])));
  const unit = units.length === 1 ? units[0] : "bottle";
  return `No ${unit} matches “${search.trim()}”`;
};

/** The kind's own noun, one and many: "1 wine", "3 beers". */
const KIND_NOUN: Readonly<Record<ApiItemType, CountNoun>> = {
  BEER: ["beer", "beers"],
  WINE: ["wine", "wines"],
  SPIRIT: ["spirit", "spirits"],
  COFFEE: ["coffee", "coffees"],
  TEA: ["tea", "teas"],
  SAKE: ["sake", "sakes"],
};

/** "1 wine", "3 beers · 1 sake": items per kind, in the kit's order. */
export const kindsLine = (
  counts: Partial<Record<ApiItemType, number>>,
): string =>
  KIND_ORDER.flatMap((type) => {
    const n = counts[type] ?? 0;
    return n > 0
      ? [`${COUNT.format(n)} ${KIND_NOUN[type][n === 1 ? 0 : 1]}`]
      : [];
  }).join(" · ");

const fold = (text: string): string =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** The maker row over a search's tiles (F-158, Cellars-Shelves `similar`). */
export type MakerHit = { name: string; line: string; href: string };

/**
 * F-158 (FI2-8): a search of three letters or more that names exactly one
 * maker of the tiles found leads with that maker's row ("1 wine"), a door
 * to the maker's page. Not under By maker, which already heads each maker,
 * and not on a friend's shelf. Null otherwise.
 */
export const makerHitOf = (
  bottles: readonly ListBottle[],
  search: string,
): MakerHit | null => {
  const q = fold(search);
  if (q.length < 3) return null;
  const makers = new Map<string, { name: string; bottles: ListBottle[] }>();
  for (const bottle of bottles) {
    if (bottle.maker === null || bottle.makerId === null) continue;
    if (!fold(bottle.maker).includes(q)) continue;
    const entry = makers.get(bottle.makerId);
    if (entry === undefined) {
      makers.set(bottle.makerId, { name: bottle.maker, bottles: [bottle] });
    } else {
      entry.bottles.push(bottle);
    }
  }
  const found = Array.from(makers.entries());
  if (found.length !== 1 || found[0] === undefined) return null;
  const [id, maker] = found[0];
  const counts: Partial<Record<ApiItemType, number>> = {};
  for (const bottle of maker.bottles) {
    counts[bottle.type] = (counts[bottle.type] ?? 0) + 1;
  }
  return {
    name: maker.name,
    line: kindsLine(counts),
    href: `/makers/${encodeURIComponent(id)}`,
  };
};

/**
 * H5-111, FR-10 (H5-162): a shelf the viewer can't edit is a friend's. The
 * `note` the read carries is the viewer's own review (`myReview`), so a
 * friend's wide tile shows the owner's note (`CellarItem.ownerReview`) in
 * its place, or none; never the viewer's words as if they were the owner's.
 * The owner's rating is `ownerRating` (F-126).
 */
export const withOwnerNotes = (
  bottles: readonly ListBottle[],
): readonly ListBottle[] =>
  bottles.some(
    (b) =>
      b.note !== null || b.noteDate !== null || (b.ownerNote ?? null) !== null,
  )
    ? bottles.map((b) => ({
        ...b,
        note: b.ownerNote ?? null,
        noteDate:
          (b.ownerNote ?? null) === null ? null : (b.ownerNoteDate ?? null),
      }))
    : bottles;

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

/**
 * Words that say what a maker is, not who: a name that holds only these does
 * not name its maker.
 */
const TRADE =
  /^(the|and|company|brewing|brewery|brouwerij|brauerei|winery|wines|vineyards?|estates?|distillery|distillers|cellars|roasters|coffee|teas?|bodegas?|domaine|chateau|weingut|cantina|sake|shuzo|house|works)$/;

const plain = (text: string): string =>
  fold(text)
    .replaceAll("ø", "o")
    .replaceAll("æ", "ae")
    .replaceAll("œ", "oe")
    .replaceAll("ß", "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * All bottles: whether the name already says who made it, so the tile need
 * not repeat the maker ("Westvleteren 12" says Westvleteren). True when a
 * word of the maker's, longer than two letters and not a trade's ("Brewery"),
 * is a word of the name; true with no maker, which has nothing to say.
 */
export const nameSaysMaker = (name: string, maker: string | null): boolean => {
  if (maker === null || maker.trim() === "") return true;
  const words = ` ${plain(name)} `;
  return plain(maker)
    .split(" ")
    .some(
      (word) =>
        word.length > 2 && !TRADE.test(word) && words.includes(` ${word} `),
    );
};

/**
 * All bottles' line under "All bottles": how many cellars, or how many a
 * search found; none when there is nothing to count.
 */
export const allCountLine = ({
  cellars,
  match,
}: {
  cellars: number;
  /** The bottles a search shows; null when not searching. */
  match: number | null;
}): string | null => {
  if (match !== null)
    return match === 0 ? null : `${COUNT.format(match)} match`;
  return cellars === 0
    ? null
    : `${COUNT.format(cellars)} ${cellars === 1 ? "cellar" : "cellars"}`;
};

/**
 * What the short bar says is on show once the filters have scrolled away:
 * "225 bottles", "Wine · 73 bottles", "Open wine · 4 bottles".
 */
export const shownLine = (
  filter: ListFilter,
  count: number,
  noun: CountNoun = BOTTLES,
): string => {
  const kind =
    filter.type === null
      ? null
      : [filter.style, itemTypeLabel(filter.type)]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
  const words = [filter.open ? "open" : null, kind].filter(Boolean).join(" ");
  const total = `${COUNT.format(count)} ${count === 1 ? noun[0] : noun[1]}`;
  return words === ""
    ? total
    : `${words.charAt(0).toUpperCase()}${words.slice(1)} · ${total}`;
};

/** A group's average, one decimal: "4.1". */
export const formatAverage = (value: number): string => value.toFixed(1);
