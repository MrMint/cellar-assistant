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
 *   (`beer-long`), Ridge Lytton Springs (`wine-full`), Wild Thing! Zinfandel (`wine-partial`:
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
  "Wild Thing! Zinfandel": {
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
  const left: FlavourPlan["none"][number][] = [];
  for (const item of [...items].sort((a, b) =>
    a.type === b.type ? byName(a, b) : a.type < b.type ? -1 : 1,
  )) {
    if (none.has(key(item))) {
      left.push({ type: item.type, id: item.id });
      continue;
    }
    const board = BOARD_LEVELS[item.name];
    const levels =
      board !== undefined && board.type === item.type
        ? board.levels
        : hashedLevels(item.type, item.name);
    write.push({ type: item.type, id: item.id, levels });
  }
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

async function main(): Promise<void> {
  const mainId = await userIdFor(
    "test@test.com",
    "run `bun run dev:seed` first",
  );
  const plan = planFlavourProfiles(await castItems(mainId));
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
