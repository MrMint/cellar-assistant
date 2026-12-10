/**
 * Stage `flavour` (decisions build, part J): deterministic flavour profiles for the cast, so the
 * Cellars-Flavour and Taste boards' states shoot against routes. Run by the `full` fixture, after
 * `recast`.
 *
 * Profiles are the model's output (`FlavourProfileActor.compute`), and no fixture may call a
 * model, so this stage writes `item_flavour_profiles` rows **directly in SQL** (the one direct
 * write, and why: the API has no write for a profile, by design). Every row is at the current
 * `FLAVOUR_LEXICON_VERSION`, model `fixture`.
 *
 * What it writes (`planFlavourProfiles`, pure, tested):
 *
 * - every catalogue item gets a profile, with levels from a hash of its type, name and axis (so
 *   they are the same on every run and every machine) and about one axis in eight unknown —
 *   except the ones below;
 * - the boards' named items get the boards' levels: Pliny the Elder (`beer-full`), Bell's Two
 *   Hearted IPA (`beer-partial`: Body and Fizz unknown), Boon Oude Geuze Mariage Parfait
 *   (`beer-long`), Ridge Lytton Springs (`wine-full`), Barefoot White Zinfandel (`wine-partial`:
 *   Acidity and Oak unknown);
 * - no profile: Founders Breakfast Stout (`beer-none`, a beer test@test.com has not rated, so
 *   their 79 beers all keep a read), Hallowell Cellars Hillside (`wine-none`) and three more of
 *   test's wines (so 61 of their 65 wines have a read: Taste `flavour-wine`), and all but five of
 *   test's sakes (13 rated, 5 read: Taste `flavour-few`, rated enough and read too few).
 *
 * Any other row for those items is deleted, so a stack with a real decider still shoots the
 * boards' states.
 */
import {
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  type FlavourLevel,
  ITEM_TYPES,
  type ItemType,
} from "@cellar-assistant/contracts";
import { db, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "flavour",
  line: "flavour profiles for the cast's items (direct SQL: no API writes a profile), with the boards' partial and missing reads",
  // Reads which items the main account rated; signs in as no one and creates no one.
  users: [{ key: "me", email: "test@test.com" }],
} as const satisfies StageInfo;

/** One catalogue item, and whether the main account (test@test.com) has rated it. */
export type CastItem = {
  readonly type: ItemType;
  readonly id: string;
  readonly name: string;
  readonly ratedByMain: boolean;
};

export type Levels = Readonly<Record<string, FlavourLevel | null>>;

export type FlavourPlan = {
  readonly write: readonly {
    readonly type: ItemType;
    readonly id: string;
    readonly levels: Levels;
  }[];
  /** Items left with no profile: any row they have is deleted. */
  readonly none: readonly { readonly type: ItemType; readonly id: string }[];
};

/** The boards' levels, by item name (Cellars-Flavour's LEVELS). */
export const BOARD_LEVELS: Readonly<
  Record<string, { readonly type: ItemType; readonly levels: Levels }>
> = {
  "Pliny the Elder": {
    type: "BEER",
    levels: {
      bitterness: 3,
      sweetness: 1,
      body: 2,
      roast: 0,
      hoppy: 4,
      sourness: 0,
      fizz: 2,
    },
  },
  "Bell's Two Hearted IPA": {
    type: "BEER",
    levels: {
      bitterness: 3,
      sweetness: 1,
      body: null,
      roast: 0,
      hoppy: 4,
      sourness: 0,
      fizz: null,
    },
  },
  "Boon Oude Geuze Mariage Parfait": {
    type: "BEER",
    levels: {
      bitterness: 0,
      sweetness: 0,
      body: 1,
      roast: 0,
      hoppy: 0,
      sourness: 4,
      fizz: 4,
    },
  },
  "Ridge Lytton Springs": {
    type: "WINE",
    levels: { sweetness: 1, acidity: 2, body: 3, tannin: 2, fruit: 4, oak: 2 },
  },
  "Barefoot White Zinfandel": {
    type: "WINE",
    levels: {
      sweetness: 1,
      acidity: null,
      body: 3,
      tannin: 2,
      fruit: 4,
      oak: null,
    },
  },
};

