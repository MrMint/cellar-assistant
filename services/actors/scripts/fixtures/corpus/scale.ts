/**
 * The `scale` corpus: what `stages/scale.ts` writes on top of `demo`, built as plain data from a
 * seeded random source, so it can be checked with no stack (`scale.test.ts`) and two builds are
 * identical.
 *
 * The figures it aims at are the only ones taken from the owner's data (boards-cast plan, L2):
 * about 240 bottles and 190 ratings on the main account (`me`, test@test.com), and a 113-place
 * tier list in bands 5 to 1 of 11, 15, 42, 22 and 23 (L15). Everything else is invented
 * (`words.ts`). Dates are day offsets before `CELLAR_FIXTURE_TODAY` (L3); the stage turns them
 * into timestamps.
 *
 * Keys are stable handles: the stage hashes each into a row id (`fixtureId`), so renaming one
 * mints a new row.
 */

import { sealedDrinkSoon } from "@cellar-assistant/contracts/shelf-life";
import {
  BOTTLES as DEMO_BOTTLES,
  CELLARS as DEMO_CELLARS,
  REVIEWS as DEMO_REVIEWS,
  TIER_LISTS as DEMO_TIER_LISTS,
  type DemoItem,
  type DemoUserKey,
  type ItemType,
  TAGS,
} from "../../demo-seed-data.ts";
import { rng } from "../lib/api.ts";
import { LABELLED } from "./labelled.ts";
import {
  BEER_KINDS,
  BEER_NAMES,
  BREWERY_ADJ,
  BREWERY_NOUN,
  CITIES,
  COFFEE_KINDS,
  EXTRA_USERS,
  FARMS,
  LONG_CUVEE,
  LONG_DISTILLERY,
  longNote,
  PLACE_BLURBS,
  PLACE_KINDS,
  type PlaceKind,
  ROASTERS,
  SAKE_BREWERIES,
  SAKE_KINDS,
  SAKE_NAMES,
  SHORT_NOTES,
  SPIRIT_KINDS,
  TEA_KINDS,
  TEA_SHOPS,
  WINE_KINDS,
  WINE_LANGS,
} from "./words.ts";

/**
 * The day the corpus is written for: `CELLAR_FIXTURE_TODAY` or now, as the stage reads it. Vintages
 * and drink windows count from it, so a bottle is as old on any apply as on the first.
 */
