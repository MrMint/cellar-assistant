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
  type BatchCall,
  type BatchEntryCode,
  type BatchEntryResult,
  type BatchHandler,
  type BatchJson,
  type BatchPayloadOf,
  type BatchRun,
  CellarActorDescriptor,
  type ClaimedDraft,
  ConflictError,
  type DraftPick,
  type DraftsPayload,
  ItemActorDescriptor,
  ItemOnboardingActorDescriptor,
  isActorError,
  isItemType,
  itemActorId,
  type NewBatchEntry,
  NotFoundError,
  notBuilt,
  type StoredBatchEntry,
  ValidationError,
} from "@cellar-assistant/contracts";
import { DRAFT_KINDS } from "@cellar-assistant/contracts/draft-needs";
import { cellarItems, itemOnboardings } from "@cellar-assistant/db";
import { and, eq, inArray, sql } from "@cellar-assistant/db/orm";
import { toFinishDrafts } from "../../actors/drafts-collection-actor.ts";
import { requireItemLimits } from "../../actors/item-actor.ts";
import {
  attributeFits,
  draftBeforeOf,
} from "../../actors/item-onboarding-actor.ts";
import { requireUuid } from "../uuid.ts";
import { isCellarOwner, loadCellarAccess } from "../visibility.ts";
import { ADD_BEGUN } from "./bottles.ts";
import type { BatchDeps } from "./index.ts";

type Handler = BatchHandler<DraftsPayload, BatchDeps>;
type ConfirmRun = BatchRun<BatchPayloadOf<"CONFIRM_DRAFTS">>;
type SetRun = BatchRun<BatchPayloadOf<"SET_DRAFTS">>;

const isConfirm = (run: BatchRun<DraftsPayload>): run is ConfirmRun =>
  run.payload.action === "CONFIRM_DRAFTS";
const isSet = (run: BatchRun<DraftsPayload>): run is SetRun =>
  run.payload.action === "SET_DRAFTS";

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

export const openDraftCall: Handler["open"] = async (deps, run, call) => {
  if (isConfirm(run)) return openConfirm(deps, run, call);
  if (isSet(run)) return openSet(deps, run, call);
  return notBuilt(`openDraftCall for ${run.payload.action}`);
};

