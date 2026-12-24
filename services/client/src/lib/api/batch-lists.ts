/**
 * What a batch drops from graphcache when it settles: its answer names counts,
 * not bottles, so no list can be patched. A dropped field on screen is read
 * again; one that isn't is read when it next opens.
 *
 * | action                    | drops                    |
 * |---------------------------|--------------------------|
 * | ADD MOVE FINISH PUT_BACK  | {@link BOTTLE_LISTS}     |
 * | CONFIRM_DRAFTS IMPORT     | bottles, drafts, catalog |
 * | SET_DRAFTS                | drafts                   |
 * | CHECK_IN_NEW              | drafts, catalog, log     |
 *
 * Dropping `cellar` or `item` drops only the link to it: the next read of that
 * cellar brings back every count its entity still holds. So those fields go
 * from the `Cellar` and item entities too: from the cellars the batch names,
 * or from all where it can't name them (a move says only where to). It names
 * no drinks, so from every drink held.
 *
 * All of them also drop `me.lastBatch` and `me.stoppedBatch`. Undo and "Make it 6" drop what the
 * batch itself did.
 */
import type { Cache, Entity, UpdateResolver } from "@urql/exchange-graphcache";
import type { BottleBatch } from "./batch.ts";

type Lists = {
  readonly query: readonly string[];
  readonly viewer: readonly string[];
  /** Fields held on `Cellar`, and on each item type. */
  readonly cellar?: readonly string[];
  readonly item?: readonly string[];
};

/**
 * Everything read of a cellar or an item starts at `cellar` or `item`, so
 * those drop their lists and counts (`itemGroups`, `openCounts`, your bottles
 * of a drink) with them.
 */
export const BOTTLE_LISTS: Lists = {
  query: [
    "cellar",
    "myCellars",
    "cellarItemSearch",
    "cellarSearchElsewhere",
    "item",
  ],
  viewer: [
    "itemGroups",
    "collectionStats",
    "counts",
    "openBottles",
    "drinkSoon",
    "drinkTonight",
    "bottleSearch",
    "recentActivity",
    "unconfirmedBottleCount",
  ],
  cellar: [
    "itemCount",
    "itemCounts",
    "openCount",
    "openCounts",
    "finishedCount",
    "items",
    "itemGroups",
    "item",
    "bottleFor",
    "firstLiveBottleFor",
    "drinkSoon",
    "dashboard",
  ],
  item: ["cellars", "myBottles", "myBottleCounts"],
};

export const DRAFT_LISTS: Lists = {
  query: [
    "toFinish",
    "toFinishCount",
    "toFinishSummary",
    "needsDetails",
    "needsDetailsCount",
    "itemOnboarding",
  ],
  viewer: [],
};

/** A drink the catalog lacked is in it now, or is out again. */
export const CATALOG_LISTS: Lists = {
  query: ["itemSearch", "importMatches"],
  viewer: [],
};

export const LOG_LISTS: Lists = {
  query: ["item", "tasteProfile", "breadthStamps"],
  viewer: ["recentActivity", "friendsFeed", "counts"],
  item: ["checkIns", "myReview", "reviews", "score"],
};

export const LISTS_OF: Record<BottleBatch["action"], readonly Lists[]> = {
  ADD: [BOTTLE_LISTS],
  MOVE: [BOTTLE_LISTS],
  FINISH: [BOTTLE_LISTS],
  PUT_BACK: [BOTTLE_LISTS],
  CONFIRM_DRAFTS: [BOTTLE_LISTS, DRAFT_LISTS, CATALOG_LISTS],
  IMPORT: [BOTTLE_LISTS, DRAFT_LISTS, CATALOG_LISTS],
  SET_DRAFTS: [DRAFT_LISTS],
  CHECK_IN_NEW: [DRAFT_LISTS, CATALOG_LISTS, LOG_LISTS],
};

const drop = (cache: Cache, entity: string, names: readonly string[]): void => {
  for (const { fieldName, fieldKey } of cache.inspectFields(entity)) {
    if (names.includes(fieldName)) cache.invalidate(entity, fieldKey);
  }
};

/** Drops these fields of `Query` and `me`, whatever their arguments. */
export const dropLists = (
  cache: Cache,
  { query, viewer }: Pick<Lists, "query" | "viewer">,
): void => {
  if (query.length > 0) drop(cache, "Query", query);
  if (viewer.length === 0) return;
  const me = cache.resolve("Query", "me");
  if (typeof me === "string") drop(cache, me, viewer);
};

const isMoving = (status: unknown): boolean =>
  status === "COLLECTING" || status === "RUNNING" || status === "UNDOING";

const ITEM_TYPES = ["Beer", "Coffee", "Sake", "Spirit", "Tea", "Wine"];

const CELLAR_FIELDS = new Set(
  Object.values(LISTS_OF).flatMap((lists) =>
    lists.flatMap(({ cellar = [] }) => cellar),
  ),
);
const ITEM_FIELDS = new Set(
  Object.values(LISTS_OF).flatMap((lists) =>
    lists.flatMap(({ item = [] }) => item),
  ),
);

