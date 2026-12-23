/**
 * Batches (qa2 PR 2): one act over many bottles, drafts or spreadsheet rows,
 * run on the server so it goes on with the app closed, and undoable for a day.
 *
 * `BottleBatchJobActor(batchId)` owns a batch. Its header is a `jobs` row of
 * kind {@link BOTTLE_BATCH_JOB_KIND}; each bottle, draft or row is a
 * `batch_entries` row. The job writes no bottle and no draft: it hands a page
 * of entries to the {@link BatchHandler} for the action, which calls the
 * owning actors' batch methods, and stores what comes back.
 *
 * This file is the seam between the job (which pages, stops, resumes and
 * counts) and the two handlers (bottles; drafts and imports).
 */
import type { ActorDescriptor } from "./actors.ts";
import type { AddCellarItemInput, ImportWriteRow } from "./cellars.ts";
import type { LogDrinkInput } from "./check-ins.ts";
import type { Ctx } from "./ctx.ts";
import type { CreateItemInput, ItemRef, ItemType } from "./items.ts";
import type {
  InternalJobActorInterface,
  JobActorInterface,
  JobDto,
} from "./jobs.ts";
import {
  draftBottleId,
  type SaveDraftFields,
  type VintageAnswer,
} from "./onboarding.ts";
import type { Page, PageArgs } from "./page.ts";

export const BOTTLE_BATCH_JOB_ACTOR_TYPE = "BottleBatchJobActor";
/** `jobs.kind`. The partial index `idx_jobs_bottle_batches` names it too. */
export const BOTTLE_BATCH_JOB_KIND = "bottle-batch";

/* -------------------------------------------------------------------------- */
/* Vocabulary                                                                  */
/* -------------------------------------------------------------------------- */

export const BATCH_ACTIONS = [
  "ADD",
  "MOVE",
  "FINISH",
  "PUT_BACK",
  "CONFIRM_DRAFTS",
  "IMPORT",
  "SET_DRAFTS",
  "CHECK_IN_NEW",
] as const;
export type BatchAction = (typeof BATCH_ACTIONS)[number];
export const isBatchAction = (value: unknown): value is BatchAction =>
  (BATCH_ACTIONS as readonly unknown[]).includes(value);

export const BATCH_STATUSES = [
  "COLLECTING",
  "RUNNING",
  "STOPPED",
  "COMPLETED",
  "FAILED",
  "UNDOING",
  "UNDONE",
] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

/* -------------------------------------------------------------------------- */
/* Whether two makers are one (LB22)                                           */
/* -------------------------------------------------------------------------- */

/** Letters NFD does not take apart: SQL `fold_accents`'s list. */
const WHOLE_LETTERS: Readonly<Record<string, string>> = {
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ø: "o",
  ł: "l",
  đ: "d",
  ı: "i",
};

/**
 * Words for a producer, which say nothing of whose it is. "Wine" is not one:
 * Stag's Leap Wine Cellars and Stags' Leap Winery are two houses.
 */
const PRODUCER_WORDS: ReadonlySet<string> = new Set(
  (
    "bodega bodegas domaine domaines dom chateau chateaux ch " +
    "winery wineries vineyard vineyards cellar cellars estate estates " +
    "cave caves cantina cantine tenuta tenute weingut quinta finca " +
    "brewery breweries brewing distillery distilleries distilling " +
    "roaster roasters roastery roasting co company"
  ).split(" "),
);

/** Left alone, these tell no maker from another either. */
const JOINING_WORDS: ReadonlySet<string> = new Set(["and", "the"]);

/** Lower case without accents, as SQL's `lower(fold_accents(text))`. */
export const foldAccents = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[æœßøłđı]/g, (letter) => WHOLE_LETTERS[letter] ?? letter)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");

/**
 * What tells a maker from another, or "" when nothing does: its words without
 * case, accents, punctuation and spacing, "&" read as "and", and the words for
 * a producer left out.
 */