/** B7: ten drinks, and no more bottles than one page writes. */
export const draftPageSize: Handler["pageSize"] = (entries) => {
  if (entries[0]?.input === SET_ENTRY) return entries.length;
  let size = 0;
  let bottles = 0;
  for (const entry of entries.slice(0, BATCH_PAGE_DRINKS)) {
    bottles += entry.bottles;
    if (size > 0 && bottles > BATCH_PAGE_BOTTLES) break;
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
  work: (entry: StoredBatchEntry, subjectId: string) => Promise<Outcome>,
): Promise<readonly BatchEntryResult[]> => {
  const results: BatchEntryResult[] = [];
  for (const entry of entries) {
    const { seq, subjectId } = entry;
    try {
      results.push({
        seq,
        ...(subjectId === null
          ? refused("NOT_FOUND")
          : await work(entry, subjectId)),
      });
    } catch (error) {
      if (isActorError(error) && error.code !== "BUDGET_EXCEEDED") {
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

const confirmDraft = async (
  deps: BatchDeps,
  run: ConfirmRun,
  draftId: string,
): Promise<Outcome> => {
  const { batchId, actorUserId } = run;
  const draft = deps.actors(run.ctx)(ItemOnboardingActorDescriptor, draftId);
  const answer = await draft.claimForBatch({ batchId, actorUserId });
  if (answer.claimed === null) return failed(answer.code);
  const { claimed } = answer;
  const { item, exists, cellarId, bottleIds, afterStamp } = claimed;

  let refusal: { code: BatchEntryCode } | null = null;
  try {
    await makeDrink(deps, run, claimed);
    const code = await fileBottles(deps, run, claimed);
    if (code !== null) refusal = { code };
  } catch (error) {
    if (!isActorError(error) || error.code === "BUDGET_EXCEEDED") throw error;
    refusal = { code: "FAILED" };
  }
  if (refusal !== null) {
    // Nothing went in, so nothing is left: no drink nobody has, and the draft
    // on To finish as it was.
    if (!exists) {
      await deps
        .actors(run.ctx)(ItemActorDescriptor, itemActorId(item))
        .takeBackCreated({
          actorUserId,
        });
    }
    await draft.reopenFromBatch({
      batchId,
      actorUserId,
      afterStamp,
      discard: false,
    });
    return failed(refusal.code);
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

/** A row's own values as the `jsonb` column will hold them. */
const jsonOf = (value: object): { readonly [key: string]: BatchJson } =>
  JSON.parse(JSON.stringify(value));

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
              before: { ...jsonOf(draftBeforeOf(each.row)), stamp: each.stamp },
            },
          ];
    }),
  );
  return eachInTurn(entries, failed, async ({ before }, subjectId) => {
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
};

export const runDraftPage: Handler["runPage"] = async (deps, run, entries) => {
  if (isConfirm(run)) {
    return eachInTurn(entries, failed, async ({ seq }, draftId) => {
      // Begun: should this die now, Stop and Undo know there may be a drink
      // to finish or take back. One at a time, so they finish no others.
      await run.saveBefore([{ seq, before: ADD_BEGUN }]);
      return confirmDraft(deps, run, draftId);
    });
  }
  if (isSet(run)) return runSet(deps, run, entries);
  return notBuilt(`runDraftPage for ${run.payload.action}`);
};

/* -------------------------------------------------------------------------- */
/* Undoing                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * D11: a draft's bottles all come out, or none do. One that is gone, or that
 * somebody has written since (which clears its `batch_id`), keeps the others.
 * When all are gone this page took them out before it died, or the person
 * did, and either way there is nothing left to keep the draft closed for.
 *
 * `null`, or why they stay.
 */
const takeOutBottles = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: BatchRun,
  { bottleIds }: StoredBatchEntry,
  draftId: string,
): Promise<BatchEntryCode | null> => {
  if (bottleIds.length === 0) return null;
  const there = await deps.db
    .select({
      cellarItemId: cellarItems.id,
      cellarId: cellarItems.cellarId,
      batchId: cellarItems.batchId,
      afterStamp: sql<string>`${cellarItems.updatedAt}::text`,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...bottleIds]));
  const [first] = there;
  if (first === undefined) return null;
  if (
    there.length !== bottleIds.length ||
    there.some((bottle) => bottle.batchId !== batchId)
  ) {
    return "CHANGED";
  }
  const results = await deps
    .actors(ctx)(CellarActorDescriptor, first.cellarId)
    .undoMany({
      batchId,
      actorUserId,
      bottles: there.map(({ cellarItemId, afterStamp }) => ({
        cellarItemId,
        afterStamp,
        restore: null,
        group: draftId,
      })),
    });
  const kept = results.find(({ status }) => status !== "UNDONE");
  return kept === undefined ? null : (kept.code ?? "CHANGED");
};

const undoConfirm = async (
  deps: BatchDeps,
  run: ConfirmRun,
  entry: StoredBatchEntry,
  draftId: string,
): Promise<Outcome> => {
  const { batchId, actorUserId } = run;
  const [draft] = await deps.db
    .select({
      status: itemOnboardings.status,
      batchId: itemOnboardings.batchId,
    })
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.id, draftId),
        eq(itemOnboardings.userId, actorUserId),
      ),
    );
  if (draft === undefined) return stayed("NOT_FOUND");
  // Asked before the bottles go: reopened already is fine, finished again by
  // hand or deleted since is the person's own last word.
  if (draft.status !== "NEEDS_DETAILS" && draft.batchId !== batchId) {
    return stayed("CHANGED");
  }
  const kept = await takeOutBottles(deps, run, entry, draftId);
  if (kept !== null) return stayed(kept);
  if (entry.created !== null) {
    // A drink somebody has used since stays in the catalog, quietly (D10).
    await deps
      .actors(run.ctx)(ItemActorDescriptor, itemActorId(entry.created))
      .takeBackCreated({ actorUserId });
  }
  return deps
    .actors(run.ctx)(ItemOnboardingActorDescriptor, draftId)
    .reopenFromBatch({
      batchId,
      actorUserId,
      afterStamp: entry.afterStamp ?? "",
      discard: false,
    });
};

export const undoDraftPage: Handler["undoPage"] = async (
  deps,
  run,
  entries,
) => {
  if (isConfirm(run)) {
    return eachInTurn(entries, stayed, (entry, draftId) =>
      undoConfirm(deps, run, entry, draftId),
    );
  }
  if (isSet(run)) {
    const { batchId, actorUserId } = run;
    return eachInTurn(entries, stayed, async (entry, draftId) =>
      deps
        .actors(run.ctx)(ItemOnboardingActorDescriptor, draftId)
        .unpatchDraft({
          batchId,
          actorUserId,
          afterStamp: entry.afterStamp ?? "",
          before: entry.before,
        }),
    );
  }
  return notBuilt(`undoDraftPage for ${run.payload.action}`);
};
