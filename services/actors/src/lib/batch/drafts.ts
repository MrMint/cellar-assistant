/**
 * `CONFIRM_DRAFTS`, `IMPORT`, `SET_DRAFTS` and `CHECK_IN_NEW`: pages of drafts
 * and rows, through `ItemOnboardingActor`, `ItemActor`, `CellarActor` and
 * `CheckInActor`.
 * What each function owes is on `BatchHandler` (`contracts/batches.ts`).
 *
 * A draft goes in by three writes in three actors (D1): it is claimed, its
 * drink is made, its bottles are filed. A page can die between any two, and
 * each of the three answers a repeat with what it did the first time, under
 * the same ids. So the page is simply run again, and nothing here has to know
 * how far it got.
 */
import {
  BATCH_BOTTLES_MAX,
  BATCH_ENTRIES_MAX,
  BATCH_FOLLOW_UP_DELAY_MS,
  BATCH_IDS_PER_CALL,
  BATCH_PAGE_BOTTLES,
  BATCH_PAGE_DRINKS,
  BATCH_ROWS_PER_CALL,
  BarcodeActorDescriptor,
  type BatchCall,
  type BatchEntryCode,
  type BatchEntryResult,
  type BatchHandler,
  type BatchJson,
  type BatchPayloadOf,
  type BatchRun,
  barcodeActorId,
  CellarActorDescriptor,
  CheckInActorDescriptor,
  type ClaimDraftInput,
  type ClaimedDraft,
  ConflictError,
  type DraftPick,
  type DraftsPayload,
  IMPORT_ROWS_MAX,
  ItemActorDescriptor,
  ItemOnboardingActorDescriptor,
  type ItemRef,
  isActorError,
  isItemType,
  itemActorId,
  type NewBatchEntry,
  NotFoundError,
  parseDrankAt,
  type StoredBatchEntry,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  DRAFT_KINDS,
  importNeedOf,
} from "@cellar-assistant/contracts/draft-needs";
import {
  batchEntries,
  cellarItems,
  checkIns,
  itemOnboardings,
} from "@cellar-assistant/db";
import { and, asc, eq, inArray, sql } from "@cellar-assistant/db/orm";
import { requireLogInput } from "../../actors/check-in-actor.ts";
import { toFinishDrafts } from "../../actors/drafts-collection-actor.ts";
import { requireItemLimits } from "../../actors/item-actor.ts";
import {
  attributeFits,
  codeGivenTo,
  draftBeforeOf,
  draftForCheckIn,
  drinkCodeOf,
  isClosed,
} from "../../actors/item-onboarding-actor.ts";
import {
  importCellarItemId,
  importDraftId,
  missingImportItems,
  type ParsedBatchRow,
  parseBatchRows,
  rowsOfOtherMakers,
} from "../cellar-import.ts";
import { requireUuid } from "../uuid.ts";
import { isCellarOwner, loadCellarAccess } from "../visibility.ts";
import { ADD_BEGUN } from "./bottles.ts";
import type { BatchDeps } from "./index.ts";
import { takeBackDrink, userOf, withLabel } from "./label.ts";

type Handler = BatchHandler<DraftsPayload, BatchDeps>;
type ConfirmRun = BatchRun<BatchPayloadOf<"CONFIRM_DRAFTS">>;
type SetRun = BatchRun<BatchPayloadOf<"SET_DRAFTS">>;
type ImportRun = BatchRun<BatchPayloadOf<"IMPORT">>;
type CheckInRun = BatchRun<BatchPayloadOf<"CHECK_IN_NEW">>;

/** A row's own values as the `jsonb` column will hold them. */
const jsonOf = (value: object): { readonly [key: string]: BatchJson } =>
  JSON.parse(JSON.stringify(value));

const unknownAction = (run: BatchRun<DraftsPayload>): never => {
  throw new Error(`${run.payload.action} is no batch of drafts`);
};

const isConfirm = (run: BatchRun<DraftsPayload>): run is ConfirmRun =>
  run.payload.action === "CONFIRM_DRAFTS";
const isSet = (run: BatchRun<DraftsPayload>): run is SetRun =>
  run.payload.action === "SET_DRAFTS";
const isImport = (run: BatchRun<DraftsPayload>): run is ImportRun =>
  run.payload.action === "IMPORT";
const isCheckIn = (run: BatchRun<DraftsPayload>): run is CheckInRun =>
  run.payload.action === "CHECK_IN_NEW";

/* -------------------------------------------------------------------------- */
/* Opening                                                                     */
/* -------------------------------------------------------------------------- */

const idsOf = (ids: readonly string[], field: string): string[] => [
  ...new Set(ids.map((id) => requireUuid(id, field).toLowerCase())),
];

const draftEntry = (
  subjectId: string,
  rest: Partial<NewBatchEntry> = {},
): NewBatchEntry => ({
  kind: "DRAFT",
  subjectId,
  fromCellarId: null,
  toCellarId: null,
  bottles: 0,
  bottleIds: [],
  input: null,
  ...rest,
});