/** Items the boards draw with no profile (`beer-none`, `wine-none`). */
export const BOARD_NONE: Readonly<Record<string, ItemType>> = {
  "Founders Breakfast Stout": "BEER",
  "Hallowell Cellars Hillside": "WINE",
};

/** test@test.com's wines without a read, `wine-none`'s included: 65 rated, 61 read. */
export const MAIN_WINES_UNREAD = 4;
/** test@test.com's sakes with a read: 13 rated, 5 read (below the floor of 8). */
export const MAIN_SAKES_READ = 5;

/**
 * test@test.com's leans as board Taste draws them (its `FLAVOUR.test`), per axis in lexicon
 * order. The hashed levels of test's own rated items are nudged until the TasteActor's lean
 * lands on these, so `flavour` and `flavour-wine` read the board's words and bars.
 */
export const BOARD_LEANS: Readonly<
  Partial<Record<ItemType, readonly number[]>>
> = {
  BEER: [0.2, -0.2, 0.05, -0.3, 0.35, -0.3, 0.1],
  WINE: [-0.35, 0.15, 0.3, 0.1, 0.25, 0],
  SPIRIT: [-0.15, 0.3, 0.1, 0.2, 0.15, -0.05],
  COFFEE: [-0.2, 0.25, 0, 0.1, -0.25, 0.3],
  TEA: [-0.05, -0.3, 0.05, 0.2, 0.25, -0.2, -0.35],
};

/** test@test.com's newest score for one item (the TasteActor's `ratingsOf`). */
export type MainRating = {
  readonly type: ItemType;
  readonly id: string;
  /** 0.5–5. */
  readonly score: number;
};

/** How close a tuned lean lands: well inside a bar's pixel and on the board's word. */
export const LEAN_TOLERANCE = 0.025;

const wordAt = (lean: number): number => Math.round((lean + 1) * 2);

/**
 * Nudge levels, one step at a time, until each axis's lean (the TasteActor's arithmetic:
 * rated 4+ pulls, 2- pushes, weighted by distance from the mean score) is within
 * {@link LEAN_TOLERANCE} of {@link BOARD_LEANS} and reads the same word. The boards' own items
 * keep their levels.
 */
export const tuneToLeans = (
  levelsOf: ReadonlyMap<string, Record<string, FlavourLevel | null>>,
  fixed: ReadonlySet<string>,
  ratings: readonly MainRating[],
): void => {
  if (ratings.length === 0) return;
  const mean = ratings.reduce((sum, r) => sum + r.score, 0) / ratings.length;
  for (const [type, targets] of Object.entries(BOARD_LEANS) as [
    ItemType,
    readonly number[],
  ][]) {
    FLAVOUR_AXES[type].forEach((axis, k) => {
      const target = targets[k];
      if (target === undefined) return;
      const members = ratings.flatMap((r) => {
        if (r.type !== type) return [];
        const key = `${type}:${r.id}`;
        const levels = levelsOf.get(key);
        const sign = r.score >= 4 ? 1 : r.score <= 2 ? -1 : 0;
        const w = Math.abs(r.score - mean);
        if (levels === undefined || sign === 0 || w === 0) return [];
        if (levels[axis.id] === null || levels[axis.id] === undefined)
          return [];
        return [{ key, levels, sign, w }];
      });
      const total = members.reduce((sum, m) => sum + m.w, 0);
      if (total === 0) return;
      const leanNow = () =>
        members.reduce(
          (sum, m) => sum + (m.sign * m.w * ((m.levels[axis.id] ?? 2) - 2)) / 2,
          0,
        ) / total;
      const cost = (lean: number) =>
        Math.abs(target - lean) + (wordAt(lean) === wordAt(target) ? 0 : 1);
      const movable = members
        .filter((m) => !fixed.has(m.key))
        .sort((a, b) => b.w - a.w || (a.key < b.key ? -1 : 1));
      for (let guard = 0; guard < 2000; guard += 1) {
        const lean = leanNow();
        const now = cost(lean);
        if (now <= LEAN_TOLERANCE) break;
        let best: {
          m: (typeof movable)[number];
          to: FlavourLevel;
          c: number;
        } | null = null;
        for (const m of movable) {
          const level = m.levels[axis.id] ?? 2;
          for (const step of [1, -1]) {
            const to = level + step;
            if (to < 0 || to > 4) continue;
            const c = cost(lean + (m.sign * m.w * step) / 2 / total);
            if (c < now - 1e-9 && (best === null || c < best.c - 1e-9)) {
              best = { m, to: to as FlavourLevel, c };
            }
          }
        }
        if (best === null) break;
        best.m.levels[axis.id] = best.to;
      }
    });
  }
};

