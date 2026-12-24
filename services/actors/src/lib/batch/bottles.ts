/**
 * `ADD`, `MOVE`, `FINISH` and `PUT_BACK`: pages of bottles, written by
 * `CellarActor`'s `*Many` methods.
 * What each function owes is on `BatchHandler` (`contracts/batches.ts`).
 *
 * Whose bottles they are is `CellarActor`'s to decide, on every page: `open`
 * looks only to sort the ids by cellar and to refuse a call that could do
 * nothing.
 */
import { randomUUID } from "node:crypto";
import {
  BATCH_ADD_MAX,
  BATCH_IDS_PER_CALL,
  BATCH_PAGE_BOTTLES,
  type BatchBottleFields,
  type BatchBottleResult,
  type BatchEntryResult,
  type BatchHandler,
  type BatchRun,
  type BottleBefore,
  type BottlesPayload,
  CellarActorDescriptor,
  type ItemRef,
  type NewBatchEntry,
  NotFoundError,
  type StampedBottle,
  type StoredBatchEntry,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  cellarItems,
  cellarOwners,
  cellars,
  checkIns,
  itemImage,
  placeMenuItems,
} from "@cellar-assistant/db";
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  notExists,
  or,
  sql,
} from "@cellar-assistant/db/orm";
import { bottleColumns, bottleLocation } from "../../actors/cellar-actor.ts";
import type { DbOrTx } from "../db.ts";
import { ITEM_TABLES } from "../item-bindings.ts";
import { placeIsVisible } from "../unshared-places.ts";
import { requireUuid } from "../uuid.ts";
import { isCellarOwner, loadCellarAccess } from "../visibility.ts";
import type { BatchDeps } from "./index.ts";

type Handler = BatchHandler<BottlesPayload, BatchDeps>;

/** Who a batch call acts for, and with what: enough of a `BatchRun` here. */
type Runner = Pick<BatchRun, "ctx" | "batchId" | "actorUserId">;

/** An `ADD`'s and a confirmed draft's entries have no earlier state: this marks one as begun. */
export const ADD_BEGUN = { begun: true } as const;

/* -------------------------------------------------------------------------- */
/* Opening                                                                     */
/* -------------------------------------------------------------------------- */

const requireWritableCellar = async (
  db: DbOrTx,
  run: Runner,
  cellarId: string,
): Promise<string> => {
  const id = requireUuid(cellarId, "cellarId").toLowerCase();
  const access = await loadCellarAccess(db, id);
  if (access === null || !isCellarOwner(access, run.actorUserId)) {
    throw new NotFoundError(`cellar ${id} not found`);
  }
  return id;
};

const requireRow = async (
  found: Promise<readonly unknown[]>,
  what: string,
): Promise<void> => {
  if ((await found).length === 0) throw new NotFoundError(`${what} not found`);
};

/**
 * All that `addItem` would refuse, asked before anything is stored: `ADD` is
 * one page, and a page that throws is only tried again.
 */
const checkNewBottle = async (
  db: DbOrTx,
  run: Runner,
  item: ItemRef,
  bottle: BatchBottleFields,
): Promise<void> => {
  const { displayImageId, sourcePlaceId, sourceMenuItemId } = bottleColumns({
    ...bottle,
    item,
  });
  const table = ITEM_TABLES[item.type];
  await requireRow(
    db.select({ id: table.id }).from(table).where(eq(table.id, item.id)),
    `${item.type} ${item.id}`,
  );
  if (displayImageId !== null) {
    await requireRow(
      db
        .select({ id: itemImage.id })
        .from(itemImage)
        .where(eq(itemImage.id, displayImageId)),
      `image ${displayImageId}`,
    );
  }
  if (sourceMenuItemId !== null) {
    await requireRow(
      db
        .select({ id: placeMenuItems.id })
        .from(placeMenuItems)
        .where(eq(placeMenuItems.id, sourceMenuItemId)),
      `menu item ${sourceMenuItemId}`,
    );
  }
  if (
    sourcePlaceId !== null &&
    !(await placeIsVisible(
      db,
      userCtx(run.actorUserId, run.ctx.requestId),
      sourcePlaceId,
    ))
  ) {
    throw new NotFoundError(`place ${sourcePlaceId} not found`);
  }
};

export const requireBottleCount = (quantity: number): number => {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > BATCH_ADD_MAX) {
    throw new ValidationError(
      `quantity must be a whole number from 1 to ${BATCH_ADD_MAX}`,
    );
  }
  return quantity;
};

/** `count` new bottles of an `ADD`, with the ids they will have. */
export const newBottleEntries = (
  cellarId: string,
  count: number,
): NewBatchEntry[] =>
  Array.from({ length: count }, () => {
    const id = randomUUID();
    return {
      kind: "BOTTLE",
      subjectId: id,
      fromCellarId: null,
      toCellarId: cellarId,
      bottles: 1,
      bottleIds: [id],
      input: null,
    };
  });