/**
 * D8: the ready drafts now, less those left out, against what the button
 * said. A draft that became ready, or stopped being, since the page was drawn
 * changes the total, and then nothing goes in.
 */
const openConfirm = async (
  { db }: BatchDeps,
  { actorUserId, payload }: ConfirmRun,
  call: BatchCall,
): Promise<readonly NewBatchEntry[]> => {
  if (call.page !== 0) {
    throw new ValidationError("CONFIRM_DRAFTS is one call");
  }
  const only =
    payload.only === null ? null : new Set(idsOf(payload.only, "only"));
  const except = new Set(idsOf(payload.except ?? [], "except"));
  const ready = (await toFinishDrafts(db, actorUserId)).filter(
    ({ id, need }) =>
      need === null && !except.has(id) && (only === null || only.has(id)),
  );
  const entries = ready.map(({ id, cellarId, quantity }) =>
    draftEntry(id, {
      toCellarId: cellarId,
      bottles: cellarId === null ? 0 : quantity,
    }),
  );
  const bottles = entries.reduce((sum, entry) => sum + entry.bottles, 0);
  if (
    entries.length !== payload.expectedDrinks ||
    bottles !== payload.expectedBottles
  ) {
    throw new ConflictError(
      `${entries.length} drink(s) and ${bottles} bottle(s) are ready now`,
      "READY_CHANGED",
    );
  }
  if (entries.length === 0) throw new ValidationError("no draft is ready");
  if (entries.length > BATCH_ENTRIES_MAX || bottles > BATCH_BOTTLES_MAX) {
    throw new ValidationError(
      `at most ${BATCH_ENTRIES_MAX} drinks and ${BATCH_BOTTLES_MAX} bottles at a time`,
    );
  }
  return entries;
};

/** The pick itself, once for the call: a bad one refuses it, not each draft. */
const requirePick = async (
  { db }: BatchDeps,
  actorUserId: string,
  pick: DraftPick,
): Promise<void> => {
  if (Object.keys(pick).length !== 1) {
    throw new ValidationError("pick one of kind, year or cellarId");
  }
  if ("cellarId" in pick) {
    const cellarId = requireUuid(pick.cellarId, "cellarId");
    const cellar = await loadCellarAccess(db, cellarId);
    if (cellar === null || !isCellarOwner(cellar, actorUserId)) {
      throw new NotFoundError(`cellar ${cellarId} not found`);
    }
    return;
  }
  if ("year" in pick) {
    const { vintage, nonVintage } = pick.year;
    if ((vintage == null) === (nonVintage !== true)) {
      throw new ValidationError("a year is a vintage or nonVintage, not both");
    }
    if (vintage != null) {
      requireItemLimits("SAKE", { attributes: { vintageYear: vintage } });
    }
    return;
  }
  const { itemType, style } = pick.kind;
  if (!isItemType(itemType)) {
    throw new ValidationError(`"${String(itemType)}" is not an item type`);
  }
  if (style == null) return;
  const { styleKey } = DRAFT_KINDS[itemType];
  if (!(await attributeFits(db, itemType, styleKey, style))) {
    throw new ValidationError(
      `"${style}" is not a style of ${itemType.toLowerCase()}`,
    );
  }
};

/** Marks a `SET_DRAFTS` entry for {@link draftPageSize}, which sees no action. */
const SET_ENTRY = "SET_DRAFTS";

const openSet = async (
  deps: BatchDeps,
  { actorUserId, payload }: SetRun,
  call: BatchCall,
): Promise<readonly NewBatchEntry[]> => {
  const ids = idsOf(call.ids ?? [], "ids");
  if (ids.length === 0 || ids.length > BATCH_IDS_PER_CALL) {
    throw new ValidationError(`ids takes 1 to ${BATCH_IDS_PER_CALL} drafts`);
  }
  await requirePick(deps, actorUserId, payload.pick);
  return ids.map((id) => draftEntry(id, { input: SET_ENTRY }));
};

/** An import entry's row, as `openImport` stored it. */
const rowOf = ({ input }: Pick<NewBatchEntry, "input">): ParsedBatchRow =>
  input as unknown as ParsedBatchRow;

/**
 * A row is known by its `rowIndex`, which is what its bottles' and its draft's
 * ids are made from, so one that came on an earlier call is not taken twice.
 */