export const corpusToday = (): Date => {
  const raw = process.env.CELLAR_FIXTURE_TODAY;
  const now = new Date();
  if (raw === undefined || raw === "") return now;
  const d = new Date(`${raw.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d > now ? now : d;
};

/** L2 and L15. */
export const TARGETS = {
  /** Bottles in the main account's cellars, demo's included. */
  bottles: 240,
  /** The main account's ratings, demo's included. */
  ratings: 190,
  /** The place list's band sizes, band 5 first; band 0 stays empty. */
  placeBands: [
    [5, 11],
    [4, 15],
    [3, 42],
    [2, 22],
    [1, 23],
  ] as const,
  /** L19: friends' activity in the last 60 days. */
  friendActivity: 40,
} as const;

export type UserKey = DemoUserKey | (typeof EXTRA_USERS)[number]["key"];

export type ScaleCellar = {
  readonly key: string;
  readonly name: string;
  readonly privacy: "PRIVATE" | "FRIENDS" | "PUBLIC";
  /** Demo's cellar of this name, found rather than made. */
  readonly existing?: true;
};

export type ScaleBottle = {
  readonly key: string;
  readonly cellar: string;
  readonly item: string;
  readonly acquired: number;
  readonly opened?: number;
  readonly left?: number;
  readonly emptied?: number;
  readonly drinkUntilIn?: number;
  readonly price?: number;
  readonly location?: string;
};

export type ScaleReview = {
  readonly key: string;
  readonly user: UserKey;
  readonly item: string;
  readonly score: number;
  readonly text?: string;
  readonly daysAgo: number;
};

export type ScaleLog = {
  readonly key: string;
  readonly user: UserKey;
  readonly item: string;
  readonly daysAgo: number;
  readonly hour: number;
  readonly score?: number;
  readonly note?: string;
  readonly tags?: readonly string[];
  readonly place?: string;
  readonly companion?: UserKey;
};

export type ScalePlace = {
  readonly key: string;
  readonly name: string;
  readonly kind: PlaceKind;
  readonly categories: readonly string[];
  readonly lat: number;
  readonly lng: number;
  readonly street: string;
  readonly locality: string;
  readonly region: string;
  readonly postcode: string;
  readonly description: string;
  readonly phone?: string;
  readonly website?: string;
};

export type ScaleTierList = {
  readonly key: string;
  readonly owner: UserKey;
  readonly name: string;
  readonly description: string;
  readonly listType: "wine" | "beer" | "spirit" | "place";
  readonly privacy: "PRIVATE" | "FRIENDS" | "PUBLIC";
  /** [band, item or place key], in order within each band. */
  readonly entries: readonly (readonly [number, string])[];
};

/** A friend reorders a band of one of their lists (reversed): one history edit, one feed row. */
export type ScaleMove = {
  readonly owner: UserKey;
  readonly list: string;
  readonly band: number;
};

export type ScaleCorpus = {
  readonly users: readonly { key: UserKey; email: string; name: string }[];
  readonly items: readonly DemoItem[];
  readonly cellars: readonly ScaleCellar[];
  readonly bottles: readonly ScaleBottle[];
  readonly reviews: readonly ScaleReview[];
  readonly logs: readonly ScaleLog[];
  readonly places: readonly ScalePlace[];
  readonly tierLists: readonly ScaleTierList[];
  readonly moves: readonly ScaleMove[];
  readonly requests: readonly { from: UserKey; to: UserKey }[];
};

/* -------------------------------------------------------------------------- */

type R = () => number;
const pick = <T>(r: R, xs: readonly T[]): T => {
  const x = xs[Math.floor(r() * xs.length)];
  if (x === undefined) throw new Error("pick from an empty list");
  return x;
};
const shuffle = <T>(r: R, xs: readonly T[]): T[] => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
};
const pad = (n: number): string => String(n).padStart(3, "0");
export const clampScore = (s: number): number =>
  Math.min(5, Math.max(0.5, Math.round(s * 2) / 2));
const SCORES = [2.5, 3, 3.5, 3.5, 4, 4, 4, 4.5, 4.5, 5] as const;

/** Draw from `gen` until it yields a name not seen yet. */
const unique = (seen: Set<string>, gen: () => string): string => {
  for (let i = 0; i < 200; i++) {
    const name = gen();
    if (!seen.has(name)) {
      seen.add(name);
      return name;
    }
  }
  throw new Error("corpus: ran out of unique names");
};

const ITEM_COUNTS: Record<ItemType, number> = {
  WINE: 55,
  BEER: 60,
  SPIRIT: 30,
  COFFEE: 15,
  SAKE: 10,
  TEA: 10,
};

/** A wine's vintage: whites, rosés and sparkling are bought young; reds and dessert wines kept. */
const vintageAge = (r: R, style: string): number =>
  style === "RED" || style === "DESSERT"
    ? 2 + Math.floor(r() * 12)
    : 1 + Math.floor(r() * 4);

/** Patch an item with what its photo's label shows (FR-8). */
const labelled = (i: DemoItem): DemoItem => {
  const l = LABELLED[i.key];
  if (l === undefined) return i;
  const attrs: Record<string, unknown> = { ...i.attrs };
  for (const [k, v] of Object.entries(l.attrs ?? {})) {
    if (v === undefined) delete attrs[k];
    else attrs[k] = v;
  }
  return {
    ...i,
    name: l.name,
    brand: l.brand,
    country: l.country ?? i.country,
    attrs,
  };
};

const buildItems = (): DemoItem[] => {
  const r = rng("scale:items");
  const year = corpusToday().getUTCFullYear();
  const items: DemoItem[] = [];
  const seen = new Set<string>(Object.values(LABELLED).map((l) => l.name));
  const described = (n: number): { description?: string } =>
    n % 9 === 4 ? { description: longNote(n) } : {};
  let long = false;
  let longBrand = false;

  for (let n = 0; n < ITEM_COUNTS.WINE; n++) {
    const key = `x_w${pad(n)}`;
    let kind: (typeof WINE_KINDS)[number] = pick(r, WINE_KINDS);
    let producer = "";
    // FR-10: one deliberately long name, on a French wine with no photo.
    let longOne = false;
    const name = unique(seen, () => {
      kind = pick(r, WINE_KINDS);
      const words = WINE_LANGS[kind[4]];
      producer = pick(r, words.houses).replace("{}", pick(r, words.names));
      longOne = !long && kind[4] === "fr" && LABELLED[key] === undefined;
      return `${producer} ${longOne ? LONG_CUVEE : pick(r, words.cuvees)}`;
    });
    if (longOne) long = true;
    const [style, variety, region, country] = kind;
    // Missing vintages: most sparkling, and one in eight of the rest.
    const nv = style === "SPARKLING" ? r() < 0.7 : r() < 0.125;
    const vintage = year - vintageAge(r, style);
    items.push({
      key,
      type: "WINE",
      name,
      brand: producer,
      country,
      score: pick(r, SCORES),
      ...described(n),
      attrs: {
        style,
        variety,
        region,
        alcoholContentPercentage: 12 + Math.floor(r() * 6) / 2,
        vintage: nv ? null : `${vintage}-01-01`,
      },
    });
  }
  for (let n = 0; n < ITEM_COUNTS.BEER; n++) {
    const [style, abv, ibu, word] = pick(r, BEER_KINDS);
    const brewery =
      r() < 0.3
        ? `${pick(r, BREWERY_ADJ)} ${pick(r, BREWERY_NOUN)} Brewery`
        : `${pick(r, BREWERY_ADJ)} ${pick(r, BREWERY_NOUN)} Brewing Company`;
    const name = unique(seen, () => {
      const base = pick(r, BEER_NAMES);
      return r() < 0.4 ? base : `${base} ${word}`;
    });
    items.push({
      key: `x_b${pad(n)}`,
      type: "BEER",
      name,
      brand: brewery,
      country: "UNITED_STATES",
      score: pick(r, SCORES),
      ...described(n),
      attrs: {
        style,
        alcoholContentPercentage: abv,
        internationalBitternessUnit: ibu,
      },
    });
  }
  for (let n = 0; n < ITEM_COUNTS.SPIRIT; n++) {
    let kind: (typeof SPIRIT_KINDS)[number] = pick(r, SPIRIT_KINDS);
    let distillery = "";
    const name = unique(seen, () => {
      kind = pick(r, SPIRIT_KINDS);
      const [, , , label, distilleries, finishes, aged] = kind;
      // One deliberately long brand, on the first bourbon (L2 long tails).
      distillery =
        !longBrand &&
        kind[0] === "BOURBON" &&
        LABELLED[`x_s${pad(n)}`] === undefined
          ? LONG_DISTILLERY
          : pick(r, distilleries);
      const age = aged ? pick(r, [0, 0, 8, 10, 12, 15, 18]) : 0;
      return [
        distillery,
        age > 0 ? `${age} Year Old` : "",
        label,
        pick(r, finishes),
      ]
        .filter((s) => s !== "")
        .join(" ");
    });
    if (distillery === LONG_DISTILLERY) longBrand = true;
    const [spiritType, abv, country] = kind;
    items.push({
      key: `x_s${pad(n)}`,
      type: "SPIRIT",
      name,
      brand: distillery,
      country,
      score: pick(r, SCORES),
      ...described(n),
      attrs: { spiritType, alcoholContentPercentage: abv },
    });
  }
  for (let n = 0; n < ITEM_COUNTS.COFFEE; n++) {
    let kind: (typeof COFFEE_KINDS)[number] = pick(r, COFFEE_KINDS);
    const name = unique(seen, () => {
      kind = pick(r, COFFEE_KINDS);
      return `${kind[1]} ${pick(r, FARMS)}`;
    });
    const [country, , cultivar, process, roastLevel] = kind;
    items.push({
      key: `x_c${pad(n)}`,
      type: "COFFEE",
      name,
      brand: pick(r, ROASTERS),
      country,
      score: pick(r, SCORES),
      attrs: { cultivar, process, roastLevel, species: "ARABICA" },
    });
  }
  for (let n = 0; n < ITEM_COUNTS.SAKE; n++) {
    const [category, riceVariety, polishGrade, region, sakeType, label] = pick(
      r,
      SAKE_KINDS,
    );
    const brewery = pick(r, SAKE_BREWERIES);
    const name = unique(
      seen,
      () => `${brewery.split(" ")[0]} ${label} ${pick(r, SAKE_NAMES)}`,
    );
    items.push({
      key: `x_k${pad(n)}`,
      type: "SAKE",
      name,
      brand: brewery,
      country: "JAPAN",
      score: pick(r, SCORES),
      attrs: {
        category,
        riceVariety,
        polishGrade,
        region,
        sakeType,
        alcoholContentPercentage: 16,
        servingTemperature: "rei_shu",
      },
    });
  }
  for (let n = 0; n < ITEM_COUNTS.TEA; n++) {
    const [category, country, region, base] = pick(r, TEA_KINDS);
    let harvestYear = year - 1;
    const name = unique(seen, () => {
      harvestYear = year - 1 - Math.floor(r() * 4);
      return `${base}, ${harvestYear} Harvest`;
    });
    items.push({
      key: `x_t${pad(n)}`,
      type: "TEA",
      name,
      brand: pick(r, TEA_SHOPS),
      country,
      score: pick(r, SCORES),
      attrs: { category, region, harvestYear, form: "loose_leaf" },
    });
  }
  return items.map(labelled);
};

const CELLARS: readonly ScaleCellar[] = [
  { key: "home", name: "Home Cellar", privacy: "FRIENDS", existing: true },
  { key: "basement", name: "Basement Racks", privacy: "PRIVATE" },
  { key: "beerfridge", name: "Garage Beer Fridge", privacy: "FRIENDS" },
  { key: "shelf", name: "Whisky & Amaro Shelf", privacy: "PRIVATE" },
  { key: "pantry", name: "Coffee & Tea Drawer", privacy: "PRIVATE" },
];

const HOME_CELLAR: Record<ItemType, string> = {
  WINE: "basement",
  BEER: "beerfridge",
  SPIRIT: "shelf",
  COFFEE: "pantry",
  SAKE: "beerfridge",
  TEA: "pantry",
};

/** Bottles demo already gives `me` (own or co-owned cellars). */
export const demoBottlesOfMe = (): number => {
  const mine = new Set(
    DEMO_CELLARS.filter(
      (c) => c.owner === "me" || c.coOwners?.includes("me") === true,
    ).map((c) => c.key),
  );
  return DEMO_BOTTLES.filter((b) => mine.has(b.cellar)).length;
};

/** The style field Home's drink-soon reads, by type (`@cellar-assistant/contracts` shelf-life). */
const styleOf = (i: DemoItem): string | null => {
  const a = i.attrs;
  const v =
    i.type === "SPIRIT"
      ? a.spiritType
      : i.type === "SAKE" || i.type === "TEA"
        ? a.category
        : a.style;
  return typeof v === "string" ? v : null;
};

const isoDay = (today: Date, days: number): string =>
  new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Whether a sealed bottle's window has closed, by the same table and rule Home's Drink soon uses
 * (`sealedDrinkSoon`): typical spans count from the vintage, else from the day it was bought.
 */
export const isPastWindow = (
  i: DemoItem,
  b: Pick<ScaleBottle, "acquired" | "opened" | "emptied" | "drinkUntilIn">,
  today: Date = corpusToday(),
): boolean => {
  if (b.opened !== undefined || b.emptied !== undefined) return false;
  const vintage = i.attrs.vintage;
  const soon = sealedDrinkSoon(
    i.type,
    { style: styleOf(i), form: (i.attrs.form as string | undefined) ?? null },
    {
      packagedOn: null,
      acquiredOn: isoDay(today, -b.acquired),
      openedAt: null,
      vintageYear:
        typeof vintage === "string" ? Number(vintage.slice(0, 4)) : null,
      drinkFrom: null,
      drinkUntil:
        b.drinkUntilIn === undefined ? null : isoDay(today, b.drinkUntilIn),
    },
    isoDay(today, 0),
  );
  return soon?.urgency === "past";
};

/** FR-10: about one sealed bottle in eight is past its window, not a third. */
export const PAST_SHARE = 0.12;

/** Bottles a person keeps until they open them; the rest are drunk within weeks of buying. */
const KEEPS: ReadonlySet<ItemType> = new Set(["WINE", "SPIRIT"]);
/** What gets opened and left part-full: spirits, and coffee and tea in the drawer. Never beer. */
const OPENS: ReadonlySet<ItemType> = new Set(["SPIRIT", "COFFEE", "TEA"]);

const buildBottles = (items: readonly DemoItem[]): ScaleBottle[] => {
  const r = rng("scale:bottles");
  const today = corpusToday();
  const target = TARGETS.bottles - demoBottlesOfMe();
  const out: ScaleBottle[] = [];
  let dups = 0;
  let sealed = 0;
  let past = 0;
  const add = (i: DemoItem, n: number, cellar: string): void => {
    const keeps = KEEPS.has(i.type);
    // Kept bottles were bought over two years; the rest mostly in the last month or two.
    let acquired = keeps
      ? 10 + Math.floor(r() * 690)
      : r() < 0.85
        ? 2 + Math.floor(r() * 40)
        : 45 + Math.floor(r() * 300);
    const opened =
      OPENS.has(i.type) && r() < 0.25 ? Math.floor(r() * 9) + 1 : undefined;
    const emptied = r() < 0.04 ? Math.floor(r() * 9) + 1 : undefined;
    let drinkUntilIn =
      i.type === "WINE" && r() < 0.25
        ? pick(r, [-20, 45, 120, 400, 900])
        : undefined;
    const bottle = { acquired, opened, emptied, drinkUntilIn };
    if (opened === undefined && emptied === undefined) {
      sealed++;
      if (isPastWindow(i, bottle, today)) {
        if (past < Math.round(sealed * PAST_SHARE)) past++;
        else if (keeps) {
          // A cellared bottle its owner has given a window of their own.
          drinkUntilIn = pick(r, [200, 400, 700, 1100, 1800]);
        } else {
          // Bought recently, so still fresh.
          acquired = 2 + Math.floor(r() * 20);
        }
      }
    }
    out.push({
      key: `${cellar}:${i.key}:${n}`,
      cellar,
      item: i.key,
      acquired,
      ...(opened === undefined || emptied !== undefined
        ? {}
        : { opened, left: pick(r, [10, 25, 40, 60, 80]) }),
      ...(emptied === undefined ? {} : { emptied }),
      ...(drinkUntilIn === undefined ? {} : { drinkUntilIn }),
      ...(r() < 0.7 ? { price: 8 + Math.floor(r() * 90) } : {}),
      ...(i.type === "WINE" && r() < 0.6
        ? {
            location: `Rack ${pick(r, ["A", "B", "C", "D"])}, row ${1 + Math.floor(r() * 8)}`,
          }
        : {}),
    });
  };
  // Three in ten items are never bought (rated at a bar, say); the rest get one to three.
  const owned = items.filter(() => r() >= 0.3);
  for (const i of owned) {
    if (out.length >= target) break;
    const n = pick(r, [1, 1, 1, 1, 2, 2, 3]);
    for (let k = 1; k <= n && out.length < target; k++) {
      // A few items are kept in two cellars: the second bottle goes to Home.
      const twoCellars = k === 2 && (dups < 6 || r() < 0.1);
      if (twoCellars) dups++;
      add(i, k, twoCellars ? "home" : HOME_CELLAR[i.type]);
    }
  }
  // Top up with second bottles of wine until the target is met.
  for (let n = 0; out.length < target; n++) {
    const i = owned[n % owned.length] as DemoItem;
    add(i, 10 + Math.floor(n / owned.length), HOME_CELLAR[i.type]);
  }
  return out;
};

const noteFor = (r: R, n: number): { text?: string } => {
  const roll = r();
  if (roll < 0.5) return {};
  if (roll < 0.88) return { text: pick(r, SHORT_NOTES) };
  return { text: longNote(n) };
};

const slug = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");

/**
 * W-6, W-10: hand-written names in four cities, each on a real street, its pin and its number read
 * off the same point along the street, so the address and the pin agree. Most have a phone (in the
 * 555-01xx block kept for fiction) and a website (on `.example`, which resolves nowhere).
 */
const buildPlaces = (): ScalePlace[] => {
  const r = rng("scale:places");
  const out: ScalePlace[] = [];
  for (const [locality, region, area, streets, places] of CITIES) {
    // Each street gets its share of the city's places, spread evenly along it.
    const per = Math.ceil(places.length / streets.length);
    for (const [n, [name, kind]] of places.entries()) {
      const street = streets[n % streets.length] as (typeof streets)[number];
      const [streetName, postcode, n0, lat0, lng0, n1, lat1, lng1] = street;
      const slot = Math.floor(n / streets.length);
      const f = (slot + 0.5) / per;
      const number = Math.round((n0 + f * (n1 - n0)) / 2) * 2 + (slot % 2);
      const k = PLACE_KINDS[kind];
      const at = out.length;
      out.push({
        key: `x_p${pad(at)}`,
        name,
        kind,
        categories: k.categories,
        lat: Math.round((lat0 + f * (lat1 - lat0)) * 1e5) / 1e5,
        lng: Math.round((lng0 + f * (lng1 - lng0)) * 1e5) / 1e5,
        street: `${number} ${streetName}`,
        locality,
        region,
        postcode,
        description: pick(r, PLACE_BLURBS[k.drinks[0]] ?? []),
        ...(r() < 0.92
          ? { phone: `(${area}) 555-01${String(n % 100).padStart(2, "0")}` }
          : {}),
        ...(r() < 0.8 ? { website: `https://${slug(name)}.example` } : {}),
      });
    }
  }
  return out;
};