const BATCH_WRITES = [
  "addBottles",
  "moveBottles",
  "finishBottles",
  "putBackBottles",
  "confirmDrafts",
  "importBottles",
  "setDrafts",
  "checkInNewDrink",
  "setBatchBottleCount",
  "stopBatch",
  "resumeBatch",
  "undoBatch",
] as const;

/**
 * R-424: the writes of one bottle. Each answers with the bottle itself, which
 * can't tell how many of its drink there are in each cellar.
 */
const BOTTLE_WRITES = [
  "addItemToCellar",
  "openCellarItem",
  "updateCellarItem",
  "emptyCellarItem",
  "restoreCellarItem",
  "takeBackCellarItems",
  "importCellarItems",
  "removeItemFromCellar",
  // A log can open or finish its bottle, and its Undo puts it back.
  "logDrink",
  "deleteDrinkLog",
] as const;

type SeenBatch = Pick<
  BottleBatch,
  "id" | "action" | "status" | "finishedAt"
> & {
  __typename: string;
  cellars: {
    edges: { node: { cellar: { id: string } | null } | null }[];
  };
};

/** What `BottleBatchFragment` asks for: a full page may leave some out. */
const CELLARS_NAMED = 50;

/** The cellars it changed; null when it can't say which. */
const cellarsOf = (batch: Partial<SeenBatch>): readonly string[] | null => {
  const edges = batch.cellars?.edges ?? [];
  if (
    batch.action === "MOVE" ||
    edges.length === 0 ||
    edges.length >= CELLARS_NAMED
  ) {
    return null;
  }
  // A deleted cellar has nothing held to drop.
  return edges.flatMap(({ node }) => node?.cellar?.id ?? []);
};

/**
 * Graphcache's updates for batches, made once per client. They remember how
 * this client last saw each batch, so one that is found to have ended drops
 * its lists once, and opening one that ended long ago drops nothing. They also
 * note which cellars and drinks hold a count or a list, for graphcache can't
 * be asked. `held` goes under `updates` as it is.
 */
export const batchUpdates = (): {
  Mutation: Record<string, UpdateResolver>;
  BottleBatch: Record<string, UpdateResolver>;
  held: Record<string, Record<string, UpdateResolver>>;
} => {
  const seen = new Map<string, string>();
  const cellars = new Set<string>();
  const items = new Set<string>();

  const holds =
    (into: Set<string>): UpdateResolver =>
    (parent, _args, cache: Cache) => {
      const key = cache.keyOfEntity(parent as Entity);
      if (key !== null) into.add(key);
    };
  const holding = (fields: ReadonlySet<string>, into: Set<string>) =>
    Object.fromEntries([...fields].map((field) => [field, holds(into)]));

  const dropAfter = (cache: Cache, batch: Partial<SeenBatch>): void => {
    if (batch.action === undefined) return;
    // A newer server may name an action this build lacks: then everything.
    const lists = LISTS_OF[batch.action] ?? Object.values(LISTS_OF).flat();
    const named = cellarsOf(batch)?.map((id) => `Cellar:${id}`);
    for (const each of lists) {
      dropLists(cache, each);
      if (each.cellar) {
        for (const key of named ?? cellars) drop(cache, key, each.cellar);
      }
      if (each.item) {
        for (const key of items) drop(cache, key, each.item);
      }
    }
  };

  const status: UpdateResolver = (parent, _args, cache: Cache) => {
    const batch = parent as Partial<SeenBatch>;
    if (batch.id === undefined) return;
    const now = `${batch.status} ${batch.finishedAt ?? ""}`;
    const before = seen.get(batch.id);
    seen.set(batch.id, now);
    // An undo whose answer was lost goes from one end to another.
    if (before !== undefined && before !== now && !isMoving(batch.status)) {
      dropAfter(cache, batch);
    }
  };
  const written =
    (field: string): UpdateResolver =>
    (result, _args, cache: Cache) => {
      const batch = result[field] as Partial<SeenBatch> | null | undefined;
      if (batch?.__typename !== "BottleBatch") return;
      dropLists(cache, { query: [], viewer: ["lastBatch", "stoppedBatch"] });
      // Small enough to be over in the same answer: no poll will tell.
      if (!isMoving(batch.status)) dropAfter(cache, batch);
    };
  const oneWritten =
    (field: string): UpdateResolver =>
    (result, _args, cache: Cache) => {
      const answer = result[field] as { __typename?: string } | null;
      if (answer == null || answer.__typename?.endsWith("Error")) return;
      for (const key of items) drop(cache, key, ["myBottleCounts"]);
    };
  const drinks = holding(ITEM_FIELDS, items);
  return {
    Mutation: Object.fromEntries([
      ...BATCH_WRITES.map((field) => [field, written(field)] as const),
      ...BOTTLE_WRITES.map((field) => [field, oneWritten(field)] as const),
    ]),
    BottleBatch: { status },
    held: {
      Cellar: holding(CELLAR_FIELDS, cellars),
      ...Object.fromEntries(ITEM_TYPES.map((type) => [type, drinks])),
    },
  };
};