const openImport = async (
  { db }: BatchDeps,
  { batchId, actorUserId, payload }: ImportRun,
  call: BatchCall,
): Promise<readonly NewBatchEntry[]> => {
  const rows = parseBatchRows(call.rows ?? []);
  if (rows.length === 0 || rows.length > BATCH_ROWS_PER_CALL) {
    throw new ValidationError(`rows takes 1 to ${BATCH_ROWS_PER_CALL} rows`);
  }
  const cellarId = requireUuid(
    payload.targetCellarId,
    "targetCellarId",
  ).toLowerCase();
  const cellar = await loadCellarAccess(db, cellarId);
  if (cellar === null || !isCellarOwner(cellar, actorUserId)) {
    throw new NotFoundError(`cellar ${cellarId} not found`);
  }
  const held = new Set(
    (
      await db
        .select({ input: batchEntries.input })
        .from(batchEntries)
        .where(eq(batchEntries.batchId, batchId))
    ).map(({ input }) => rowOf({ input: input as BatchJson }).rowIndex),
  );
  const fresh = rows.filter(({ rowIndex }) => !held.has(rowIndex));
  if (held.size + fresh.length > IMPORT_ROWS_MAX) {
    throw new ValidationError(
      `an import takes at most ${IMPORT_ROWS_MAX} rows`,
    );
  }
  const missing = new Set(
    (await missingImportItems(db, fresh)).map(({ id }) => id),
  );
  const others = await rowsOfOtherMakers(db, fresh);
  // R-336: nobody chose another maker's drink, so its draft asks Which one?
  const kept = fresh.map((row) =>
    row.itemId !== null &&
    row.name !== null &&
    others.has(row.rowIndex) &&
    !missing.has(row.itemId)
      ? { ...row, itemId: null, askWhichOne: true }
      : row,
  );
  return kept.map((row) => ({
    kind: "ROW",
    subjectId: null,
    fromCellarId: null,
    toCellarId: cellarId,
    // What goes in: a row sure to stay a draft holds none (R-334).
    bottles: importNeedOf(row) === null ? row.quantity : 0,
    bottleIds: [],
    input: jsonOf(row),
  }));
};

/**
 * D16: everything the page would refuse for good is refused here, where the
 * sheet is still open: the draft, its answers, and the log but for its drink.
 */
const openCheckIn = async (
  { db }: BatchDeps,
  { ctx, actorUserId, payload }: CheckInRun,
  call: BatchCall,
): Promise<readonly NewBatchEntry[]> => {
  if (call.page !== 0) throw new ValidationError("CHECK_IN_NEW is one call");
  const { log } = payload;
  if (log.item != null || log.bottle != null || log.recipeId != null) {
    throw new ValidationError(
      "the log names no item, bottle or recipe: its drink is the draft's",
    );
  }
  const draftId = requireUuid(payload.draftId, "draftId").toLowerCase();
  const checkInId = requireUuid(payload.checkInId, "checkInId").toLowerCase();
  const [draft] = await db
    .select()
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.id, draftId),
        eq(itemOnboardings.userId, actorUserId),
      ),
    );
  if (draft === undefined)
    throw new NotFoundError(`draft ${draftId} not found`);
  if (isClosed(draft)) {
    throw new ConflictError(`draft ${draftId} is already finished`);
  }
  await draftForCheckIn(db, draft, payload);
  await requireLogInput(db, userOf(ctx, actorUserId), actorUserId, log);
  parseDrankAt(log.drankAt, new Date());
  const [taken] = await db
    .select({ createdById: checkIns.createdById })
    .from(checkIns)
    .where(eq(checkIns.id, checkInId));
  if (taken !== undefined) {
    throw taken.createdById === actorUserId
      ? new ConflictError(`check-in ${checkInId} is already logged`)
      : new NotFoundError(`check-in ${checkInId} not found`);
  }
  return [draftEntry(draftId)];
};

export const openDraftCall: Handler["open"] = async (deps, run, call) => {
  if (isConfirm(run)) return openConfirm(deps, run, call);
  if (isSet(run)) return openSet(deps, run, call);
  if (isImport(run)) return openImport(deps, run, call);
  if (isCheckIn(run)) return openCheckIn(deps, run, call);
  return unknownAction(run);
};

/**
 * B7: ten drinks, and no more bottles than one page writes. An import's
 * matched rows make no drink, so only their bottles count.
 */
export const draftPageSize: Handler["pageSize"] = (entries) => {
  if (entries[0]?.input === SET_ENTRY) return entries.length;
  let size = 0;
  let bottles = 0;
  let drinks = 0;
  for (const entry of entries) {
    bottles += entry.bottles;
    if (entry.kind !== "ROW" || rowOf(entry).itemId === null) drinks += 1;
    if (
      size > 0 &&
      (bottles > BATCH_PAGE_BOTTLES || drinks > BATCH_PAGE_DRINKS)
    ) {
      break;
    }
    size += 1;
  }
  return Math.max(size, 1);
};

/* -------------------------------------------------------------------------- */
/* Running                                                                     */
/* -------------------------------------------------------------------------- */

type Outcome = Omit<BatchEntryResult, "seq">;

const failed = (code: BatchEntryCode): Outcome => ({ status: "FAILED", code });
const stayed = (code: BatchEntryCode): Outcome => ({ status: "STAYED", code });

