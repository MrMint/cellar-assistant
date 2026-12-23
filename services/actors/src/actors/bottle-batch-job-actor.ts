/**
 * `BottleBatchJobActor(batchId)` — one act over many bottles, drafts or rows
 * (qa2 PR 2). `contracts/batches.ts` says what a batch is and what each method
 * answers; this class owns `batch_entries` and, through `JobActor`, the
 * batch's `jobs` row.
 *
 * It calls `CellarActor`, `ItemOnboardingActor`, `ItemActor` and
 * `CheckInActor`, and none of them calls it back, so no turn waits on itself.
 *
 * ## Pages
 *
 * Which entries are next is their status, not a cursor: a page takes the first
 * `PENDING` ones, an undo the last `DONE` ones. Every page has an outbox row
 * committed before it. The first page of a start, a resume or an undo then
 * runs in that same turn, as the runner (B6, LB19), and the row finds it done;
 * if it throws, the row does it.
 *
 * ## A half-saved page
 *
 * A page can write its bottles and die before this actor stores what became of
 * them. Its entries are then `PENDING` with a `before`, which nothing else is.
 * Run again they answer as they did (B4), so Undo and Stop settle them first:
 * else bottles that went in would be left out of the counts, and of Undo.
 *
 * ## The day for Undo
 *
 * It counts from when the run ended, which an undo keeps as `ranAt`: its own
 * end is the `jobs` row's `finished_at` by then.
 */
import { isDeepStrictEqual } from "node:util";
import {
  type ActorCategory,
  BATCH_BOTTLES_MAX,
  BATCH_ENTRIES_MAX,
  BATCH_KEEP_DAYS,
  BATCH_PAGE_BOTTLES,
  BATCH_UNDO_HOURS,
  type BatchAction,
  type BatchCellarDto,
  type BatchEntriesArgs,
  type BatchEntryCode,
  type BatchEntryDto,
  type BatchEntryKind,
  type BatchEntryResult,
  type BatchEntryStatus,
  type BatchJson,
  type BatchPhase,
  type BatchRun,
  BOTTLE_BATCH_JOB_KIND,
  type BottleBatchActorInterface,
  type BottleBatchDto,
  type BottleBatchInput,
  BottleBatchJobActorDescriptor,
  type BottleBatchPayload,
  batchStatusOf,
  ConflictError,
  type Ctx,
  type InternalJobActorInterface,
  ItemOnboardingActorDescriptor,
  type ItemRef,
  isBatchAction,
  keysetPage,
  type NewBatchEntry,
  NotFoundError,
  type Page,
  refuseOffset,
  type StoredBatchEntry,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { batchEntries, itemOnboardings, jobs } from "@cellar-assistant/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  type SQL,
  sql,
} from "@cellar-assistant/db/orm";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { mayGoBackNow } from "../lib/batch/again.ts";
import {
  ADD_BEGUN,
  addBottles,
  type BatchDeps,
  bottlesNow,
  newBottleEntries,
  openCall,
  pageSize,
  removeBottles,
  requireBottleCount,
  runPage,
  undoPage,
  withLabel,
} from "../lib/batch/index.ts";
import { actorDb, type DbOrTx } from "../lib/db.ts";
import { requireSignedIn, requireViewer } from "../lib/guards.ts";
import { internal } from "../lib/internal-client.ts";
import { correlationId, emit } from "../lib/telemetry.ts";
import { drinkOfDraft } from "./item-onboarding-actor.ts";
import {
  type BatchInput,
  type BatchOutcome,
  JobActor,
  type JobRow,
  jobRowToDto,
} from "./job-actor/index.ts";

/** `jobs.cursor.value`. Which entries are next is their status. */
export type BottleBatchCursor = {
  readonly phase: BatchPhase;
  /** While collecting: the calls stored, so one sent again stores nothing. */
  readonly pages?: readonly number[];
  /** While undoing: when the run ended (ISO-8601). */
  readonly ranAt?: string | null;
};

const RUN: BottleBatchCursor = { phase: "RUN" };

const HOUR_MS = 3_600_000;

/** Two of these at once for one person would race for the same drafts (B18). */
const ONE_AT_A_TIME: readonly BatchAction[] = ["CONFIRM_DRAFTS", "IMPORT"];

/**
 * One draft, named (R-402): it neither waits for those nor holds them up. The
 * draft's own actor gives it to whichever comes first, and the other leaves it
 * be (R-404).
 */
const isOneDraft = (payload: BottleBatchPayload): boolean =>
  payload.action === "CONFIRM_DRAFTS" && payload.only?.length === 1;

/** `PENDING` with a `before`: a page that may have written and not been stored. */
const HALF_SAVED = and(
  eq(batchEntries.status, "PENDING"),
  isNotNull(batchEntries.before),
);

/** What an undo has to do. */
const TO_UNDO = eq(batchEntries.status, "DONE");

/** What stayed at an undo, and another one may take back. */
const AGAIN = mayGoBackNow("batch_entries");

type EntryRow = typeof batchEntries.$inferSelect;

