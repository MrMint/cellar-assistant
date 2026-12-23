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
 * All of them also drop `me.lastBatch`. Undo and "Make it 6" drop what the
 * batch itself did.
 */
import type { Cache, UpdateResolver } from "@urql/exchange-graphcache";
import type { BottleBatch } from "./batch.ts";

type Lists = {
  readonly query: readonly string[];
  readonly viewer: readonly string[];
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

/** Drops these fields, whatever their arguments. */
export const dropLists = (cache: Cache, { query, viewer }: Lists): void => {
  const drop = (entity: string, names: readonly string[]) => {
    for (const { fieldName, fieldKey } of cache.inspectFields(entity)) {
      if (names.includes(fieldName)) cache.invalidate(entity, fieldKey);
    }
  };
  if (query.length > 0) drop("Query", query);
  if (viewer.length === 0) return;
  const me = cache.resolve("Query", "me");
  if (typeof me === "string") drop(me, viewer);
};

const isMoving = (status: unknown): boolean =>
  status === "COLLECTING" || status === "RUNNING" || status === "UNDOING";

/** A newer server may name an action this build lacks: then everything. */
const dropAfter = (cache: Cache, action: BottleBatch["action"]): void => {
  const lists = LISTS_OF[action] ?? Object.values(LISTS_OF).flat();
  for (const each of lists) dropLists(cache, each);
};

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

type SeenBatch = Pick<BottleBatch, "id" | "action" | "status">;

/**
 * Graphcache's updates for batches, made once per client: they remember which
 * batches this client has seen moving, so a poll that finds one ended drops
 * its lists once, and opening one that ended long ago drops nothing.
 */
export const batchUpdates = (): {
  Mutation: Record<string, UpdateResolver>;
  BottleBatch: Record<string, UpdateResolver>;
} => {
  const moving = new Set<string>();
  const status: UpdateResolver = (parent, _args, cache: Cache) => {
    const batch = parent as Partial<SeenBatch>;
    if (batch.id === undefined || batch.action === undefined) return;
    if (isMoving(batch.status)) moving.add(batch.id);
    else if (moving.delete(batch.id)) dropAfter(cache, batch.action);
  };
  const written =
    (field: string): UpdateResolver =>
    (result, _args, cache: Cache) => {
      const batch = result[field] as
        (Partial<SeenBatch> & { __typename?: string }) | null | undefined;
      if (batch?.__typename !== "BottleBatch") return;
      dropLists(cache, { query: [], viewer: ["lastBatch"] });
      // Small enough to be over in the same answer: no poll will tell.
      if (batch.action !== undefined && !isMoving(batch.status)) {
        dropAfter(cache, batch.action);
      }
    };
  return {
    Mutation: Object.fromEntries(
      BATCH_WRITES.map((field) => [field, written(field)]),
    ),
    BottleBatch: { status },
  };
};