/** An actor's own no, which asking again would not change. */
const isRefusal = (error: unknown): boolean =>
  isActorError(error) && error.code !== "BUDGET_EXCEEDED";

/**
 * {@link eachInTurn}'s work on a draft: every entry but an import's row is
 * opened with its own.
 */
const onDraft =
  (
    refused: (code: BatchEntryCode) => Outcome,
    work: (entry: StoredBatchEntry, draftId: string) => Promise<Outcome>,
  ) =>
  async (entry: StoredBatchEntry): Promise<Outcome> =>
    entry.subjectId === null
      ? refused("NOT_FOUND")
      : work(entry, entry.subjectId);

/**
 * One entry after the other, each committed by its actors as it goes. What an
 * actor refuses is that entry's answer. Anything else (a lost connection, an
 * actor restarting) ends the page: the entries before it are answered, and
 * the rest come again. With none before it, it is thrown, so the outbox waits
 * before it tries.
 */
const eachInTurn = async (
  entries: readonly StoredBatchEntry[],
  refused: (code: BatchEntryCode) => Outcome,
  work: (entry: StoredBatchEntry) => Promise<Outcome>,
): Promise<readonly BatchEntryResult[]> => {
  const results: BatchEntryResult[] = [];
  for (const entry of entries) {
    const { seq } = entry;
    try {
      results.push({ seq, ...(await work(entry)) });
    } catch (error) {
      if (isRefusal(error)) {
        results.push({ seq, ...refused("FAILED") });
      } else if (results.length > 0) {
        return results;
      } else {
        throw error;
      }
    }
  }
  return results;
};

/** The drink this draft's claim promised its code to (LB28), and the code. */
const givenBy = async (
  { db }: BatchDeps,
  { actorUserId }: BatchRun,
  draftId: string,
): Promise<{ item: ItemRef; code: string } | null> => {
  const [draft] = await db
    .select({
      type: itemOnboardings.itemType,
      defaults: itemOnboardings.defaults,
      barcode: itemOnboardings.barcode,
      barcodeType: itemOnboardings.barcodeType,
    })
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.id, draftId),
        eq(itemOnboardings.userId, actorUserId),
      ),
    );
  const id = codeGivenTo(draft?.defaults);
  if (draft === undefined || id === null || draft.barcode === null) return null;
  return {
    item: { type: draft.type as ItemRef["type"], id },
    code: barcodeActorId(draft.barcode, draft.barcodeType),
  };
};

/**
 * The code the claim promised its drink, linked as its creator links one: only
 * the outbox may set it on the drink (LB19). A repeat changes nothing; refused,
 * the code stays off and the bottles go in all the same (LB28).
 */
const giveCode = async (
  deps: BatchDeps,
  run: BatchRun,
  draftId: string,
): Promise<void> => {
  const given = await givenBy(deps, run, draftId);
  if (given === null) return;
  // Still without one: another code set since is not written over.
  if ((await drinkCodeOf(deps.db, given.item))?.code !== null) return;
  try {
    await deps
      .actors(run.ctx)(BarcodeActorDescriptor, given.code)
      .linkItem({ itemType: given.item.type, itemId: given.item.id });
  } catch (error) {
    if (!isRefusal(error)) throw error;
  }
};

/**
 * Taken off again, before the draft opens and forgets that it gave it. No
 * person may do that, so a page run in their turn stops here and is left to
 * its outbox row, which does it again as the system. The link is on the drink
 * by then too.
 */
const takeBackCode = async (
  deps: BatchDeps,
  run: BatchRun,
  draftId: string,
): Promise<void> => {
  const given = await givenBy(deps, run, draftId);
  if (given === null) return;
  const code = (await drinkCodeOf(deps.db, given.item))?.code;
  if (code !== null && code !== given.code) return;
  if (run.ctx.viewerId !== null) {
    throw new Error(`the outbox takes the code of draft ${draftId} back`);
  }
  if (code === null) return;
  await deps
    .actors(run.ctx)(ItemActorDescriptor, itemActorId(given.item))
    .setBarcode({ code: null });
};

/** The drink a claim names, made now unless the catalog has it. */
const makeDrink = async (
  deps: BatchDeps,
  run: BatchRun,
  { item, exists, create, brandId }: ClaimedDraft,
): Promise<void> => {
  if (exists) return;
  const drink = deps.actors(run.ctx)(ItemActorDescriptor, itemActorId(item));
  await drink.create({ ...create, followUpDelayMs: BATCH_FOLLOW_UP_DELAY_MS });
  if (brandId !== null) await drink.linkBrand({ brandId, isPrimary: true });
};

/** The claim's bottles, in its cellar: `null`, or why they did not go in. */
const fileBottles = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: BatchRun,
  { item, cellarId, bottleIds, bottle }: ClaimedDraft,
): Promise<BatchEntryCode | null> => {
  if (cellarId === null) return null;
  const results = await deps
    .actors(ctx)(CellarActorDescriptor, cellarId)
    .addMany({
      batchId,
      actorUserId,
      bottles: bottleIds.map((cellarItemId) => ({
        ...bottle,
        item,
        cellarItemId,
      })),
    });
  const refused = results.find(({ status }) => status !== "DONE");
  return refused === undefined ? null : (refused.code ?? "FAILED");
};