/** FNV-1a, 32-bit: a stable number from a string, the same on every run. */
export const hash = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

/**
 * An item's levels from its type, name and each axis: about one axis in eight unknown, the rest
 * spread over 0–4 with the middle most common, as real reads are.
 */
export const hashedLevels = (type: ItemType, name: string): Levels =>
  Object.fromEntries(
    FLAVOUR_AXES[type].map((axis) => {
      const h = hash(`${type}:${name}:${axis.id}`);
      if (h % 8 === 0) return [axis.id, null];
      const spread = [0, 1, 1, 2, 2, 2, 3, 3, 4] as const;
      return [axis.id, spread[(h >>> 3) % spread.length] ?? 2];
    }),
  );

const byName = (a: CastItem, b: CastItem): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1;

export const planFlavourProfiles = (
  items: readonly CastItem[],
  ratings: readonly MainRating[] = [],
): FlavourPlan => {
  const none = new Set<string>();
  const key = (item: { type: ItemType; id: string }) =>
    `${item.type}:${item.id}`;
  for (const item of items) {
    if (BOARD_NONE[item.name] === item.type) none.add(key(item));
  }
  // test's wines without a read: wine-none's, then the first by name that no board names.
  const mainWines = items
    .filter((i) => i.type === "WINE" && i.ratedByMain)
    .sort(byName);
  let unread = mainWines.filter((i) => none.has(key(i))).length;
  for (const wine of mainWines) {
    if (unread >= MAIN_WINES_UNREAD) break;
    if (none.has(key(wine)) || BOARD_LEVELS[wine.name] !== undefined) continue;
    none.add(key(wine));
    unread += 1;
  }
  // test's sakes: the first five by name are read, the rest not.
  items
    .filter((i) => i.type === "SAKE" && i.ratedByMain)
    .sort(byName)
    .slice(MAIN_SAKES_READ)
    .forEach((sake) => {
      none.add(key(sake));
    });

  const write: FlavourPlan["write"][number][] = [];
  const levelsOf = new Map<string, Record<string, FlavourLevel | null>>();
  const fixed = new Set<string>();
  const left: FlavourPlan["none"][number][] = [];
  for (const item of [...items].sort((a, b) =>
    a.type === b.type ? byName(a, b) : a.type < b.type ? -1 : 1,
  )) {
    if (none.has(key(item))) {
      left.push({ type: item.type, id: item.id });
      continue;
    }
    const board = BOARD_LEVELS[item.name];
    const onBoard = board !== undefined && board.type === item.type;
    const levels = {
      ...(onBoard ? board.levels : hashedLevels(item.type, item.name)),
    };
    if (onBoard) fixed.add(key(item));
    levelsOf.set(key(item), levels);
    write.push({ type: item.type, id: item.id, levels });
  }
  tuneToLeans(levelsOf, fixed, ratings);
  return { write, none: left };
};

