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
import {
  BEER_KINDS,
  BEER_NAMES,
  BREWERY_ADJ,
  BREWERY_NOUN,
  CITIES,
  COFFEE_KINDS,
  DISTILLERIES,
  EXTRA_USERS,
  FARMS,
  longNote,
  PLACE_BLURBS,
  PLACE_KINDS,
  PLACE_STEMS,
  ROASTERS,
  SAKE_BREWERIES,
  SAKE_KINDS,
  SHORT_NOTES,
  SPIRIT_FINISHES,
  SPIRIT_KINDS,
  STREETS,
  SURNAMES,
  TEA_KINDS,
  TEA_SHOPS,
  WINE_CUVEES,
  WINE_HOUSES,
  WINE_KINDS,
} from "./words.ts";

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
  readonly categories: readonly string[];
  readonly lat: number;
  readonly lng: number;
  readonly street: string;
  readonly locality: string;
  readonly region: string;
  readonly postcode: string;
  readonly description: string;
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

const buildItems = (): DemoItem[] => {
  const r = rng("scale:items");
  const items: DemoItem[] = [];
  const seen = new Set<string>();
  const described = (n: number): { description?: string } =>
    n % 9 === 4 ? { description: longNote(n) } : {};

  for (let n = 0; n < ITEM_COUNTS.WINE; n++) {
    const [style, variety, region, country] = pick(r, WINE_KINDS);
    const producer = `${pick(r, WINE_HOUSES)} ${pick(r, SURNAMES)}`;
    const name = unique(seen, () => `${producer} ${pick(r, WINE_CUVEES)}`);
    // Missing vintages: most sparkling, and one in eight of the rest.
    const nv = style === "SPARKLING" ? r() < 0.7 : r() < 0.125;
    const vintage = 2008 + Math.floor(r() * 16);
    items.push({
      key: `x_w${pad(n)}`,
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
    const [style, abv, ibu, country] = pick(r, BEER_KINDS);
    const brewery =
      r() < 0.3
        ? `${pick(r, BREWERY_ADJ)} ${pick(r, BREWERY_NOUN)} Brewery`
        : `${pick(r, BREWERY_ADJ)} ${pick(r, BREWERY_NOUN)} Brewing Company`;
    const name = unique(seen, () => {
      const base = pick(r, BEER_NAMES);
      return r() < 0.5 ? base : `${base} ${pick(r, BREWERY_NOUN)}`;
    });
    items.push({
      key: `x_b${pad(n)}`,
      type: "BEER",
      name,
      brand: brewery,
      country,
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
    const [spiritType, abv, country, label] = pick(r, SPIRIT_KINDS);
    const distillery = pick(r, DISTILLERIES);
    const name = unique(seen, () => {
      const aged = ["SCOTCH", "BOURBON", "WHISKEY", "RUM"].includes(spiritType);
      const age = aged ? pick(r, [0, 0, 8, 10, 12, 15, 18]) : 0;
      const finish = pick(r, SPIRIT_FINISHES);
      return [distillery, age > 0 ? `${age} Year Old` : "", label, finish]
        .filter((s) => s !== "")
        .join(" ");
    });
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
    const [country, region, cultivar, process, roastLevel] = pick(
      r,
      COFFEE_KINDS,
    );
    const name = unique(seen, () => `${region} ${pick(r, FARMS)}`);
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
      () =>
        `${brewery.split(" ")[0]} ${label} ${pick(r, ["Starlit", "Snowmelt", "First Light", "River Stone", "Autumn Moon"])}`,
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
    let harvestYear = 2016;
    const name = unique(seen, () => {
      harvestYear = 2016 + Math.floor(r() * 11);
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
  return items;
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

const buildBottles = (items: readonly DemoItem[]): ScaleBottle[] => {
  const r = rng("scale:bottles");
  const target = TARGETS.bottles - demoBottlesOfMe();
  const out: ScaleBottle[] = [];
  let dups = 0;
  const add = (i: DemoItem, n: number, cellar: string): void => {
    const acquired = 10 + Math.floor(r() * 690);
    const wine = i.type === "WINE";
    const opened = !wine && r() < 0.2 ? Math.floor(r() * 9) + 1 : undefined;
    const emptied = r() < 0.04 ? Math.floor(r() * 9) + 1 : undefined;
    out.push({
      key: `${cellar}:${i.key}:${n}`,
      cellar,
      item: i.key,
      acquired,
      ...(opened === undefined || emptied !== undefined
        ? {}
        : { opened, left: pick(r, [10, 25, 40, 60, 80]) }),
      ...(emptied === undefined ? {} : { emptied }),
      ...(wine && r() < 0.25
        ? { drinkUntilIn: pick(r, [-20, 14, 45, 120, 400, 900]) }
        : {}),
      ...(r() < 0.7 ? { price: 8 + Math.floor(r() * 90) } : {}),
      ...(wine && r() < 0.6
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

const PLACE_FOR: Record<ItemType, readonly string[]> = {
  WINE: ["Bottle Shop", "Cocktail Room"],
  BEER: ["Tap House", "Brewing"],
  SPIRIT: ["Cocktail Room"],
  COFFEE: ["Coffee"],
  SAKE: ["Izakaya"],
  TEA: ["Coffee"],
};

const buildPlaces = (): ScalePlace[] => {
  const r = rng("scale:places");
  const combos = shuffle(
    r,
    PLACE_STEMS.flatMap((stem) => PLACE_KINDS.map((k) => [stem, k] as const)),
  );
  const perCity = new Map<string, number>();
  return combos.slice(0, 113).map(([stem, [kind, categories]], n) => {
    const [locality, region, postcode, lat, lng] = CITIES[
      n % CITIES.length
    ] as (typeof CITIES)[number];
    const i = perCity.get(locality) ?? 0;
    perCity.set(locality, i + 1);
    // A grid about 600 m apart, so no two are near-duplicates of each other.
    const row = Math.floor(i / 6);
    const col = i % 6;
    return {
      key: `x_p${pad(n)}`,
      name: `${stem} ${kind}`,
      categories,
      lat: Math.round((lat + row * 0.0055) * 1e5) / 1e5,
      lng: Math.round((lng + col * 0.0075) * 1e5) / 1e5,
      street: `${100 + ((n * 37) % 900)} ${pick(r, STREETS)}`,
      locality,
      region,
      postcode,
      description: pick(r, PLACE_BLURBS),
    };
  });
};

const kindOf = (p: ScalePlace): string =>
  PLACE_KINDS.find(([k]) => p.name.endsWith(k))?.[0] ?? "";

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
    const near = places.filter((p) => PLACE_FOR[i.type].includes(kindOf(p)));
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
