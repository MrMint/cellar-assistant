/**
 * `BottleBatchJobActor(batchId)` — one act over many bottles, drafts or rows
 * (qa2 PR 2). `contracts/batches.ts` says what a batch is and what each method
 * answers; this class owns `batch_entries` and, through `JobActor`, the
 * batch's `jobs` row.
 *
 * It calls `CellarActor`, `ItemOnboardingActor`, `ItemActor` and
 * `CheckInActor`, and none of them calls it back, so no turn waits on itself.
 *
 * What `JobActor` has for it: `insertJob` and `scheduleBatch` (start),
 * `settleBatch` (the first page, run in `start`'s own turn: B6), `writeJobIn`
 * (resume and undo, which leave a terminal status: B2) and `purgeJobs` (B20).
 */
import {
  type ActorCategory,
  type BatchEntriesArgs,
  type BatchEntryDto,
  type BatchPhase,
  BOTTLE_BATCH_JOB_KIND,
  type BottleBatchActorInterface,
  type BottleBatchDto,
  type BottleBatchInput,
  BottleBatchJobActorDescriptor,
  type BottleBatchPayload,
  type Ctx,
  type InternalJobActorInterface,
  notBuilt,
  type Page,
} from "@cellar-assistant/contracts";
import type { ActorId, DaprClient } from "@dapr/dapr";
import type { BatchDeps } from "../lib/batch/index.ts";
import { actorDb, type DbOrTx } from "../lib/db.ts";
import { requireSignedIn } from "../lib/guards.ts";
import { internal } from "../lib/internal-client.ts";
import { type BatchOutcome, JobActor } from "./job-actor/index.ts";

/** `jobs.cursor.value`: only the phase. Which entries are next is their status. */
export type BottleBatchCursor = { readonly phase: BatchPhase };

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

  async collect(_ctx: Ctx, _input: BottleBatchInput): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.collect");
  }

  override async start(
    _ctx: Ctx,
    _input: BottleBatchInput,
  ): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.start");
  }

  override async get(_ctx: Ctx): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.get");
  }

  override async cancel(_ctx: Ctx): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.cancel");
  }

  async resume(
    _ctx: Ctx,
    _input: { readonly retryFailed: boolean },
  ): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.resume");
  }

  async undo(_ctx: Ctx): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.undo");
  }

  async setBottleCount(
    _ctx: Ctx,
    _input: { readonly quantity: number },
  ): Promise<BottleBatchDto> {
    return notBuilt("BottleBatchJobActor.setBottleCount");
  }

  async entries(
    _ctx: Ctx,
    _args: BatchEntriesArgs,
  ): Promise<Page<BatchEntryDto>> {
    return notBuilt("BottleBatchJobActor.entries");
  }

  async bottleIds(_ctx: Ctx): Promise<readonly string[]> {
    return notBuilt("BottleBatchJobActor.bottleIds");
  }

  protected override async processBatch(): Promise<
    BatchOutcome<BottleBatchCursor>
  > {
    return notBuilt("BottleBatchJobActor.runBatch");
  }
}