const FRIENDS: readonly UserKey[] = ["test2", "maya", "omar"];

const buildActivity = (
  items: readonly DemoItem[],
  places: readonly ScalePlace[],
): { reviews: ScaleReview[]; logs: ScaleLog[] } => {
  const r = rng("scale:activity");
  const reviews: ScaleReview[] = [];
  const logs: ScaleLog[] = [];

  // The main account: ratings to reach the target, spread over the year.
  const toRate = TARGETS.ratings - DEMO_REVIEWS.me.length;
  for (const [n, i] of shuffle(r, items).slice(0, toRate).entries()) {
    reviews.push({
      key: `me:${i.key}`,
      user: "me",
      item: i.key,
      score: clampScore(i.score + pick(r, [-0.5, 0, 0, 0, 0.5])),
      daysAgo: 3 + Math.floor(r() * 360),
      ...noteFor(r, n),
    });
  }

  // A year of drink logs, a dozen of them in the last fortnight.
  const weighted = items.flatMap((i) =>
    i.type === "BEER" ? [i, i, i] : i.type === "WINE" ? [i, i] : [i],
  );
  for (let n = 0; n < 150; n++) {
    const i = pick(r, weighted);
    const near = places.filter((p) =>
      (PLACE_KINDS[p.kind].drinks as readonly string[]).includes(i.type),
    );
    const day = n < 12 ? 1 + Math.floor(r() * 14) : Math.floor(r() * 365);
    const tagged = r() < 0.4;
    logs.push({
      key: `me:${n}`,
      user: "me",
      item: i.key,
      daysAgo: day,
      hour: 18 + Math.floor(r() * 5),
      ...(r() < 0.85
        ? { score: clampScore(i.score + pick(r, [-0.5, 0, 0.5])) }
        : {}),
      ...(r() < 0.15 ? { note: pick(r, SHORT_NOTES) } : {}),
      ...(r() < 0.04 ? { note: longNote(n) } : {}),
      ...(tagged
        ? { tags: [...new Set([pick(r, TAGS[i.type]), pick(r, TAGS[i.type])])] }
        : {}),
      ...(r() < 0.4 && near.length > 0 ? { place: pick(r, near).key } : {}),
      ...(r() < 0.15 ? { companion: pick(r, FRIENDS) } : {}),
    });
  }

  // L19: each friend's last 60 days — five ratings and seven drink logs.
  for (const f of FRIENDS) {
    for (const [n, i] of shuffle(r, items).slice(0, 5).entries()) {
      reviews.push({
        key: `${f}:${i.key}`,
        user: f,
        item: i.key,
        score: clampScore(i.score + pick(r, [-1, -0.5, 0, 0.5])),
        daysAgo: 1 + Math.floor(r() * 59),
        ...(n % 2 === 0 ? { text: pick(r, SHORT_NOTES) } : {}),
      });
    }
    for (let n = 0; n < 7; n++) {
      const i = pick(r, weighted);
      logs.push({
        key: `${f}:${n}`,
        user: f,
        item: i.key,
        daysAgo: 1 + Math.floor(r() * 59),
        hour: 18 + Math.floor(r() * 5),
        score: clampScore(i.score + pick(r, [-0.5, 0, 0.5])),
        ...(r() < 0.3 ? { note: pick(r, SHORT_NOTES) } : {}),
      });
    }
  }
  return { reviews, logs };
};