/** In which cellar each bottle this person may write is; the others are left out. */
const cellarsOf = async (
  db: DbOrTx,
  userId: string,
  bottleIds: readonly string[],
): Promise<ReadonlyMap<string, string>> => {
  if (bottleIds.length === 0) return new Map();
  const rows = await db
    .select({ id: cellarItems.id, cellarId: cellarItems.cellarId })
    .from(cellarItems)
    .innerJoin(cellars, eq(cellars.id, cellarItems.cellarId))
    .where(
      and(
        inArray(cellarItems.id, [...bottleIds]),
        or(
          eq(cellars.createdById, userId),
          exists(
            db
              .select({ one: sql`1` })
              .from(cellarOwners)
              .where(
                and(
                  eq(cellarOwners.cellarId, cellars.id),
                  eq(cellarOwners.userId, userId),
                ),
              ),
          ),
        ),
      ),
    );
  return new Map(rows.map((row) => [row.id, row.cellarId]));
};

export const openBottleCall: Handler["open"] = async (
  { db },
  run,
  { ids, rows },
) => {
  const { payload } = run;
  if (rows !== undefined) {
    throw new ValidationError(`${payload.action} takes no rows`);
  }
  if (payload.action === "ADD") {
    if (ids !== undefined) throw new ValidationError("ADD takes no ids");
    const quantity = requireBottleCount(payload.quantity);
    const cellarId = await requireWritableCellar(
      db,
      run,
      payload.targetCellarId,
    );
    await checkNewBottle(db, run, payload.item, payload.bottle);
    return newBottleEntries(cellarId, quantity);
  }

  const asked = [
    ...new Set(
      (ids ?? []).map((id) => requireUuid(id, "bottleIds").toLowerCase()),
    ),
  ];
  if (asked.length > BATCH_IDS_PER_CALL) {
    throw new ValidationError(
      `at most ${BATCH_IDS_PER_CALL} bottles a call; send the rest as further pages`,
    );
  }
  let target: string | null = null;
  if (payload.action === "MOVE") {
    bottleLocation(payload.location);
    target = await requireWritableCellar(db, run, payload.targetCellarId);
  }
  const cellarOf = await cellarsOf(db, run.actorUserId, asked);
  return (
    asked
      .map((id): NewBatchEntry => {
        const from = cellarOf.get(id) ?? null;
        return {
          kind: "BOTTLE",
          subjectId: id,
          fromCellarId: from,
          toCellarId: from === null ? null : (target ?? from),
          bottles: 1,
          bottleIds: [id],
          input: null,
        };
      })
      // Stable, so within a cellar the order is the caller's.
      .sort((a, b) =>
        (a.fromCellarId ?? "~").localeCompare(b.fromCellarId ?? "~"),
      )
  );
};

export const bottlePageSize: Handler["pageSize"] = (entries) =>
  Math.min(entries.length, BATCH_PAGE_BOTTLES);

/* -------------------------------------------------------------------------- */
/* Pages                                                                       */
/* -------------------------------------------------------------------------- */

type BottleEntry = {
  readonly entry: StoredBatchEntry;
  readonly id: string;
};

const bottlesOf = (entries: readonly StoredBatchEntry[]): BottleEntry[] =>
  entries.flatMap((entry) =>
    entry.subjectId === null ? [] : [{ entry, id: entry.subjectId }],
  );

const resultsFor = (
  bottles: readonly BottleEntry[],
  answers: readonly BatchBottleResult[],
): BatchEntryResult[] => {
  const seqOf = new Map(bottles.map(({ entry, id }) => [id, entry.seq]));
  return answers.flatMap(({ cellarItemId, status, code, afterStamp }) => {
    const seq = seqOf.get(cellarItemId);
    if (seq === undefined) return [];
    // An undone entry keeps the stamp of the write it undid.
    return [
      { seq, status, code, ...(status === "DONE" ? { afterStamp } : {}) },
    ];
  });
};

const groupBy = <T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group === undefined) groups.set(keyOf(row), [row]);
    else group.push(row);
  }
  return groups;
};

/**
 * A cellar whose bottles another cellar's turn just wrote reads them again
 * (LB8). Always, on a repeat too: the first delivery may have died before it.
 */
const tellCellar = async (
  deps: BatchDeps,
  run: Runner,
  cellarId: string,
): Promise<void> => {
  try {
    await deps.actors(run.ctx)(CellarActorDescriptor, cellarId).bottleMovedIn();
  } catch (error) {
    // Deleted, or no longer theirs: its next read is a fresh one anyway.
    if (!(error instanceof NotFoundError)) throw error;
  }
};