/**
 * One draft made a drink, then `put` where it goes: a cellar, or the log.
 * What is refused on the way leaves nothing behind.
 */
const finishDraft = async (
  deps: BatchDeps,
  run: BatchRun,
  draftId: string,
  {
    checkIn = null,
    keep = false,
    put,
  }: {
    readonly checkIn?: ClaimDraftInput["checkIn"];
    /** The batch made the draft: one put back open is still the batch's. */
    readonly keep?: boolean;
    readonly put: (claimed: ClaimedDraft) => Promise<BatchEntryCode | null>;
  },
): Promise<Outcome> => {
  const { batchId, actorUserId } = run;
  const draft = deps.actors(run.ctx)(ItemOnboardingActorDescriptor, draftId);
  const answer = await draft.claimForBatch({ batchId, actorUserId, checkIn });
  if (answer.claimed === null) {
    const { code } = answer;
    if (code !== "ALREADY_THERE" && code !== "NOT_FOUND") return failed(code);
    // A log waits for its own draft: one gone another way is no log.
    if (checkIn !== null) return failed("CHANGED");
    // R-404: another device put it in, or threw it away, since this batch
    // looked. There is nothing left to do for it, and nothing went wrong.
    return { status: "SKIPPED", code };
  }
  const { claimed } = answer;
  const { item, exists, cellarId, bottleIds, afterStamp, labelFileId } =
    claimed;

  let refusal: { code: BatchEntryCode } | null = null;
  try {
    await makeDrink(deps, run, claimed);
    if (exists) await giveCode(deps, run, draftId);
    const code = await put(await withLabel(deps, run, claimed));
    if (code !== null) refusal = { code };
  } catch (error) {
    if (!isRefusal(error)) throw error;
    refusal = { code: "FAILED" };
  }
  if (refusal !== null) {
    // Nothing went in, so nothing is left: no drink nobody has, and the draft
    // on To finish as it was.
    await takeBackDrink(deps, run, exists ? null : item, labelFileId);
    await takeBackCode(deps, run, draftId);
    const reopened = await draft.reopenFromBatch({
      batchId,
      actorUserId,
      afterStamp,
      discard: false,
      keep,
    });
    return keep
      ? { ...failed(refusal.code), afterStamp: reopened.afterStamp }
      : failed(refusal.code);
  }
  return {
    status: "DONE",
    code: null,
    toCellarId: cellarId,
    bottles: bottleIds.length,
    bottleIds,
    afterStamp,
    created: exists ? null : item,
  };
};

const confirmDraft = (
  deps: BatchDeps,
  run: ConfirmRun,
  draftId: string,
): Promise<Outcome> =>
  finishDraft(deps, run, draftId, {
    put: (claimed) => fileBottles(deps, run, claimed),
  });