/** The columns are `text` with a check constraint each, held to the contract's lists by a test. */
const toStored = (row: EntryRow): StoredBatchEntry => ({
  seq: row.seq,
  kind: row.kind as BatchEntryKind,
  subjectId: row.subjectId,
  status: row.status as BatchEntryStatus,
  code: row.code as BatchEntryCode | null,
  fromCellarId: row.fromCellarId,
  toCellarId: row.toCellarId,
  bottles: row.bottles,
  bottleIds: row.bottleIds,
  input: row.input as BatchJson,
  before: row.before as BatchJson,
  afterStamp: row.afterStamp,
  created:
    row.createdItemType === null || row.createdItemId === null
      ? null
      : { type: row.createdItemType, id: row.createdItemId },
});

const rowIndexOf = (entry: StoredBatchEntry): number | null => {
  const { input } = entry;
  if (entry.kind !== "ROW" || typeof input !== "object" || input === null) {
    return null;
  }
  const rowIndex = "rowIndex" in input ? input.rowIndex : null;
  return typeof rowIndex === "number" ? rowIndex : null;
};

const toEntryDto = (entry: StoredBatchEntry): BatchEntryDto => ({
  seq: entry.seq,
  status: entry.status,
  code: entry.code,
  cellarItemId: entry.kind === "BOTTLE" ? entry.subjectId : null,
  draftId: entry.kind === "BOTTLE" ? null : entry.subjectId,
  rowIndex: rowIndexOf(entry),
  bottles: entry.bottles,
});

/** As `jobs.payload` keeps it: keys left undefined are gone. */
const asJson = (payload: BottleBatchPayload): unknown =>
  JSON.parse(JSON.stringify(payload));

const requirePageNumber = (page: number): number => {
  if (!Number.isInteger(page) || page < 0 || page >= BATCH_ENTRIES_MAX) {
    throw new ValidationError("page must be a whole number from 0");
  }
  return page;
};

const parseSeqCursor = (after: string): number => {
  if (!/^\d{1,9}$/.test(after)) {
    throw new ValidationError("not a cursor of this list");
  }
  return Number(after);
};

const stillRunning = () =>
  new ConflictError("this batch is still running", "BATCH_RUNNING");
const dayIsOver = () =>
  new ConflictError(
    `a batch can be undone for ${BATCH_UNDO_HOURS} hours`,
    "BATCH_EXPIRED",
  );
const touched = () =>
  new ConflictError(
    "too few of these bottles are as they were put in",
    "BATCH_TOUCHED",
  );