/** As it is now, times as Postgres prints them so none loses its microseconds. */
const readBefore = async (
  db: DbOrTx,
  ids: readonly string[],
): Promise<ReadonlyMap<string, BottleBefore>> => {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: cellarItems.id,
      stamp: sql<string>`${cellarItems.updatedAt}::text`,
      batchId: cellarItems.batchId,
      cellarId: cellarItems.cellarId,
      location: cellarItems.location,
      percentageRemaining: sql<number>`${cellarItems.percentageRemaining}::float8`,
      openAt: sql<string | null>`${cellarItems.openAt}::text`,
      emptyAt: sql<string | null>`${cellarItems.emptyAt}::text`,
      levelBeforeEmpty: sql<
        number | null
      >`${cellarItems.levelBeforeEmpty}::float8`,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...ids]));
  return new Map(rows.map(({ id, ...before }) => [id, before]));
};

/** What this handler's own `saveBefore` stored. */
const beforeOf = (entry: StoredBatchEntry): BottleBefore | null =>
  entry.before as BottleBefore | null;

const runAdd = async (
  deps: BatchDeps,
  run: Runner,
  payload: { readonly item: ItemRef; readonly bottle: BatchBottleFields },
  cellarId: string,
  bottles: readonly BottleEntry[],
): Promise<BatchEntryResult[]> =>
  resultsFor(
    bottles,
    await addBottles(deps, run, cellarId, {
      ...payload,
      ids: bottles.map(({ id }) => id),
      // LB21. By its place in the batch, so whatever page it comes on.
      openId: bottles.find(({ entry }) => entry.seq === 0)?.id ?? null,
    }),
  );

/**
 * `ids.length` bottles alike, in one cellar. Only `openId` is open and at the
 * level asked for; the others are sealed (LB21).
 */
export const addBottles = (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: Runner,
  cellarId: string,
  {
    item,
    bottle,
    ids,
    openId,
  }: {
    readonly item: ItemRef;
    readonly bottle: BatchBottleFields;
    readonly ids: readonly string[];
    readonly openId: string | null;
  },
): Promise<readonly BatchBottleResult[]> => {
  const { openAt, percentageRemaining, ...sealed } = bottle;
  return deps
    .actors(ctx)(CellarActorDescriptor, cellarId)
    .addMany({
      batchId,
      actorUserId,
      bottles: ids.map((cellarItemId) => ({
        ...(cellarItemId === openId ? bottle : sealed),
        item,
        cellarItemId,
      })),
    });
};

export const runBottlePage: Handler["runPage"] = async (deps, run, entries) => {
  const { payload, batchId, actorUserId } = run;
  if (payload.action === "ADD") {
    await run.saveBefore(
      entries.map(({ seq }) => ({ seq, before: ADD_BEGUN })),
    );
    return runAdd(
      deps,
      run,
      payload,
      payload.targetCellarId,
      bottlesOf(entries),
    );
  }

  // Not theirs when the batch was opened: nothing about it is read or kept.
  const known = bottlesOf(entries).filter(
    ({ entry }) => entry.fromCellarId !== null,
  );
  const unseen = known.filter(({ entry }) => beforeOf(entry) === null);
  const read = await readBefore(
    deps.db,
    unseen.map(({ id }) => id),
  );
  await run.saveBefore(
    unseen.flatMap(({ entry, id }) => {
      const before = read.get(id);
      return before === undefined ? [] : [{ seq: entry.seq, before }];
    }),
  );
  const looked = known.flatMap((bottle) => {
    const before = beforeOf(bottle.entry) ?? read.get(bottle.id);
    return before === undefined ? [] : [{ ...bottle, before }];
  });

  const results = new Map<number, BatchEntryResult>(
    entries.map(({ seq }) => [
      seq,
      { seq, status: "FAILED", code: "NOT_FOUND" },
    ]),
  );
  for (const [cellarId, bottles] of groupBy(
    looked,
    ({ before }) => before.cellarId,
  )) {
    const stamped: StampedBottle[] = bottles.map(({ id, before }) => ({
      cellarItemId: id,
      stamp: before.stamp,
    }));
    const input = { batchId, actorUserId, bottles: stamped };
    const cellar = deps.actors(run.ctx)(CellarActorDescriptor, cellarId);
    const answers = await (payload.action === "MOVE"
      ? cellar.moveMany({
          ...input,
          toCellarId: payload.targetCellarId,
          location: payload.location,
        })
      : payload.action === "FINISH"
        ? cellar.finishMany(input)
        : cellar.putBackMany(input));
    for (const result of resultsFor(bottles, answers)) {
      results.set(result.seq, {
        ...result,
        // Where it was as the page found it, which `open` may have seen sooner.
        ...(payload.action === "MOVE" ? {} : { toCellarId: cellarId }),
      });
    }
  }
  if (
    payload.action === "MOVE" &&
    [...results.values()].some(({ status }) => status === "DONE")
  ) {
    await tellCellar(deps, run, payload.targetCellarId);
  }
  return [...results.values()];
};