/** The rows whose drink the catalog has: their bottles, in one write. */
const addMatched = async (
  deps: BatchDeps,
  run: ImportRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly BatchEntryResult[]> => {
  if (entries.length === 0) return [];
  const { batchId, actorUserId, payload } = run;
  const cellarId = payload.targetCellarId.toLowerCase();
  const missing = new Set(
    (await missingImportItems(deps.db, entries.map(rowOf))).map(
      ({ type, id }) => `${type}:${id}`,
    ),
  );
  const planned = entries.map((entry) => {
    const { itemId, itemType, quantity, rowIndex } = rowOf(entry);
    const item =
      itemId === null ||
      itemType === null ||
      missing.has(`${itemType}:${itemId}`)
        ? null
        : { type: itemType, id: itemId };
    const bottleIds = Array.from({ length: quantity }, (_, n) =>
      importCellarItemId(cellarId, batchId, rowIndex, n),
    );
    return { seq: entry.seq, item, bottleIds };
  });
  const bottles = planned.flatMap(({ item, bottleIds }) =>
    item === null
      ? []
      : bottleIds.map((cellarItemId) => ({
          cellarItemId,
          item,
          sourceType: "import" as const,
        })),
  );
  const refusals = new Map<string, BatchEntryCode>();
  if (bottles.length > 0) {
    await run.saveBefore(
      planned.flatMap(({ seq, item }) =>
        item === null ? [] : [{ seq, before: ADD_BEGUN }],
      ),
    );
    try {
      const results = await deps
        .actors(run.ctx)(CellarActorDescriptor, cellarId)
        .addMany({ batchId, actorUserId, bottles });
      for (const { cellarItemId, status, code } of results) {
        if (status !== "DONE") refusals.set(cellarItemId, code ?? "FAILED");
      }
    } catch (error) {
      if (!isRefusal(error)) throw error;
      for (const { cellarItemId } of bottles) {
        refusals.set(cellarItemId, "FAILED");
      }
    }
  }
  return planned.map(({ seq, item, bottleIds }) => {
    const code =
      item === null
        ? "NOT_FOUND"
        : bottleIds.map((id) => refusals.get(id)).find((each) => each);
    return code === undefined
      ? {
          seq,
          status: "DONE",
          code: null,
          bottles: bottleIds.length,
          bottleIds,
        }
      : { seq, ...failed(code) };
  });
};

/**
 * A row that is no drink of the catalog's yet: a draft, and with everything it
 * needs, straight in. One that isn't ready is `DONE` too: it is on To finish,
 * which is where the import said it would go.
 */
const importRow = async (
  deps: BatchDeps,
  run: ImportRun,
  entry: StoredBatchEntry,
): Promise<Outcome> => {
  const { batchId, actorUserId, payload } = run;
  const cellarId = payload.targetCellarId.toLowerCase();
  const row = rowOf(entry);
  const draftId = importDraftId(actorUserId, cellarId, batchId, row.rowIndex);
  const opened = await deps
    .actors(run.ctx)(ItemOnboardingActorDescriptor, draftId)
    .openFromBatch({ batchId, actorUserId, cellarId, row });
  if (opened.status !== "DONE") return failed(opened.code ?? "FAILED");
  const asDraft = (afterStamp: string | null): Outcome => ({
    status: "DONE",
    code: null,
    subjectId: draftId,
    bottles: 0,
    bottleIds: [],
    afterStamp,
  });
  // The person has been at it since a first try: it is theirs to finish.
  if (opened.afterStamp === null) return asDraft(null);
  const outcome = await finishDraft(deps, run, draftId, {
    keep: true,
    put: (claimed) =>
      fileBottles(deps, run, {
        ...claimed,
        bottle: { ...claimed.bottle, sourceType: "import" },
      }),
  });
  return outcome.status === "DONE"
    ? { ...outcome, subjectId: draftId }
    : asDraft(outcome.afterStamp ?? opened.afterStamp);
};

const runImport = async (
  deps: BatchDeps,
  run: ImportRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly BatchEntryResult[]> => {
  const matched = entries.filter((entry) => rowOf(entry).itemId !== null);
  const others = entries.filter((entry) => rowOf(entry).itemId === null);
  const added = await addMatched(deps, run, matched);
  try {
    return [
      ...added,
      ...(await eachInTurn(others, failed, async (entry) => {
        await run.saveBefore([{ seq: entry.seq, before: ADD_BEGUN }]);
        return importRow(deps, run, entry);
      })),
    ];
  } catch (error) {
    // The rows that are in are answered; the others come again.
    if (added.length > 0) return added;
    throw error;
  }
};

/** D16: the drink, then the log that says it was had. No bottle anywhere. */
const checkInDraft = (
  deps: BatchDeps,
  run: CheckInRun,
  draftId: string,
): Promise<Outcome> => {
  const { ctx, actorUserId, payload } = run;
  const { itemType, fields, confirmedFields, vintageAnswer } = payload;
  return finishDraft(deps, run, draftId, {
    checkIn: { itemType, fields, confirmedFields, vintageAnswer },
    put: async ({ item }) => {
      const checkInId = payload.checkInId.toLowerCase();
      const { entry } = await deps
        .actors(userOf(ctx, actorUserId))(CheckInActorDescriptor, checkInId)
        .log({ ...payload.log, item });
      // An id somebody logged under since the call came names another drink.
      return entry.item?.id === item.id ? null : "ALREADY_THERE";
    },
  });
};

const stampOf = (before: BatchJson): string | null =>
  typeof before === "object" &&
  before !== null &&
  "stamp" in before &&
  typeof before.stamp === "string"
    ? before.stamp
    : null;

const runSet = async (
  deps: BatchDeps,
  run: SetRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly BatchEntryResult[]> => {
  const { batchId, actorUserId, payload } = run;
  const ids = entries.flatMap(({ subjectId }) =>
    subjectId === null ? [] : [subjectId],
  );
  const rows = await deps.db
    .select({
      row: itemOnboardings,
      stamp: sql<string>`${itemOnboardings.updatedAt}::text`,
    })
    .from(itemOnboardings)
    .where(
      and(
        inArray(itemOnboardings.id, ids),
        eq(itemOnboardings.userId, actorUserId),
      ),
    );
  const found = new Map(rows.map((each) => [each.row.id, each]));
  await run.saveBefore(
    entries.flatMap(({ seq, subjectId }) => {
      const each = found.get(subjectId ?? "");
      return each === undefined
        ? []
        : [
            {
              seq,
              before: {
                ...jsonOf(draftBeforeOf(each.row)),
                batchId: each.row.batchId,
                stamp: each.stamp,
              },
            },
          ];
    }),
  );
  const patch = onDraft(failed, async ({ before }, subjectId) => {
    // On a repeat, the write its `before` was taken for: a draft the person
    // has changed in between is theirs, and Undo would lose that change.
    const stamp = stampOf(before) ?? found.get(subjectId)?.stamp;
    if (stamp === undefined) return failed("NOT_FOUND");
    return deps
      .actors(run.ctx)(ItemOnboardingActorDescriptor, subjectId)
      .patchDraft({
        batchId,
        actorUserId,
        stamp,
        pick: payload.pick,
      });
  });
  return eachInTurn(entries, failed, patch);
};

export const runDraftPage: Handler["runPage"] = async (deps, run, entries) => {
  if (isSet(run)) return runSet(deps, run, entries);
  if (isImport(run)) return runImport(deps, run, entries);
  const finish = onDraft(failed, async ({ seq }, draftId) => {
    // Begun: should this die now, Stop and Undo know there may be a drink
    // to finish or take back. One at a time, so they finish no others.
    await run.saveBefore([{ seq, before: ADD_BEGUN }]);
    if (isConfirm(run)) return confirmDraft(deps, run, draftId);
    if (isCheckIn(run)) return checkInDraft(deps, run, draftId);
    return unknownAction(run);
  });
  return eachInTurn(entries, failed, finish);
};

/* -------------------------------------------------------------------------- */
/* Undoing                                                                     */
/* -------------------------------------------------------------------------- */

/** A stamp no row has, so what is asked to match it reads as changed. */
const NEVER = "-infinity";

/** Why some of an entry's own stays, and which bottles do. */
type Kept = {
  readonly code: BatchEntryCode;
  readonly bottleIds: readonly string[];
};

/** Stayed, with only the bottles that did: the rest are out (LB34). */
const keptOf = ({ code, bottleIds }: Kept): Outcome => ({
  ...stayed(code),
  bottleIds,
  bottles: bottleIds.length,
});

/**
 * LB34: bottle by bottle. One that somebody has written since (which clears
 * its `batch_id`) or logged stays, and the others come out. One that is gone
 * was taken by this page before it died, or by the person: out either way.
 *
 * `null` when none stays.
 */
const takeOutBottles = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: BatchRun,
  { bottleIds }: StoredBatchEntry,
): Promise<Kept | null> => {
  if (bottleIds.length === 0) return null;
  const there = await deps.db
    .select({
      cellarItemId: cellarItems.id,
      cellarId: cellarItems.cellarId,
      batchId: cellarItems.batchId,
      afterStamp: sql<string>`${cellarItems.updatedAt}::text`,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...bottleIds]))
    .orderBy(asc(cellarItems.id));
  const ours = there.filter((bottle) => bottle.batchId === batchId);
  const kept = new Set(
    there.flatMap((bottle) =>
      bottle.batchId === batchId ? [] : [bottle.cellarItemId],
    ),
  );
  let code: BatchEntryCode = "CHANGED";
  const [first] = ours;
  if (first !== undefined) {
    // Whatever moves one takes this batch's mark off, so these are together.
    const results = await deps
      .actors(ctx)(CellarActorDescriptor, first.cellarId)
      .undoMany({
        batchId,
        actorUserId,
        bottles: ours.map(({ cellarItemId, afterStamp }) => ({
          cellarItemId,
          afterStamp,
          restore: null,
        })),
      });
    for (const result of results) {
      if (result.status === "UNDONE") continue;
      kept.add(result.cellarItemId);
      code = result.code ?? code;
    }
  }
  return kept.size === 0
    ? null
    : { code, bottleIds: bottleIds.filter((id) => kept.has(id)) };
};

/**
 * Undo's `remove` of the log: `null`, or why it stays. One that is gone
 * already was taken by a first try, or by the person.
 */
const takeOutLog = async (
  deps: BatchDeps,
  { ctx, actorUserId, payload }: CheckInRun,
): Promise<BatchEntryCode | null> => {
  try {
    await deps
      .actors(userOf(ctx, actorUserId))(
        CheckInActorDescriptor,
        payload.checkInId.toLowerCase(),
      )
      .remove();
    return null;
  } catch (error) {
    if (!isActorError(error)) throw error;
    if (error.code === "NOT_FOUND") return null;
    // A friend it was logged for has added to it, so it is theirs.
    if (error.code === "FORBIDDEN") return "CHANGED";
    throw error;
  }
};

/** What {@link finishDraft} did, taken back in the opposite order. */
const undoFinish = async (
  deps: BatchDeps,
  run: BatchRun,
  entry: StoredBatchEntry,
  draftId: string,
  {
    discard,
    takeOut,
  }: {
    /** The batch made the draft too. */
    readonly discard: boolean;
    /** A check-in's log, which goes only with its draft. */
    readonly takeOut?: () => Promise<BatchEntryCode | null>;
  },
): Promise<Outcome> => {
  const { batchId, actorUserId } = run;
  const [draft] = await deps.db
    .select({
      status: itemOnboardings.status,
      batchId: itemOnboardings.batchId,
      labelFileId: itemOnboardings.frontLabelImageId,
    })
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.id, draftId),
        eq(itemOnboardings.userId, actorUserId),
      ),
    );
  // Whatever became of the draft since (LB34).
  const bottles = await takeOutBottles(deps, run, entry);
  if (bottles !== null) return keptOf(bottles);
  /** The draft stays by itself: what bottles it had are out. */
  const alone = (code: BatchEntryCode): Outcome =>
    entry.bottleIds.length === 0
      ? stayed(code)
      : keptOf({ code, bottleIds: [] });
  if (draft === undefined) return alone("NOT_FOUND");
  // Reopened already is fine; finished again by hand or deleted since is the
  // person's own last word.
  const undone = discard ? "DISCARDED" : "NEEDS_DETAILS";
  if (draft.status !== undone && draft.batchId !== batchId) {
    return alone("CHANGED");
  }
  const kept = (await takeOut?.()) ?? null;
  if (kept !== null) return alone(kept);
  await takeBackDrink(deps, run, entry.created, draft.labelFileId);
  await takeBackCode(deps, run, draftId);
  const reopened = await deps
    .actors(run.ctx)(ItemOnboardingActorDescriptor, draftId)
    .reopenFromBatch({
      batchId,
      actorUserId,
      // Its last write was perhaps never answered; then its own says so.
      afterStamp: entry.afterStamp ?? NEVER,
      discard,
    });
  return reopened.status === "UNDONE"
    ? reopened
    : { ...alone(reopened.code ?? "CHANGED"), afterStamp: reopened.afterStamp };
};