const TABLE: Record<ItemType, { table: string; column: string }> = {
  WINE: { table: "wines", column: "wine_id" },
  BEER: { table: "beers", column: "beer_id" },
  SPIRIT: { table: "spirits", column: "spirit_id" },
  COFFEE: { table: "coffees", column: "coffee_id" },
  SAKE: { table: "sakes", column: "sake_id" },
  TEA: { table: "teas", column: "tea_id" },
};

/** The stored shape: `{ axis: { level, p } }`, p 0.9 where known and 0.3 where not (L47). */
export const storedAxes = (
  levels: Levels,
): Record<string, { level: FlavourLevel | null; p: number }> =>
  Object.fromEntries(
    Object.entries(levels).map(([axis, level]) => [
      axis,
      { level, p: level === null ? 0.3 : 0.9 },
    ]),
  );

async function castItems(mainId: string): Promise<CastItem[]> {
  const out: CastItem[] = [];
  for (const type of ITEM_TYPES) {
    const { table, column } = TABLE[type];
    const { rows } = await db().execute<{
      id: string;
      name: string;
      rated: boolean;
    }>(sql`
      select i.id::text as id, i.name,
             (exists (select 1 from item_reviews r
                       where r.user_id = ${mainId}::uuid and r.${sql.raw(column)} = i.id)
              or exists (select 1 from check_ins c
                          where c.user_id = ${mainId}::uuid and c.score is not null
                            and c.${sql.raw(column)} = i.id)) as rated
      from ${sql.raw(table)} i`);
    for (const row of rows) {
      out.push({ type, id: row.id, name: row.name, ratedByMain: row.rated });
    }
  }
  return out;
}

/** test@test.com's newest score per item, reviews and scored drink logs, as `ratingsOf` reads them. */
async function mainRatings(mainId: string): Promise<MainRating[]> {
  const out: MainRating[] = [];
  for (const type of ITEM_TYPES) {
    const { column } = TABLE[type];
    const { rows } = await db().execute<{ id: string; score: number }>(sql`
      select distinct on (item_id) item_id::text as id, score::float8 as score
      from (
        select r.${sql.raw(column)} as item_id, r.score, r.updated_at as at
          from item_reviews r
         where r.user_id = ${mainId}::uuid and r.${sql.raw(column)} is not null
        union all
        select c.${sql.raw(column)}, c.score, c.created_at
          from check_ins c
         where c.user_id = ${mainId}::uuid and c.score is not null
           and c.${sql.raw(column)} is not null
      ) raw
      order by item_id, at desc nulls last`);
    for (const row of rows)
      out.push({ type, id: row.id, score: Number(row.score) });
  }
  return out;
}

async function main(): Promise<void> {
  const mainId = await userIdFor(
    "test@test.com",
    "run `bun run dev:seed` first",
  );
  const plan = planFlavourProfiles(
    await castItems(mainId),
    await mainRatings(mainId),
  );
  for (const item of plan.none) {
    const { column } = TABLE[item.type];
    await db().execute(
      sql`delete from item_flavour_profiles where ${sql.raw(column)} = ${item.id}::uuid`,
    );
  }
  for (const item of plan.write) {
    const { column } = TABLE[item.type];
    await db().execute(sql`
      insert into item_flavour_profiles (${sql.raw(column)}, axes, lexicon_version, model)
      values (${item.id}::uuid, ${JSON.stringify(storedAxes(item.levels))}::jsonb,
              ${FLAVOUR_LEXICON_VERSION}, 'fixture')
      on conflict (${sql.raw(column)}) do update
        set axes = excluded.axes, lexicon_version = excluded.lexicon_version,
            model = excluded.model, computed_at = now()`);
  }
  console.log(
    `[flavour] ${plan.write.length} profiles written, ${plan.none.length} items left unread`,
  );
}

if (import.meta.main) await runStage("flavour", main);