export const makerKey = (maker: string | null | undefined): string => {
  const words = foldAccents(maker ?? "")
    .replace(/['’‘ʼ`´′]/g, "")
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && !PRODUCER_WORDS.has(word));
  return words.every((word) => JOINING_WORDS.has(word)) ? "" : words.join("");
};

/**
 * Two makers compared (LB22), the one rule for a file's matches, for what a
 * batch files a draft onto and for the count of new drinks:
 *
 *   - `SAME`: both name one maker, or neither names any. Only this files a
 *     drink onto another that nobody picked.
 *   - `UNKNOWN`: one side names none, or only a word for a producer.
 *   - `OTHER`: two makers.
 */
export type MakerMatch = "SAME" | "UNKNOWN" | "OTHER";
export const makerMatch = (
  ours: string | null | undefined,
  theirs: string | null | undefined,
): MakerMatch => {
  const [a, b] = [makerKey(ours), makerKey(theirs)];
  if (a !== "" && b !== "") return a === b ? "SAME" : "OTHER";
  const unnamed = (maker: string | null | undefined): boolean =>
    (maker ?? "").trim() === "";
  return unnamed(ours) && unnamed(theirs) ? "SAME" : "UNKNOWN";
};

/** `batch_entries.kind`, held to its check constraint by a test. */
export const BATCH_ENTRY_KINDS = ["BOTTLE", "DRAFT", "ROW"] as const;
export type BatchEntryKind = (typeof BATCH_ENTRY_KINDS)[number];

/** `batch_entries.status`, held to its check constraint by a test. */
export const BATCH_ENTRY_STATUSES = [
  "PENDING",
  "DONE",
  "SKIPPED",
  "FAILED",
  "UNDONE",
  "STAYED",
] as const;
export type BatchEntryStatus = (typeof BATCH_ENTRY_STATUSES)[number];

/** Why an entry was skipped, failed or stayed. */
export const BATCH_ENTRY_CODES = [
  /** Not there, or not theirs to write: the same answer (B3). */
  "NOT_FOUND",
  /**
   * A move to the cellar it is in, a finish of a finished bottle, a kind for a
   * draft that has another, a draft another device put in.
   */
  "ALREADY_THERE",
  /** A draft that still needs something. */
  "NOT_READY",
  /** Written since the batch looked (run), or since it wrote (undo). */
  "CHANGED",
  /** Undo of a move whose old cellar is deleted. Restoring it helps. */
  "CELLAR_GONE",
  /** An import row whose style is not one of its kind's. */
  "UNKNOWN_STYLE",
  "FAILED",
] as const;
export type BatchEntryCode = (typeof BATCH_ENTRY_CODES)[number];

/** `jobs.cursor.value.phase`: which way the pages are going. */
export type BatchPhase = "RUN" | "UNDO";

/** A batch's status, from its `jobs.status` and phase. */
export const batchStatusOf = (
  jobStatus: string,
  phase: BatchPhase,
): BatchStatus => {
  switch (jobStatus) {
    case "pending":
      return "COLLECTING";
    case "running":
      return phase === "UNDO" ? "UNDOING" : "RUNNING";
    case "cancelled":
      return "STOPPED";
    case "completed":
      return phase === "UNDO" ? "UNDONE" : "COMPLETED";
    default:
      return "FAILED";
  }
};

/* -------------------------------------------------------------------------- */
/* Limits                                                                      */
/* -------------------------------------------------------------------------- */

/** Bottles one `ADD` makes. */
export const BATCH_ADD_MAX = 99;
/** Bottle or draft ids in one call. */
export const BATCH_IDS_PER_CALL = 1_000;
/** Import rows in one call. */
export const BATCH_ROWS_PER_CALL = 100;
export const BATCH_ENTRIES_MAX = 5_000;
export const BATCH_BOTTLES_MAX = 5_000;
/** What one page writes at most (B7): a page is one turn. */
export const BATCH_PAGE_BOTTLES = 100;
/** Drinks one page creates at most (B7). */
export const BATCH_PAGE_DRINKS = 10;
export const BATCH_UNDO_HOURS = 24;
/** A batch is deleted with its entries after this many days (B20). */
export const BATCH_KEEP_DAYS = 7;
/** What `ItemActor.create`'s follow-ups wait in a batch (B8). */
export const BATCH_FOLLOW_UP_DELAY_MS = 5 * 60_000;

/* -------------------------------------------------------------------------- */
/* One drink's own Add new                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The index of the batch one tap finishes a draft as, among its
 * `draftBottleId`s: between the bottles' and its `draftBatchIds`.
 */
export const DRAFT_FINISH_INDEX = 106;

/**
 * The batch "Add new" finishes one draft as (CONFIRM_DRAFTS): the same on a
 * retry and on another device, and the next one after an Undo. Being named so
 * is also what tells it from To finish's own Add, whose id is random:
 * `UserActor.lastBatch` passes over it (LB24).
 */
export const draftFinishBatchId = (
  onboardingId: string,
  reopenCount: number,
): string => draftBottleId(onboardingId, reopenCount, DRAFT_FINISH_INDEX);

/* -------------------------------------------------------------------------- */
/* What a batch is asked to do                                                 */
/* -------------------------------------------------------------------------- */

/**
 * What every bottle of an `ADD` is given, but `openAt` and
 * `percentageRemaining`: those are the first one's (`seq` 0), and the rest are
 * sealed, those `setBottleCount` adds included (LB21).
 */
export type BatchBottleFields = Omit<
  AddCellarItemInput,
  "item" | "cellarItemId" | "createdBy"
>;

/** The one thing `SET_DRAFTS` sets on every draft: exactly one key. */
export type DraftPick =
  | { readonly kind: { itemType: ItemType; style?: string | null } }
  | { readonly year: { vintage?: number | null; nonVintage?: boolean } }
  | { readonly cellarId: string };

/**
 * `jobs.payload`: what the batch is, the same on every call that carries its
 * id. It names no person (`ViewerlessJobPayload`): a batch acts as
 * `jobs.created_by`.
 */
export type BottleBatchPayload =
  | {
      readonly action: "ADD";
      readonly targetCellarId: string;
      readonly item: ItemRef;
      readonly quantity: number;
      readonly bottle: BatchBottleFields;
    }
  | {
      readonly action: "MOVE";
      readonly targetCellarId: string;
      /** The spot in the new cellar; `null` clears it, as a move does. */
      readonly location: string | null;
    }
  | { readonly action: "FINISH" }
  | { readonly action: "PUT_BACK" }
  | {
      readonly action: "CONFIRM_DRAFTS";
      /** These drafts, or with `null` every ready one. */
      readonly only: readonly string[] | null;
      readonly except: readonly string[] | null;
      /** What the button said; another total is `READY_CHANGED`. */
      readonly expectedDrinks: number;
      readonly expectedBottles: number;
    }
  | { readonly action: "IMPORT"; readonly targetCellarId: string }
  | { readonly action: "SET_DRAFTS"; readonly pick: DraftPick }
  | {
      readonly action: "CHECK_IN_NEW";
      readonly draftId: string;
      readonly itemType: ItemType | null;
      readonly fields: SaveDraftFields | null;
      readonly confirmedFields: readonly string[] | null;
      readonly vintageAnswer: VintageAnswer | null;
      readonly checkInId: string;
      /** Names no item, bottle or recipe: the drink is the draft's. */
      readonly log: LogDrinkInput;
    };

export type BatchPayloadOf<A extends BatchAction> = Extract<
  BottleBatchPayload,
  { readonly action: A }
>;

/** An import row as a batch takes it: a name may be missing (D13). */
export type ImportBottleRow = Omit<ImportWriteRow, "name"> & {
  readonly name: string | null;
  readonly nonVintage?: boolean;
  readonly style?: string | null;
};

/** One call's share of a batch's bottles, drafts or rows. */
export type BatchCall = {
  /** From 0. The same page again stores nothing twice. */
  readonly page: number;
  /** `MOVE`, `FINISH`, `PUT_BACK`: bottles. `SET_DRAFTS`: drafts. */
  readonly ids?: readonly string[];
  /** `IMPORT`. */
  readonly rows?: readonly ImportBottleRow[];
};

export type BottleBatchInput = {
  readonly payload: BottleBatchPayload;
  readonly call: BatchCall;
};

/* -------------------------------------------------------------------------- */
/* Entries                                                                     */
/* -------------------------------------------------------------------------- */

export type BatchJson =
  | string
  | number
  | boolean
  | null
  | readonly BatchJson[]
  | { readonly [key: string]: BatchJson | undefined };

/**
 * A `updated_at` as Postgres prints it, microseconds and all. Never through a
 * JS `Date`, which drops them, and compared only in SQL.
 */
export type WriteStamp = string;

/** An entry as `open` makes it; the job numbers and stores it `PENDING`. */
export type NewBatchEntry = {
  readonly kind: BatchEntryKind;
  /** `cellar_items.id` or `item_onboardings.id`; null until a row has one. */
  readonly subjectId: string | null;
  readonly fromCellarId: string | null;
  readonly toCellarId: string | null;
  readonly bottles: number;
  readonly bottleIds: readonly string[];
  /** What only this entry was asked: an {@link ImportBottleRow}. */
  readonly input: BatchJson;
};

export type StoredBatchEntry = NewBatchEntry & {
  readonly seq: number;
  readonly status: BatchEntryStatus;
  readonly code: BatchEntryCode | null;
  /** What `saveBefore` stored; null until a page has looked at it. */
  readonly before: BatchJson;
  readonly afterStamp: WriteStamp | null;
  /** The catalog drink this entry made. */
  readonly created: ItemRef | null;
};

/**
 * What became of an entry. Keys left out keep what is stored. A page may
 * answer for fewer entries than it was given; the rest stay as they were and
 * come again.
 */
export type BatchEntryResult = {
  readonly seq: number;
  readonly status: Exclude<BatchEntryStatus, "PENDING">;
  readonly code: BatchEntryCode | null;
  readonly subjectId?: string | null;
  readonly toCellarId?: string | null;
  readonly bottles?: number;
  readonly bottleIds?: readonly string[];
  readonly afterStamp?: WriteStamp | null;
  readonly created?: ItemRef | null;
};

/* -------------------------------------------------------------------------- */
/* The seam                                                                    */
/* -------------------------------------------------------------------------- */

/** What the job tells a handler. */
export type BatchRun<P extends BottleBatchPayload = BottleBatchPayload> = {
  /**
   * `system` for a page the outbox delivered; `actorUserId`'s own for the
   * first page, which runs in their turn (LB19). The actors' batch methods take
   * either. A method that acts as its viewer (`CheckInActor.log`) takes
   * `userCtx(actorUserId, ctx.requestId)`.
   */
  readonly ctx: Ctx;
  readonly batchId: string;
  /** `jobs.created_by`. Pass it on: `system` skips the policy (B3). */
  readonly actorUserId: string;
  readonly payload: P;
  /**
   * Commits each entry's `before`, and must resolve before the write it
   * describes is sent (B4). An entry that has a `before` keeps it: on a
   * repeat of a half-saved page the subject is already changed.
   */
  saveBefore(
    entries: readonly { readonly seq: number; readonly before: BatchJson }[],
  ): Promise<void>;
};

/**
 * One group of actions' work. The job picks pages, stores results, stops,
 * resumes and counts; a handler does one page and forgets it.
 *
 * An entry's own refusal is a result with a code, never a throw. A throw means
 * the page could not be done (a lost connection), and the outbox gives it
 * again, so both pages must be safe to repeat.
 *
 * `Deps` is the actor host's (its database and actor client): this package
 * knows neither.
 */
export type BatchHandler<P extends BottleBatchPayload, Deps> = {
  /**
   * Checks one call and lists its entries, in the order to run them. Throws
   * the caller's error (`ValidationError`, `NotFoundError`, `ConflictError`),
   * and then nothing of the call is stored.
   */
  open(
    deps: Deps,
    run: BatchRun<P>,
    call: BatchCall,
  ): Promise<readonly NewBatchEntry[]>;
  /**
   * How many of these, from the front, make one page (at least 1). The job
   * offers the next entries in order, {@link BATCH_PAGE_BOTTLES} at most.
   */
  pageSize(entries: readonly StoredBatchEntry[]): number;
  runPage(
    deps: Deps,
    run: BatchRun<P>,
    entries: readonly StoredBatchEntry[],
  ): Promise<readonly BatchEntryResult[]>;
  /** `DONE` entries, and `STAYED` ones on a second Undo, newest first. */
  undoPage(
    deps: Deps,
    run: BatchRun<P>,
    entries: readonly StoredBatchEntry[],
  ): Promise<readonly BatchEntryResult[]>;
};

/** What `lib/batch/bottles.ts` handles. */
export type BottlesPayload = BatchPayloadOf<
  "ADD" | "MOVE" | "FINISH" | "PUT_BACK"
>;
/** What `lib/batch/drafts.ts` handles. */
export type DraftsPayload = Exclude<BottleBatchPayload, BottlesPayload>;

/* -------------------------------------------------------------------------- */
/* What the owning actors take from a batch (`requireBatchRunner`)             */
/* -------------------------------------------------------------------------- */

/** On every batch call: whose rights count, and what to stamp on the row. */
export type BatchActor = {
  readonly batchId: string;
  readonly actorUserId: string;
};

/** A bottle and the `updated_at` it must still have. */
export type StampedBottle = {
  readonly cellarItemId: string;
  readonly stamp: WriteStamp;
};

export type BatchBottleResult = {
  readonly cellarItemId: string;
  readonly status: Exclude<BatchEntryStatus, "PENDING">;
  readonly code: BatchEntryCode | null;
  /** The row's `updated_at` after this write; null when nothing was written. */
  readonly afterStamp: WriteStamp | null;
};

/** One transaction, all or none. A repeat answers with what is there. */
export type AddManyInput = BatchActor & {
  readonly bottles: readonly (Omit<AddCellarItemInput, "createdBy"> & {
    readonly cellarItemId: string;
  })[];
};

export type MoveManyInput = BatchActor & {
  readonly bottles: readonly StampedBottle[];
  readonly toCellarId: string;
  readonly location: string | null;
};

export type StampedBottlesInput = BatchActor & {
  readonly bottles: readonly StampedBottle[];
};

/** What a bottle was, stored as its entry's `before`. */
export type BottleBefore = {
  readonly stamp: WriteStamp;
  /**
   * The batch whose write it still was, `cellar_items.batch_id`. Undo gives it
   * back, so that batch's own Undo can take it from there. Null where a person
   * wrote it last.
   */
  readonly batchId?: string | null;
  readonly cellarId: string;
  readonly location: string | null;
  readonly percentageRemaining: number;
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly levelBeforeEmpty: number | null;
};

/**
 * On the cellar the bottles are in now. `restore: null` deletes a bottle the
 * batch made. Bottles of one `group` go back together or all stay: only "Make
 * it n" asks for that. An add's rows go bottle by bottle (LB34).
 */
export type UndoManyInput = BatchActor & {
  readonly bottles: readonly {
    readonly cellarItemId: string;
    readonly afterStamp: WriteStamp;
    readonly restore: BottleBefore | null;
    readonly group?: string | null;
  }[];
};

/** `ItemOnboardingActor.claimForBatch`. */
export type ClaimDraftInput = BatchActor & {
  /** `CHECK_IN_NEW`: finish with these fields, and in no cellar. */
  readonly checkIn?: {
    readonly itemType: ItemType | null;
    readonly fields: SaveDraftFields | null;
    readonly confirmedFields: readonly string[] | null;
    readonly vintageAnswer: VintageAnswer | null;
  } | null;
};

/** A claimed draft: everything its drink and bottles are made from (D1). */
export type ClaimedDraft = {
  readonly item: ItemRef;
  /** The catalog had the drink by now, so nothing is made (D9). */
  readonly exists: boolean;
  readonly create: CreateItemInput;
  readonly brandId: string | null;
  readonly cellarId: string | null;
  /** The ids `confirm` would give them, one per bottle. */
  readonly bottleIds: readonly string[];
  readonly bottle: BatchBottleFields;
  /** The draft's label photo (a `files.id`), which its drink gets. */
  readonly labelFileId: string | null;
  readonly afterStamp: WriteStamp;
};

/** A repeat of a claim this batch made answers the same `claimed`. */
export type ClaimDraftResult =
  | { readonly claimed: ClaimedDraft }
  | { readonly claimed: null; readonly code: BatchEntryCode };

/**
 * `ItemOnboardingActor.openFromBatch`: an import row that is not a drink yet,
 * as a draft of `actorUserId`'s. A name and a kind may both be missing (D13).
 * The same id again answers with the draft as it stands: `DONE`, and no
 * `afterStamp` once the person has changed it, for then it is theirs.
 */
export type OpenBatchDraftInput = BatchActor & {
  readonly cellarId: string;
  readonly row: ImportBottleRow;
};

/** `ItemOnboardingActor.reopenFromBatch`: Undo, or a claim that came to nothing. */
export type ReopenDraftInput = BatchActor & {
  readonly afterStamp: WriteStamp;
  /** The batch made the draft (an import row): delete it instead. */
  readonly discard: boolean;
  /**
   * The batch made the draft, and its drink could not be made: it stays the
   * batch's, so Undo still deletes it.
   */
  readonly keep?: boolean;
};

export type PatchDraftInput = BatchActor & {
  readonly stamp: WriteStamp;
  readonly pick: DraftPick;
};

export type UnpatchDraftInput = BatchActor & {
  readonly afterStamp: WriteStamp;
  /** The entry's `before`, as the handler stored it. */
  readonly before: BatchJson;
};

export type BatchDraftResult = {
  readonly status: Exclude<BatchEntryStatus, "PENDING">;
  readonly code: BatchEntryCode | null;
  readonly afterStamp: WriteStamp | null;
};

/** `ItemActor.takeBackCreated` (D10). `kept`: something uses it. */
export type TakeBackCreatedResult = {
  readonly outcome: "removed" | "kept" | "gone";
};

/* -------------------------------------------------------------------------- */
/* What a reader gets                                                          */
/* -------------------------------------------------------------------------- */

export type BatchCellarDto = {
  readonly cellarId: string;
  readonly bottles: number;
};

/** The `jobs` row, with `status` read by {@link batchStatusOf}, and sums. */
export type BottleBatchDto = JobDto & {
  readonly status: BatchStatus;
  readonly action: BatchAction;
  /** ISO-8601; null when there is nothing to undo, or the day is over. */
  readonly undoableUntil: string | null;
  readonly bottlesTotal: number;
  /**
   * Bottles whose entry is `DONE` now, so it falls while undoing. All that an
   * undo has to do is `bottlesDone + bottlesUndone + bottlesStayed`.
   */
  readonly bottlesDone: number;
  readonly bottlesFailed: number;
  readonly bottlesSkipped: number;
  readonly bottlesUndone: number;
  readonly bottlesStayed: number;
  /** Drafts and rows; 0 for a batch of bottles. */
  readonly drinksTotal: number;
  readonly drinksDone: number;
  /** Drafts an import made. */
  readonly draftsMade: number;
  /** Drafts an import made that its undo left, changed since (R-338). */
  readonly draftsStayed: number;
  /** Of those, the ones To finish still has (R-389). */
  readonly draftsToFinish: number;
  /** Where the bottles are of those since put in a cellar, most first. */
  readonly stayedDraftCellars: readonly BatchCellarDto[];
  /** Moved bottles that had a spot and lost it (B14). */
  readonly locationsCleared: number;
  /**
   * Where the bottles went, most first; a deleted cellar included. `MOVE`: the
   * destination. `ADD`, `CONFIRM_DRAFTS`, `IMPORT`, `PUT_BACK`: the cellar they
   * are in. `FINISH`: the cellar they were in. It says what the act did, so an
   * undo changes nothing here: `UNDONE` and `STAYED` entries count as `DONE`
   * ones do.
   */
  readonly cellars: readonly BatchCellarDto[];
  readonly checkInId: string | null;
};

export type BatchEntryDto = {
  readonly seq: number;
  readonly status: BatchEntryStatus;
  readonly code: BatchEntryCode | null;
  readonly cellarItemId: string | null;
  readonly draftId: string | null;
  readonly rowIndex: number | null;
  readonly bottles: number;
};

export type BatchEntriesArgs = {
  readonly page: PageArgs;
  readonly status?: readonly BatchEntryStatus[] | null;
};

/** `UserActor.lastBatch` (B11). */
export type LastBatchArgs = {
  readonly cellarId?: string | null;
  readonly actions?: readonly BatchAction[] | null;
  /**
   * LB26: not the last one, but the newest before it that was stopped with
   * some left, or goes on with those.
   */
  readonly stopped?: boolean;
  /**
   * LB47: with `stopped`, not these, which the person put away on the device
   * that asks. {@link LAST_BATCH_EXCEPT_MAX} at most.
   */
  readonly except?: readonly string[] | null;
};
export const LAST_BATCH_EXCEPT_MAX = 100;

/**
 * Every method but the first `start` or `collect` answers only the person who
 * ran the batch; anyone else gets `NotFoundError` (LB16).
 */
export type BottleBatchActorInterface = JobActorInterface<BottleBatchInput> & {
  /** Stores one call's entries without starting (B9). */
  collect(ctx: Ctx, input: BottleBatchInput): Promise<BottleBatchDto>;
  /**
   * Stores this call's entries and starts: the first page runs in this turn
   * (B6). The same id again answers with the batch as it stands.
   */
  start(ctx: Ctx, input: BottleBatchInput): Promise<BottleBatchDto>;
  get(ctx: Ctx): Promise<BottleBatchDto>;
  /** Stop, after the page being written. */
  cancel(ctx: Ctx): Promise<BottleBatchDto>;
  /** Goes on after a stop; `retryFailed` tries the failed ones again too. */
  resume(
    ctx: Ctx,
    input: { readonly retryFailed: boolean },
  ): Promise<BottleBatchDto>;
  undo(ctx: Ctx): Promise<BottleBatchDto>;
  /** "Make it 6" on an `ADD`, or a `CONFIRM_DRAFTS` of one draft (B16). */
  setBottleCount(
    ctx: Ctx,
    input: { readonly quantity: number },
  ): Promise<BottleBatchDto>;
  entries(ctx: Ctx, args: BatchEntriesArgs): Promise<Page<BatchEntryDto>>;
  /** The bottles made or moved. Its own read, so a poll does not carry them. */
  bottleIds(ctx: Ctx): Promise<readonly string[]>;
  /** What one of its drafts is in the catalog, or will be once it lands. */
  drinkOf(ctx: Ctx, input: { readonly draftId: string }): Promise<ItemRef>;
};

export const BottleBatchJobActorDescriptor: ActorDescriptor<
  BottleBatchActorInterface,
  InternalJobActorInterface
> = {
  actorType: BOTTLE_BATCH_JOB_ACTOR_TYPE,
  category: "job",
  // `modelBacked`: a page of `CONFIRM_DRAFTS` or `IMPORT` creates drinks, each
  // with an embedding to come, and all of these run a page, queue one, or
  // finish one that died.
  methods: {
    // One call's entries; a thousand ids are looked up and stored.
    collect: { timeoutMs: 30_000, modelBacked: true },
    // The same, and the first page.
    start: { timeoutMs: 30_000, modelBacked: true },
    get: {},
    cancel: { modelBacked: true },
    resume: { modelBacked: true },
    undo: { modelBacked: true },
    setBottleCount: { timeoutMs: 30_000, modelBacked: true },
    entries: {},
    bottleIds: {},
    drinkOf: {},
  },
  internalMethods: {
    // Up to 10 drinks, each an `ItemActor.create`, a brand link and a write.
    runBatch: { timeoutMs: 120_000 },
    markFailed: {},
  },
};