/**
 * The entries with the stamps to undo them by (R-341). A draft a later
 * `SET_DRAFTS` wrote, and an Undo of that gave back, has this batch's mark
 * again under a newer stamp: that one is taken for it. A person's write takes
 * the mark off for good, so what they changed is never among these.
 */
const handedBack = async (
  { db }: BatchDeps,
  { batchId }: BatchRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly StoredBatchEntry[]> => {
  const asked = entries.flatMap(({ subjectId, afterStamp }) =>
    subjectId === null || afterStamp === null
      ? []
      : [{ id: subjectId, stamp: afterStamp }],
  );
  if (asked.length === 0) return entries;
  // `batch_entries` has no index on the draft: read once for the page.
  const { rows } = await db.execute<{ id: string; stamp: string }>(sql`
    select d.id, d.updated_at::text as stamp
    from jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
      as a(id uuid, stamp timestamptz)
    join public.item_onboardings d on d.id = a.id
    where d.batch_id = ${batchId}::uuid and d.updated_at <> a.stamp
      and (d.id, a.stamp) in (
        select e.subject_id, (e.before ->> 'stamp')::timestamptz
        from public.batch_entries e
        where e.kind = 'DRAFT'
          and (e.before ->> 'batchId')::uuid = ${batchId}::uuid
      )
  `);
  const now = new Map(rows.map(({ id, stamp }) => [id, stamp]));
  return entries.map((entry) => ({
    ...entry,
    afterStamp: now.get(entry.subjectId ?? "") ?? entry.afterStamp,
  }));
};

/** A row's bottles, and its draft with the drink made of it. */
const undoRow = async (
  deps: BatchDeps,
  run: ImportRun,
  entry: StoredBatchEntry,
): Promise<Outcome> => {
  if (entry.subjectId !== null) {
    return undoFinish(deps, run, entry, entry.subjectId, {
      discard: true,
    });
  }
  const kept = await takeOutBottles(deps, run, entry);
  return kept === null ? { status: "UNDONE", code: null } : keptOf(kept);
};

export const undoDraftPage: Handler["undoPage"] = async (deps, run, page) => {
  const entries = await handedBack(deps, run, page);
  if (isImport(run)) {
    return eachInTurn(entries, stayed, (entry) => undoRow(deps, run, entry));
  }
  const undo = onDraft(stayed, async (entry, draftId) => {
    if (isConfirm(run)) {
      return undoFinish(deps, run, entry, draftId, {
        discard: false,
      });
    }
    if (isCheckIn(run)) {
      return undoFinish(deps, run, entry, draftId, {
        discard: false,
        takeOut: () => takeOutLog(deps, run),
      });
    }
    if (isSet(run)) {
      const { batchId, actorUserId } = run;
      const { status, code, afterStamp } = await deps
        .actors(run.ctx)(ItemOnboardingActorDescriptor, draftId)
        .unpatchDraft({
          batchId,
          actorUserId,
          afterStamp: entry.afterStamp ?? NEVER,
          before: entry.before,
        });
      // One that stays keeps its stamp: another Undo may take it back.
      return status === "STAYED" && code !== null
        ? stayed(code)
        : { status, code, afterStamp };
    }
    return unknownAction(run);
  });
  return eachInTurn(entries, stayed, undo);
};