const buildTierLists = (
  items: readonly DemoItem[],
  places: readonly ScalePlace[],
): ScaleTierList[] => {
  const r = rng("scale:tier-lists");
  const ranked = shuffle(
    r,
    places.map((p) => p.key),
  );
  const entries: [number, string][] = [];
  let at = 0;
  for (const [band, size] of TARGETS.placeBands) {
    for (const key of ranked.slice(at, at + size)) entries.push([band, key]);
    at += size;
  }
  const beers = shuffle(
    r,
    items.filter((i) => i.type === "BEER").map((i) => i.key),
  ).slice(0, 6);
  return [
    {
      key: "x_places",
      owner: "me",
      name: "Every place I've been, ranked",
      description: "Bars, breweries, shops and cafés, best first.",
      listType: "place",
      privacy: "FRIENDS",
      entries,
    },
    {
      // L19: Omar has no list in demo; this one gives his move somewhere to happen.
      key: "x_omar_beers",
      owner: "omar",
      name: "Beers I'd defend",
      description: "Unpopular opinions, ranked.",
      listType: "beer",
      privacy: "FRIENDS",
      entries: beers.map((k, n) => [n < 3 ? 4 : 3, k] as const),
    },
  ];
};

/** L19: a reorder on each friend's list, in a band that holds at least two entries. */
const buildMoves = (lists: readonly ScaleTierList[]): ScaleMove[] => {
  const all = [
    ...DEMO_TIER_LISTS.map((t) => ({
      owner: t.owner as UserKey,
      name: t.name,
      entries: t.entries ?? [],
    })),
    ...lists.map((t) => ({ owner: t.owner, name: t.name, entries: t.entries })),
  ];
  const moves: ScaleMove[] = [];
  for (const f of FRIENDS) {
    for (const t of all.filter((x) => x.owner === f)) {
      const sizes = new Map<number, number>();
      for (const [band] of t.entries)
        sizes.set(band, (sizes.get(band) ?? 0) + 1);
      const band = [...sizes].find(([, n]) => n >= 2)?.[0];
      if (band !== undefined) moves.push({ owner: f, list: t.name, band });
    }
  }
  return moves;
};

let built: ScaleCorpus | undefined;

/** The whole corpus; the same object on every call, and the same data on every build. */
export function scaleCorpus(): ScaleCorpus {
  if (built !== undefined) return built;
  built = buildCorpus();
  return built;
}

/** A fresh build, for the determinism test. */
export function buildCorpus(): ScaleCorpus {
  const items = buildItems();
  const places = buildPlaces();
  const { reviews, logs } = buildActivity(items, places);
  const tierLists = buildTierLists(items, places);
  return {
    users: EXTRA_USERS,
    items,
    cellars: CELLARS,
    bottles: buildBottles(items),
    reviews,
    logs,
    places,
    tierLists,
    moves: buildMoves(tierLists),
    requests: [
      { from: "lena", to: "me" },
      { from: "me", to: "theo" },
    ],
  };
}