export class BottleBatchJobActor
  extends JobActor<BottleBatchCursor, BottleBatchPayload, BottleBatchInput>
  implements BottleBatchActorInterface, InternalJobActorInterface
{
  static override readonly category: ActorCategory =
    BottleBatchJobActorDescriptor.category;

  protected readonly kind = BOTTLE_BATCH_JOB_KIND;

  /** What `lib/batch` runs a page with. */
  protected readonly deps: BatchDeps;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    actors: typeof internal = internal,
  ) {
    super(daprClient, id, db);
    this.deps = { db, actors };
  }

  protected authorizeStart(ctx: Ctx): void {
    requireSignedIn(ctx, "start a batch");
  }

  /** The runner and nobody else, an administrator included (LB9, LB16). */
  protected override canSee(ctx: Ctx, job: JobRow): boolean {
    return ctx.viewerId !== null && ctx.viewerId === job.createdBy;
  }

  /* ---------------------------------------------------------------------- */
  /* Collecting and starting                                                 */
  /* ---------------------------------------------------------------------- */

  async collect(ctx: Ctx, input: BottleBatchInput): Promise<BottleBatchDto> {
    await this.#take(ctx, input, false);
    return this.#dto(this.requireJob());
  }

  override async start(
    ctx: Ctx,
    input: BottleBatchInput,
  ): Promise<BottleBatchDto> {
    if (await this.#take(ctx, input, true)) {
      emit({
        name: "job.started",
        severity: "INFO",
        message: `${this.kind} job ${this.key} started`,
        attributes: { "job.id": this.key, "job.kind": this.kind },
      });
      await this.#runFirstPage(ctx);
    }
    return this.#dto(this.requireJob());
  }

  /** Stores one call. False: this batch had started, and nothing was written. */
  async #take(
    ctx: Ctx,
    { payload, call }: BottleBatchInput,
    last: boolean,
  ): Promise<boolean> {
    this.authorizeStart(ctx);
    const viewerId = requireViewer(ctx, "a batch");
    if (!isBatchAction(payload.action)) {
      throw new ValidationError("a batch needs an action");
    }
    const held = this.aggregate === null ? null : this.requireReadableJob(ctx);
    if (held !== null) {
      if (this.payloadOf(held).action !== payload.action) {
        throw new ConflictError(`batch ${this.key} is another act`);
      }
      if (held.status !== "pending") return false;
      if (!isDeepStrictEqual(asJson(payload), held.payload)) {
        throw new ConflictError(`batch ${this.key} was begun differently`);
      }
    }

    const page = requirePageNumber(call.page);
    const pages = held === null ? [] : (this.cursorOf(held).value?.pages ?? []);
    if (last) {
      const missing = Array.from({ length: page }, (_, n) => n).find(
        (n) => !pages.includes(n),
      );
      if (missing !== undefined) {
        throw new ValidationError(
          `page ${missing} of this batch never came; send it before the last`,
        );
      }
      await this.#requireTurn(viewerId, payload);
    }

    const stored = await this.#totals();
    let fresh: NewBatchEntry[] = [];
    if (!pages.includes(page)) {
      const opened = await openCall(
        this.deps,
        this.#run(ctx, viewerId, payload),
        call,
      );
      fresh = await this.#notYetIn(opened);
    }
    const entries = stored.entries + fresh.length;
    const bottles =
      stored.bottles + fresh.reduce((sum, entry) => sum + entry.bottles, 0);
    if (entries > BATCH_ENTRIES_MAX || bottles > BATCH_BOTTLES_MAX) {
      throw new ValidationError(
        `a batch holds at most ${BATCH_BOTTLES_MAX} bottles`,
      );
    }
    if (last && entries === 0) {
      throw new ValidationError("a batch needs at least one bottle or drink");
    }

    const cursor = {
      batch: 0,
      value: last ? RUN : { ...RUN, pages: [...new Set([...pages, page])] },
    };
    const progress = {
      cursor,
      total: entries,
      ...(last ? { status: "running", startedAt: new Date() } : {}),
    } satisfies Partial<JobRow>;
    await this.tx(async (tx) => {
      if (held === null) {
        await this.purgeJobs(
          tx,
          viewerId,
          new Date(Date.now() - BATCH_KEEP_DAYS * 24 * HOUR_MS),
        );
        await this.insertJob(tx, {
          status: "pending",
          payload,
          createdBy: viewerId,
          ...progress,
        });
      } else {
        await this.writeJobIn(tx, progress);
      }
      await this.#insertEntries(tx, stored.nextSeq, fresh);
      if (last) await this.scheduleBatch(tx, 0, ctx);
    });
    await this.reload();
    return last;
  }

  /** Each bottle or draft once, however many calls name it. */
  async #notYetIn(opened: readonly NewBatchEntry[]): Promise<NewBatchEntry[]> {
    const ids = opened.flatMap(({ subjectId }) => subjectId ?? []);
    const seen = new Set(
      ids.length === 0
        ? []
        : (
            await this.db
              .select({ id: batchEntries.subjectId })
              .from(batchEntries)
              .where(this.#mine(inArray(batchEntries.subjectId, ids)))
          ).map(({ id }) => id),
    );
    return opened.filter(({ subjectId }) => {
      if (subjectId === null) return true;
      if (seen.has(subjectId)) return false;
      seen.add(subjectId);
      return true;
    });
  }

  /** B18. */
  async #requireTurn(
    viewerId: string,
    payload: BottleBatchPayload,
  ): Promise<void> {
    if (!ONE_AT_A_TIME.includes(payload.action) || isOneDraft(payload)) return;
    const only = sql`${jobs.payload} -> 'only'`;
    const [other] = await this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          eq(jobs.kind, this.kind),
          eq(jobs.createdBy, viewerId),
          eq(jobs.status, "running"),
          ne(jobs.id, this.key),
          inArray(sql`${jobs.payload} ->> 'action'`, [...ONE_AT_A_TIME]),
          // Not {@link isOneDraft}.
          sql`(case jsonb_typeof(${only}) when 'array' then jsonb_array_length(${only}) else 0 end) <> 1`,
        ),
      )
      .limit(1);
    if (other !== undefined) {
      throw new ConflictError(
        "another of your batches is still adding drinks",
        "BATCH_RUNNING",
      );
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Stop, go on, undo                                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * Turns do not overlap, so by now the page being written is written, and the
   * batch stops here rather than when the outbox comes to the next one.
   * Undoing does not stop: half an undo is no state a board has.
   */
  override async cancel(ctx: Ctx): Promise<BottleBatchDto> {
    const job = this.requireReadableJob(ctx);
    const collecting = job.status === "pending";
    if (
      !collecting &&
      (job.status !== "running" || this.#phaseOf(job) === "UNDO")
    ) {
      return this.#dto(job);
    }
    if (!collecting) {
      try {
        await this.#settleHalfSaved(this.#runOf(ctx, job));
      } catch (error) {
        // Left as it is: going on or Undo settles it. Stop must not wait.
        this.#pageFailed(job, error);
      }
    }
    const left = await this.#some(eq(batchEntries.status, "PENDING"));
    await this.writeJob({
      cancelRequested: true,
      status: left || collecting ? "cancelled" : "completed",
      finishedAt: new Date(),
    });
    await this.reload();
    return this.#dto(this.requireJob());
  }

  async resume(
    ctx: Ctx,
    { retryFailed }: { readonly retryFailed: boolean },
  ): Promise<BottleBatchDto> {
    const job = this.requireReadableJob(ctx);
    if (job.status === "pending" || job.status === "running") {
      return this.#dto(job);
    }
    if (this.#phaseOf(job) === "UNDO") {
      // An undo that gave up goes on; one that ended is over.
      if (job.status === "failed") await this.#go(ctx, job, "UNDO");
      return this.#dto(this.requireJob());
    }
    const again = and(
      eq(batchEntries.status, "FAILED"),
      ne(batchEntries.code, "NOT_FOUND"),
    );
    if (
      !(await this.#some(eq(batchEntries.status, "PENDING"))) &&
      !(retryFailed && (await this.#some(again)))
    ) {
      return this.#dto(job);
    }
    await this.#requireTurn(requireViewer(ctx, "a batch"), this.payloadOf(job));
    await this.#go(ctx, job, "RUN", async (tx) => {
      if (!retryFailed) return;
      // Looked at anew: what refused it was how it stood then.
      await tx
        .update(batchEntries)
        .set({ status: "PENDING", code: null, before: null })
        .where(this.#mine(again));
    });
    return this.#dto(this.requireJob());
  }

  async undo(ctx: Ctx): Promise<BottleBatchDto> {
    const job = this.requireReadableJob(ctx);
    const phase = this.#phaseOf(job);
    if (job.status === "pending") throw stillRunning();
    if (job.status === "running") {
      if (phase === "RUN") throw stillRunning();
      return this.#dto(job);
    }
    if (!(await this.#undoable())) return this.#dto(job);
    if (Date.now() >= this.#undoEnds(job)) throw dayIsOver();
    await this.#go(ctx, job, "UNDO", async (tx) => {
      await tx
        .update(batchEntries)
        .set({ status: "DONE", code: null })
        .where(this.#mine(AGAIN));
    });
    return this.#dto(this.requireJob());
  }

  /**
   * From an ended job, which the base class never leaves (B2). The next batch
   * number, so that a row of the last run that is still about is a duplicate.
   */
  async #go(
    ctx: Ctx,
    job: JobRow,
    phase: BatchPhase,
    prepare: (tx: DbOrTx) => Promise<void> = async () => {},
  ): Promise<void> {
    const batch = this.cursorOf(job).batch + 1;
    const value: BottleBatchCursor =
      phase === "RUN" ? RUN : { phase, ranAt: this.#ranAt(job) };
    await this.tx(async (tx) => {
      await prepare(tx);
      await this.writeJobIn(tx, {
        status: "running",
        cancelRequested: false,
        finishedAt: null,
        attempts: 0,
        lastError: null,
        cursor: { batch, value },
      });
      await this.scheduleBatch(tx, batch, ctx);
    });
    await this.reload();
    await this.#runFirstPage(ctx);
  }

  /* ---------------------------------------------------------------------- */
  /* Pages                                                                   */
  /* ---------------------------------------------------------------------- */

  /**
   * The page the caller waits for (B6), as the runner. Its outbox row is
   * committed, so whatever goes wrong here, the row does it again.
   */
  async #runFirstPage(ctx: Ctx): Promise<void> {
    const job = this.requireJob();
    const { batch, value } = this.cursorOf(job);
    try {
      const outcome = await this.#page(this.#runOf(ctx, job), value ?? RUN);
      await this.settleBatch(ctx, job, batch, outcome);
    } catch (error) {
      this.#pageFailed(job, error);
      await this.reload();
    }
  }

  protected override scheduleBatch(
    tx: DbOrTx,
    batch: number,
    ctx: Ctx,
  ): Promise<string> {
    return this.scheduleBottleBatch(tx, batch, ctx);
  }

  protected override async processBatch(
    ctx: Ctx,
    { cursor, payload }: BatchInput<BottleBatchCursor, BottleBatchPayload>,
  ): Promise<BatchOutcome<BottleBatchCursor>> {
    const { createdBy } = this.requireJob();
    if (createdBy === null) {
      throw new ValidationError(`batch ${this.key} is nobody's`);
    }
    return this.#page(this.#run(ctx, createdBy, payload), cursor ?? RUN);
  }

  async #page(
    run: BatchRun,
    cursor: BottleBatchCursor,
  ): Promise<BatchOutcome<BottleBatchCursor>> {
    const undoing = cursor.phase === "UNDO";
    if (undoing && (await this.#settleHalfSaved(run))) {
      return { cursor, processed: 0, done: false };
    }
    const next = undoing ? TO_UNDO : eq(batchEntries.status, "PENDING");
    const offered = await this.#entries(next, {
      newestFirst: undoing,
      limit: BATCH_PAGE_BOTTLES,
    });
    if (offered.length === 0) return { cursor, processed: 0, done: true };
    const entries = offered.slice(0, Math.max(1, pageSize(run, offered)));
    const results = await (undoing ? undoPage : runPage)(
      this.deps,
      run,
      entries,
    );
    await this.#store(entries, results);
    return {
      cursor,
      // `jobs.processed` counts the run; an undo is not more of it.
      processed: undoing ? 0 : results.length,
      done: !(await this.#some(next)),
    };
  }

  /** False: there was no half-saved page. */
  async #settleHalfSaved(run: BatchRun): Promise<boolean> {
    const entries = await this.#entries(HALF_SAVED, {
      limit: BATCH_PAGE_BOTTLES,
    });
    if (entries.length === 0) return false;
    const page = entries.slice(0, Math.max(1, pageSize(run, entries)));
    await this.#store(page, await runPage(this.deps, run, page));
    return true;
  }

  #pageFailed(job: JobRow, error: unknown): void {
    emit({
      name: "job.batch_failed",
      severity: "WARN",
      message:
        `${this.kind} job ${this.key} left a page to the outbox: ` +
        (error instanceof Error ? error.message : String(error)),
      attributes: {
        "job.id": this.key,
        "job.kind": this.kind,
        "job.batch": this.cursorOf(job).batch,
      },
    });
  }

  /** A batch acts as its runner: in their turn as them, else as `system`. */
  #runOf(ctx: Ctx, job: JobRow): BatchRun {
    return this.#run(ctx, requireViewer(ctx, "a batch"), this.payloadOf(job));
  }

  #run(ctx: Ctx, actorUserId: string, payload: BottleBatchPayload): BatchRun {
    return {
      // An administrator's own batch runs as the user they are.
      ctx:
        ctx.viewerId === null ? ctx : userCtx(actorUserId, correlationId(ctx)),
      batchId: this.key,
      actorUserId,
      payload,
      saveBefore: (entries) => this.#saveBefore(entries),
    };
  }

  /* ---------------------------------------------------------------------- */
  /* "Make it 6" (B16)                                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * Bottles that have gone since do not count: "make it 6" is how many there
   * are to be. All or none, and the newest go first, so an add's open one,
   * its first, goes last (LB21).
   */
  async setBottleCount(
    ctx: Ctx,
    input: { readonly quantity: number },
  ): Promise<BottleBatchDto> {
    const job = this.requireReadableJob(ctx);
    const quantity = requireBottleCount(input.quantity);
    if (job.status === "pending" || job.status === "running") {
      throw stillRunning();
    }
    const run = this.#runOf(ctx, job);
    const { payload } = run;
    const drafts = await this.#entries(eq(batchEntries.kind, "DRAFT"), {
      limit: 2,
    });
    const [draft] = drafts;
    const oneDraft =
      payload.action === "CONFIRM_DRAFTS" &&
      drafts.length === 1 &&
      draft?.status === "DONE"
        ? draft
        : null;
    if (
      job.status !== "completed" ||
      this.#phaseOf(job) !== "RUN" ||
      (payload.action !== "ADD" && oneDraft === null)
    ) {
      throw new ConflictError("only a finished add can change its number");
    }
    if (Date.now() >= this.#undoEnds(job)) throw dayIsOver();

    // An earlier "make it" may have died between the bottles and their entries.
    await this.#settleHalfSaved(run);
    const entries = await this.#entries(TO_UNDO, { limit: null });
    const ids = entries.flatMap((entry) => entry.bottleIds);
    const now = await bottlesNow(this.db, this.key, ids);
    const here = ids.flatMap((id) => now.get(id) ?? []);

    let kept = here.map(({ id }) => id);
    if (here.length > quantity) {
      const going = here
        .flatMap(({ untouched, ...bottle }) =>
          untouched === null ? [] : [{ ...bottle, untouched }],
        )
        .slice(quantity - here.length);
      if (
        going.length < here.length - quantity ||
        !(await removeBottles(this.deps, run, going))
      ) {
        throw touched();
      }
      const gone = new Set(going.map(({ id }) => id));
      kept = kept.filter((id) => !gone.has(id));
    }
    const missing = quantity - kept.length;
    if (oneDraft !== null) {
      await this.#setDraftCount(run, oneDraft, kept, missing);
    } else if (payload.action === "ADD") {
      await this.#setAddCount(run, payload, kept, missing);
    }
    await this.reload();
    return this.#dto(this.requireJob());
  }

  async #setAddCount(
    run: BatchRun,
    payload: Extract<BottleBatchPayload, { action: "ADD" }>,
    kept: readonly string[],
    missing: number,
  ): Promise<void> {
    const { nextSeq } = await this.#totals();
    await this.tx(async (tx) => {
      const gone = and(
        TO_UNDO,
        kept.length === 0
          ? undefined
          : sql`${batchEntries.subjectId} <> all(${sql.param([...kept])}::uuid[])`,
      );
      await tx.delete(batchEntries).where(this.#mine(gone));
      // The number is the last word: a retry adds none on top of it (H-183).
      await tx
        .delete(batchEntries)
        .where(this.#mine(eq(batchEntries.status, "FAILED")));
      await this.#insertEntries(
        tx,
        nextSeq,
        newBottleEntries(payload.targetCellarId, missing),
        ADD_BEGUN,
      );
    });
    if (missing > 0) {
      await this.#settleHalfSaved(run);
      const refused = and(
        gt(batchEntries.seq, nextSeq - 1),
        eq(batchEntries.status, "FAILED"),
      );
      if (await this.#some(refused)) {
        await this.tx((tx) =>
          tx.delete(batchEntries).where(this.#mine(refused)),
        );
        throw new NotFoundError(`cellar ${payload.targetCellarId} not found`);
      }
    }
    await this.writeJob({
      total: kept.length + missing,
      payload: { ...payload, quantity: kept.length + missing },
    });
  }

  async #setDraftCount(
    run: BatchRun,
    draft: StoredBatchEntry,
    kept: readonly string[],
    missing: number,
  ): Promise<void> {
    const store = (bottleIds: readonly string[]) =>
      this.tx((tx) =>
        tx
          .update(batchEntries)
          .set({ bottleIds: [...bottleIds], bottles: bottleIds.length })
          .where(this.#mine(eq(batchEntries.seq, draft.seq))),
      );
    if (missing === 0) {
      await store(kept);
      return;
    }
    const { batchId, actorUserId } = run;
    const { claimed } = await this.deps
      .actors(run.ctx)(ItemOnboardingActorDescriptor, draft.subjectId ?? "")
      .claimForBatch({ batchId, actorUserId });
    if (claimed === null || claimed.cellarId === null) throw touched();
    const added = newBottleEntries(claimed.cellarId, missing).flatMap(
      (entry) => entry.bottleIds,
    );
    // Before the bottles, so that none is there without its entry knowing.
    await store([...kept, ...added]);
    const { bottle } = await withLabel(this.deps, run, claimed);
    const answers = await addBottles(this.deps, run, claimed.cellarId, {
      item: claimed.item,
      bottle,
      ids: added,
      openId: null,
    });
    if (answers.some(({ status }) => status !== "DONE")) {
      await store(kept);
      throw new NotFoundError(`cellar ${claimed.cellarId} not found`);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Reading                                                                 */
  /* ---------------------------------------------------------------------- */

  override async get(ctx: Ctx): Promise<BottleBatchDto> {
    return this.#dto(this.requireReadableJob(ctx));
  }

  async entries(
    ctx: Ctx,
    { page, status }: BatchEntriesArgs,
  ): Promise<Page<BatchEntryDto>> {
    this.requireReadableJob(ctx);
    refuseOffset(page);
    const asked =
      status == null ? undefined : inArray(batchEntries.status, [...status]);
    const rows = await this.#entries(
      and(
        asked,
        page.after === null
          ? undefined
          : gt(batchEntries.seq, parseSeqCursor(page.after)),
      ),
      { limit: page.first + 1 },
    );
    const [total] = await this.db
      .select({ n: count() })
      .from(batchEntries)
      .where(this.#mine(asked));
    return keysetPage(
      rows.map(toEntryDto),
      page,
      ({ seq }) => String(seq),
      total?.n ?? 0,
    );
  }

  async bottleIds(ctx: Ctx): Promise<readonly string[]> {
    this.requireReadableJob(ctx);
    const rows = await this.db
      .select({ ids: batchEntries.bottleIds })
      .from(batchEntries)
      .where(this.#mine(inArray(batchEntries.status, ["DONE", "STAYED"])))
      .orderBy(asc(batchEntries.seq));
    return rows.flatMap(({ ids }) => ids);
  }

  async drinkOf(
    ctx: Ctx,
    { draftId }: { readonly draftId: string },
  ): Promise<ItemRef> {
    this.requireReadableJob(ctx);
    const [entry] = await this.#entries(eq(batchEntries.subjectId, draftId), {
      limit: 1,
    });
    if (entry === undefined) {
      throw new NotFoundError(`draft ${draftId} is not in batch ${this.key}`);
    }
    return entry.created ?? drinkOfDraft(this.db, draftId, entry.bottleIds);
  }

  async #dto(job: JobRow): Promise<BottleBatchDto> {
    const { bottles, bottleIds, kind, status, subjectId } = batchEntries;
    const sumOf = (which: BatchEntryStatus) =>
      sql<number>`coalesce(sum(${bottles}) filter (where ${status} = ${which}), 0)::int`;
    const isDrink = sql`${kind} <> 'BOTTLE'`;
    /** The act happened to it, undone since or not. */
    const went = sql`${status} in ('DONE', 'UNDONE', 'STAYED')`;
    const draftsOf = (which: BatchEntryStatus) =>
      sql<number>`(count(*) filter (where ${kind} = 'ROW' and ${status} = ${which} and ${subjectId} is not null and cardinality(${bottleIds}) = 0))::int`;
    const payload = this.payloadOf(job);
    // A draft skipped went another way (R-404): it is none of this one's.
    const counted =
      payload.action === "CONFIRM_DRAFTS"
        ? sql`${isDrink} and ${status} <> 'SKIPPED'`
        : isDrink;
    const [sums] = await this.db
      .select({
        bottlesTotal: sql<number>`coalesce(sum(${bottles}), 0)::int`,
        bottlesDone: sumOf("DONE"),
        bottlesFailed: sumOf("FAILED"),
        bottlesSkipped: sumOf("SKIPPED"),
        bottlesUndone: sumOf("UNDONE"),
        bottlesStayed: sumOf("STAYED"),
        drinksTotal: sql<number>`(count(*) filter (where ${counted}))::int`,
        drinksDone: sql<number>`(count(*) filter (where ${isDrink} and ${status} = 'DONE'))::int`,
        draftsMade: draftsOf("DONE"),
        draftsStayed: draftsOf("STAYED"),
        locationsCleared: sql<number>`(count(*) filter (where ${went} and ${batchEntries.before} ->> 'location' is not null))::int`,
      })
      .from(batchEntries)
      .where(this.#mine());
    const inCellar = sql<number>`sum(${bottles})::int`;
    const cellars = await this.db
      .select({
        cellarId: sql<string>`${batchEntries.toCellarId}`,
        bottles: inCellar,
      })
      .from(batchEntries)
      .where(
        this.#mine(
          and(went, isNotNull(batchEntries.toCellarId), gt(bottles, 0)),
        ),
      )
      .groupBy(batchEntries.toCellarId)
      .orderBy(desc(inCellar), asc(batchEntries.toCellarId));
    const base = jobRowToDto(job);
    const draftsStayed = sums?.draftsStayed ?? 0;
    return {
      ...base,
      ...(draftsStayed === 0
        ? { draftsToFinish: 0, stayedDraftCellars: [] }
        : await this.#stayedDrafts()),
      status: batchStatusOf(job.status, this.#phaseOf(job)),
      action: payload.action,
      undoableUntil: await this.#undoableUntil(job),
      bottlesTotal: sums?.bottlesTotal ?? 0,
      bottlesDone: sums?.bottlesDone ?? 0,
      bottlesFailed: sums?.bottlesFailed ?? 0,
      bottlesSkipped: sums?.bottlesSkipped ?? 0,
      bottlesUndone: sums?.bottlesUndone ?? 0,
      bottlesStayed: sums?.bottlesStayed ?? 0,
      drinksTotal: sums?.drinksTotal ?? 0,
      drinksDone: sums?.drinksDone ?? 0,
      draftsMade: sums?.draftsMade ?? 0,
      draftsStayed,
      locationsCleared:
        payload.action === "MOVE" && payload.location === null
          ? (sums?.locationsCleared ?? 0)
          : 0,
      cellars,
      checkInId:
        payload.action === "CHECK_IN_NEW" && (sums?.drinksDone ?? 0) > 0
          ? payload.checkInId
          : null,
    };
  }

  /**
   * R-389: where the drafts are that the undo left. A finished draft's bottles
   * have ids of the draft's own (`draftBottleId`: all but its last 32 bits),
   * and so have the batches a client adds them as (`draftBatchIds`).
   */
  async #stayedDrafts(): Promise<
    Pick<BottleBatchDto, "draftsToFinish" | "stayedDraftCellars">
  > {
    const { bottleIds, kind, status, subjectId } = batchEntries;
    const left = this.db
      .select({
        id: itemOnboardings.id,
        waiting:
          sql<boolean>`${itemOnboardings.status} not in ('CONFIRMED', 'MATCHED', 'DISCARDED')`.as(
            "waiting",
          ),
      })
      .from(batchEntries)
      .innerJoin(itemOnboardings, eq(itemOnboardings.id, subjectId))
      .where(
        this.#mine(
          and(
            eq(kind, "ROW"),
            eq(status, "STAYED"),
            sql`cardinality(${bottleIds}) = 0`,
          ),
        ),
      )
      .as("stayed");
    const [counted] = await this.db
      .select({
        waiting: sql<number>`(count(*) filter (where ${left.waiting}))::int`,
      })
      .from(left);
    const { rows } = await this.db.execute<BatchCellarDto>(sql`
      with own as (
        select (head || '00000000')::uuid as lo, (head || 'ffffffff')::uuid as hi
        from (
          select substr(id::text, 1, 14) || '8' || substr(id::text, 16, 13) as head
          from ${left} where not waiting
        ) heads
      ), ids as (
        select ci.id from own
        join public.cellar_items ci on ci.id between own.lo and own.hi
        union
        select unnest(e.bottle_ids) from own
        join public.batch_entries e on e.batch_id between own.lo and own.hi
      )
      select ci.cellar_id::text as "cellarId", count(*)::int as bottles
      from ids join public.cellar_items ci on ci.id = ids.id
      where ci.empty_at is null
      group by ci.cellar_id
      order by 2 desc, 1`);
    return {
      draftsToFinish: counted?.waiting ?? 0,
      stayedDraftCellars: rows.map(({ cellarId, bottles }) => ({
        cellarId,
        bottles,
      })),
    };
  }

  #phaseOf(job: JobRow): BatchPhase {
    return this.cursorOf(job).value?.phase ?? "RUN";
  }

  /** When the run ended, whichever phase `job` is in. */
  #ranAt(job: JobRow): string | null {
    const { value } = this.cursorOf(job);
    return value?.phase === "UNDO"
      ? (value.ranAt ?? null)
      : (job.finishedAt?.toISOString() ?? null);
  }

  /** Epoch ms. */
  #undoEnds(job: JobRow): number {
    const ranAt = this.#ranAt(job);
    return (
      (ranAt === null ? Date.now() : Date.parse(ranAt)) +
      BATCH_UNDO_HOURS * HOUR_MS
    );
  }

  /** Whether an undo would find anything to do. */
  async #undoable(): Promise<boolean> {
    return this.#some(sql`(${TO_UNDO} or ${HALF_SAVED} or ${AGAIN})`);
  }

  async #undoableUntil(job: JobRow): Promise<string | null> {
    if (job.status === "pending" || job.status === "running") return null;
    const ends = this.#undoEnds(job);
    if (Date.now() >= ends || !(await this.#undoable())) return null;
    return new Date(ends).toISOString();
  }

  /* ---------------------------------------------------------------------- */
  /* `batch_entries`                                                         */
  /* ---------------------------------------------------------------------- */

  #mine(where?: SQL): SQL | undefined {
    return and(eq(batchEntries.batchId, this.key), where);
  }

  async #some(where: SQL | undefined): Promise<boolean> {
    const rows = await this.db
      .select({ seq: batchEntries.seq })
      .from(batchEntries)
      .where(this.#mine(where))
      .limit(1);
    return rows.length > 0;
  }

  async #entries(
    where: SQL | undefined,
    {
      limit,
      newestFirst = false,
    }: { readonly limit: number | null; readonly newestFirst?: boolean },
  ): Promise<StoredBatchEntry[]> {
    const query = this.db
      .select()
      .from(batchEntries)
      .where(this.#mine(where))
      .orderBy(newestFirst ? desc(batchEntries.seq) : asc(batchEntries.seq));
    const rows = await (limit === null ? query : query.limit(limit));
    return rows.map(toStored);
  }

  async #totals(): Promise<{
    entries: number;
    bottles: number;
    nextSeq: number;
  }> {
    const [row] = await this.db
      .select({
        entries: count(),
        bottles: sql<number>`coalesce(sum(${batchEntries.bottles}), 0)::int`,
        nextSeq: sql<number>`coalesce(max(${batchEntries.seq}) + 1, 0)::int`,
      })
      .from(batchEntries)
      .where(this.#mine());
    return row ?? { entries: 0, bottles: 0, nextSeq: 0 };
  }

  async #insertEntries(
    tx: DbOrTx,
    firstSeq: number,
    entries: readonly NewBatchEntry[],
    before: BatchJson = null,
  ): Promise<void> {
    if (entries.length === 0) return;
    await tx.insert(batchEntries).values(
      entries.map((entry, index) => ({
        ...entry,
        bottleIds: [...entry.bottleIds],
        batchId: this.key,
        seq: firstSeq + index,
        ...(before === null ? {} : { before }),
      })),
    );
  }

  /** One that has a `before` keeps it (`BatchRun.saveBefore`). */
  async #saveBefore(
    entries: readonly { readonly seq: number; readonly before: BatchJson }[],
  ): Promise<void> {
    if (entries.length === 0) return;
    await this.tx((tx) =>
      tx.execute(sql`
        update public.batch_entries as e
        set before = b.before
        from jsonb_to_recordset(${JSON.stringify(entries)}::jsonb)
          as b(seq integer, before jsonb)
        where e.batch_id = ${this.key}::uuid
          and e.seq = b.seq
          and e.before is null
      `),
    );
  }

  /**
   * What became of a page. An entry with no answer stays as it was. Where an
   * Undo left some of an entry's bottles (LB34), the entry keeps those and one
   * of its own says that the others went, so every count is still by status.
   */
  async #store(
    page: readonly StoredBatchEntry[],
    results: readonly BatchEntryResult[],
  ): Promise<void> {
    const entryOf = new Map(page.map((entry) => [entry.seq, entry]));
    const went: (NewBatchEntry & { readonly status: BatchEntryStatus })[] = [];
    const rows = results.flatMap((result) => {
      const entry = entryOf.get(result.seq);
      if (entry === undefined) return [];
      if (result.status === "STAYED" && result.bottleIds !== undefined) {
        const kept = new Set(result.bottleIds);
        const gone = entry.bottleIds.filter((id) => !kept.has(id));
        if (gone.length > 0) {
          went.push({
            kind: "BOTTLE",
            subjectId: null,
            status: "UNDONE",
            fromCellarId: entry.fromCellarId,
            toCellarId: entry.toCellarId,
            bottles: gone.length,
            bottleIds: gone,
            input: null,
          });
        }
      }
      const next = { ...entry, ...definedOf(result) };
      return [
        {
          seq: next.seq,
          status: next.status,
          code: next.code,
          subject_id: next.subjectId,
          to_cellar_id: next.toCellarId,
          bottles: next.bottles,
          bottle_ids: next.bottleIds,
          after_stamp: next.afterStamp,
          created_item_type: next.created?.type ?? null,
          created_item_id: next.created?.id ?? null,
        },
      ];
    });
    // Else the chain would schedule the same page for ever.
    if (rows.length === 0) {
      throw new Error(`a page of batch ${this.key} answered for no entry`);
    }
    const nextSeq = went.length === 0 ? 0 : (await this.#totals()).nextSeq;
    await this.tx(async (tx) => {
      await this.#insertEntries(tx, nextSeq, went);
      await tx.execute(sql`
        update public.batch_entries as e
        set status = b.status,
            code = b.code,
            subject_id = b.subject_id,
            to_cellar_id = b.to_cellar_id,
            bottles = b.bottles,
            bottle_ids = array(
              select jsonb_array_elements_text(b.bottle_ids)::uuid
            ),
            after_stamp = b.after_stamp,
            created_item_type = b.created_item_type::item_type,
            created_item_id = b.created_item_id
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as b(
          seq integer, status text, code text, subject_id uuid,
          to_cellar_id uuid, bottles integer, bottle_ids jsonb,
          after_stamp timestamptz, created_item_type text, created_item_id uuid
        )
        where e.batch_id = ${this.key}::uuid and e.seq = b.seq
      `);
    });
  }
}

/** A result's keys that say something; the rest keep what is stored. */
const definedOf = (result: BatchEntryResult): Partial<StoredBatchEntry> =>
  Object.fromEntries(
    Object.entries(result).filter(([, value]) => value !== undefined),
  );