export const undoBottlePage: Handler["undoPage"] = async (
  deps,
  run,
  entries,
) => {
  const { payload, batchId, actorUserId } = run;
  const bottles = bottlesOf(entries);
  const here = new Map(
    bottles.length === 0
      ? []
      : (
          await deps.db
            .select({ id: cellarItems.id, cellarId: cellarItems.cellarId })
            .from(cellarItems)
            .where(
              inArray(
                cellarItems.id,
                bottles.map(({ id }) => id),
              ),
            )
        ).map((row) => [row.id, row.cellarId] as const),
  );
  const results: BatchEntryResult[] = [];
  const todo: (BottleEntry & {
    readonly cellarId: string;
    readonly afterStamp: string;
    readonly restore: BottleBefore | null;
  })[] = [];
  for (const { entry, id } of bottles) {
    const cellarId = here.get(id);
    const { seq, afterStamp } = entry;
    if (cellarId === undefined) {
      // Gone is what undoing an add wanted; nothing else can be put back.
      results.push(
        payload.action === "ADD"
          ? { seq, status: "UNDONE", code: null }
          : { seq, status: "STAYED", code: "NOT_FOUND" },
      );
    } else if (afterStamp === null) {
      results.push({ seq, status: "STAYED", code: "CHANGED" });
    } else {
      const restore = payload.action === "ADD" ? null : beforeOf(entry);
      todo.push({ entry, id, cellarId, afterStamp, restore });
    }
  }

  const wrote = new Set<string>();
  const changed = new Set<string>();
  for (const [cellarId, group] of groupBy(todo, (row) => row.cellarId)) {
    const answers = await deps
      .actors(run.ctx)(CellarActorDescriptor, cellarId)
      .undoMany({
        batchId,
        actorUserId,
        bottles: group.map(({ id, afterStamp, restore }) => ({
          cellarItemId: id,
          afterStamp,
          restore,
        })),
      });
    const settled = resultsFor(group, answers);
    results.push(...settled);
    wrote.add(cellarId);
    const undone = new Set(
      settled.flatMap(({ seq, status }) => (status === "UNDONE" ? [seq] : [])),
    );
    for (const { entry, restore } of group) {
      if (!undone.has(entry.seq) || restore === null) continue;
      changed.add(restore.cellarId);
      if (entry.toCellarId !== null) changed.add(entry.toCellarId);
    }
  }
  // Both ends of a move read it again (LB8), but for a lone call's own cellar.
  // On a repeat the bottles are home already, and it is the other one's turn.
  if (payload.action === "MOVE") {
    for (const cellarId of changed) {
      if (wrote.size > 1 || !wrote.has(cellarId)) {
        await tellCellar(deps, run, cellarId);
      }
    }
  }
  return results;
};

/* -------------------------------------------------------------------------- */
/* "Make it 6" (B16)                                                           */
/* -------------------------------------------------------------------------- */

/** A batch's bottle that is still somewhere. */
export type BatchBottleNow = {
  readonly id: string;
  readonly cellarId: string;
  /** Its `updated_at`, where Undo could take it: untouched since the batch. */
  readonly untouched: string | null;
};

/** Which of a batch's bottles are left, and which of those nobody touched. */
export const bottlesNow = async (
  db: DbOrTx,
  batchId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, BatchBottleNow>> => {
  if (ids.length === 0) return new Map();
  const untouched = and(
    eq(cellarItems.batchId, batchId),
    notExists(
      db
        .select({ one: sql`1` })
        .from(checkIns)
        .where(eq(checkIns.cellarItemId, cellarItems.id)),
    ),
  );
  const rows = await db
    .select({
      id: cellarItems.id,
      cellarId: cellarItems.cellarId,
      untouched: sql<
        string | null
      >`case when ${untouched} then ${cellarItems.updatedAt}::text end`,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...ids]))
    .orderBy(asc(cellarItems.id));
  return new Map(rows.map((row) => [row.id, row]));
};

/** Takes these out, all or none. False: somebody touched one just now. */
export const removeBottles = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: Runner,
  bottles: readonly (BatchBottleNow & { readonly untouched: string })[],
): Promise<boolean> => {
  const [first] = bottles;
  if (first === undefined) return true;
  const answers = await deps
    .actors(ctx)(CellarActorDescriptor, first.cellarId)
    .undoMany({
      batchId,
      actorUserId,
      bottles: bottles.map(({ id, untouched }) => ({
        cellarItemId: id,
        afterStamp: untouched,
        restore: null,
        group: "count",
      })),
    });
  return answers.every(({ status }) => status === "UNDONE");
};
