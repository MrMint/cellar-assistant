/**
 * `MapIndexActor` — the owner of the map's cluster index (mapperf P1, rulings
 * L2, L14). Singleton, key `MAP_INDEX_ACTOR_ID` ("singleton").
 *
 * It owns `map_clusters`, `map_place_leaf`, their `_next` shadows,
 * `map_index_pending` and `map_index_state`; the algorithm and every
 * statement are `../lib/map-index.ts`. Cached state lives here and is
 * invalidated by actor-addressed messages (the owner rule): no trigger, no
 * module-level memo.
 *
 * ## Three ways in
 *
 * - **`placesChanged`**, from the outbox: every `PlaceActor` write that can
 *   change the shared map enqueues it in the write's own transaction (at
 *   least once; applying it twice is harmless). A turn applies at most
 *   {@link PLACES_CHANGED_SLICE} ids and hands the rest to a follow-up
 *   delivery of its own, so an Overture page of 2,000 rows never runs into
 *   the delivery timeout.
 * - **`rebuild`**, a self-arming outbox chain, re-armed for the next night by
 *   each run and armed due-now by `MaintenanceActor`'s hourly watchdog when it
 *   is missing — which is how the first build after a deploy happens (L14).
 *   A build of prod's 7.17M places takes minutes, well past the outbox's
 *   delivery timeout, so the turn only claims the build and arms the next
 *   cycle; the build itself runs in the background on this host and swaps
 *   under `lockMapIndex`, the lock every `placesChanged` takes, so the two
 *   never interleave. Ids applied while it runs are re-applied to the shadow
 *   before the swap (`map_index_pending`).
 * - **`status`**, for an operator.
 *
 * ## Retries (F-2, FR-7)
 *
 * A failed build gives its claim back and counts the failure; the next is
 * armed with backoff ({@link retryDelayMs}), not left to the next night. A
 * claim a dead host left behind goes stale once its heartbeat stops
 * (`BUILD_STALE_MS`), and while the index is empty a rebuild that finds a
 * build running arms a check-back for the moment it would be stale. The
 * watchdog (`MaintenanceActor`, at boot and hourly) arms the same thing, so a
 * host that died mid-build has its build taken over within minutes of coming
 * back. All three ask {@link mapIndexRetryDue} when.
 */
import {
  type ActorCategory,
  type Ctx,
  MAP_INDEX_ACTOR_ID,
  MapIndexActorDescriptor,
  type MapIndexActorInterface,
  type MapIndexRebuildResult,
  type MapIndexStatus,
  type PlacesChangedInput,
  type PlacesChangedResult,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { ActorBase } from "../lib/actor-base.ts";
import type { DbOrTx } from "../lib/db.ts";
import { deliveryOf } from "../lib/delivery.ts";
import { requirePrivileged } from "../lib/guards.ts";
import {
  applyPlacesChanged,
  BUILD_STALE_MS,
  buildIsLive,
  claimMapIndexBuild,
  type MapIndexState,
  type RebuildOptions,
  type RebuildResult,
  readMapIndexState,
  rebuildMapIndex,
} from "../lib/map-index.ts";
import { enqueueOutbox, enqueueOutboxOnce } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";
import { emit } from "../lib/telemetry.ts";
import { isUuid } from "../lib/uuid.ts";

/** Ids one `placesChanged` turn applies; the rest go to a follow-up delivery. */
export const PLACES_CHANGED_SLICE = 250;

/** The nightly rebuild runs at this UTC hour (03:00 in US Central winter). */
export const MAP_INDEX_REBUILD_HOUR_UTC = 9;

/** Milliseconds from `now` to the next {@link MAP_INDEX_REBUILD_HOUR_UTC}:00 UTC. */
export const untilNextRebuild = (now: Date): number => {
  const next = new Date(now);
  next.setUTCHours(MAP_INDEX_REBUILD_HOUR_UTC, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() - now.getTime();
};

/** The first retry after a failed build waits this long; each after, twice the last. */
export const RETRY_BASE_MS = 60 * 1000;
/** No retry waits longer than this (FR-7: 15 minutes on the live path at most). */
export const RETRY_MAX_MS = 8 * 60 * 1000;

/** The wait before the retry that follows `failures` failed builds in a row. */
export const retryDelayMs = (failures: number): number =>
  Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, failures - 1));

/**
 * C2-5: fast retries for a failing rebuild while the old index is `ready` and
 * still serving (FR-7 is not at stake): at most this many in a row, then the
 * nightly chain alone tries again. An empty index keeps retrying, with backoff.
 */
export const READY_RETRY_ATTEMPTS = 4;

/** A check-back lands this long after the claim it waits on would go stale. */
const STALE_SLACK_MS = 5 * 1000;

/**
 * When the index needs a rebuild sooner than the nightly one, and how soon:
 * a build that failed (with backoff; while the old index serves, only the
 * first {@link READY_RETRY_ATTEMPTS} times), an empty index with no live build (now),
 * or an empty index whose build may yet die (when its claim would go stale).
 * Null when the nightly chain is enough.
 */
export const mapIndexRetryDelay = (
  state: MapIndexState,
  now: number,
): number | null => {
  if (buildIsLive(state, now)) {
    if (state.status === "ready") return null;
    const beat = (state.heartbeatAt ?? state.startedAt)?.getTime() ?? now;
    return Math.max(0, beat + BUILD_STALE_MS - now) + STALE_SLACK_MS;
  }
  if (state.failures > 0) {
    if (state.status === "ready" && state.failures > READY_RETRY_ATTEMPTS) {
      return null;
    }
    return retryDelayMs(state.failures);
  }
  return state.status === "empty" ? 0 : null;
};

/**
 * The delay of the rebuild {@link mapIndexRetryDelay} asks for, or null when
 * none is needed or one is already due by then (the nightly row counts when
 * it is). The caller enqueues it: the actor for itself, the watchdog for the
 * singleton, each a site the outbox allow-list declares.
 */
export const mapIndexRetryDue = async (db: DbOrTx): Promise<number | null> => {
  const delay = mapIndexRetryDelay(await readMapIndexState(db), Date.now());
  if (delay === null) return null;
  const target = OUTBOX_TARGETS["MapIndexActor.rebuild"];
  const { rows } = await db.execute<{ due: boolean }>(sql`
    select exists (
      select 1 from public.outbox
      where target_actor = ${target.actorType} and method = ${target.method}
        and target_id = ${MAP_INDEX_ACTOR_ID}
        and status in ('pending', 'delivering')
        and run_after <= now() + make_interval(secs => ${(delay + STALE_SLACK_MS) / 1000})
    ) as due`);
  return rows[0]?.due === true ? null : delay;
};

const privilegedOnly = (method: string) =>
  `MapIndexActor.${method} is system/admin only`;

/** How a background build is run; tests replace it to await the build. */
export type BuildRunner = (build: () => Promise<RebuildResult>) => void;

const backgroundRunner: BuildRunner = (build) => {
  void build().catch(() => undefined);
};

export class MapIndexActor extends ActorBase implements MapIndexActorInterface {
  /** It owns its tables, so `entity`, as its descriptor says. */
  static readonly category: ActorCategory = MapIndexActorDescriptor.category;

  /** Replaced by tests; production runs the build without holding the turn. */
  static runBuild: BuildRunner = backgroundRunner;

  /** Extra build options; tests use it to make a build fail. */
  static buildOptions: Omit<RebuildOptions, "buildId"> = {};

  async placesChanged(
    ctx: Ctx,
    input: PlacesChangedInput,
  ): Promise<PlacesChangedResult> {
    requirePrivileged(ctx, privilegedOnly("placesChanged"));
    const raw = Array.isArray(input?.ids) ? input.ids : null;
    if (raw === null || !raw.every(isUuid)) {
      throw new ValidationError("placesChanged takes { ids: uuid[] }");
    }
    const ids = [...new Set(raw)].sort();
    const slice = ids.slice(0, PLACES_CHANGED_SLICE);
    const rest = ids.slice(PLACES_CHANGED_SLICE);
    await this.tx(async (tx) => {
      await applyPlacesChanged(tx, slice);
      if (rest.length > 0) {
        await enqueueOutbox(tx, OUTBOX_TARGETS["MapIndexActor.placesChanged"], {
          targetId: this.key,
          payload: { ids: rest },
        });
      }
    });
    return { applied: slice.length, deferred: rest.length };
  }

  async rebuild(
    ctx: Ctx,
    _payload: Record<string, unknown> = {},
  ): Promise<MapIndexRebuildResult> {
    requirePrivileged(ctx, privilegedOnly("rebuild"));
    const self = deliveryOf(ctx)?.outboxId ?? null;
    const claimed = await this.tx(async (tx) => {
      // The next night's run, armed whether or not this one starts a build:
      // `includeDelivering` with this delivery excluded, as MaintenanceActor's
      // chains do, so a forced run does not fork the chain.
      await enqueueOutboxOnce(
        tx,
        OUTBOX_TARGETS["MapIndexActor.rebuild"],
        { targetId: this.key, delayMs: untilNextRebuild(new Date()) },
        { excludeRowId: self, includeDelivering: true },
      );
      return claimMapIndexBuild(tx);
    });
    if (claimed === null) {
      // A first build that may die: check back when its claim would be stale.
      await this.armRetry(this.db);
      const state = await readMapIndexState(this.db);
      return { status: "running", buildId: state.buildId ?? "" };
    }
    const db = this.db;
    MapIndexActor.runBuild(async () => {
      emit({
        name: "job.started",
        severity: "INFO",
        message: `MapIndexActor build ${claimed} started`,
        attributes: { "job.id": claimed, "job.kind": "map_index_rebuild" },
      });
      try {
        const result = await rebuildMapIndex(db, {
          ...MapIndexActor.buildOptions,
          buildId: claimed,
        });
        emit({
          name: "job.completed",
          severity: "INFO",
          message:
            `MapIndexActor build ${claimed}: ${result.places} places, ` +
            `${result.marks} marks, ${result.ms} ms, ${result.clamped} clamped`,
          attributes: {
            "job.id": claimed,
            "job.kind": "map_index_rebuild",
            "job.batches": result.marks,
          },
        });
        return result;
      } catch (error) {
        emit({
          name: "job.failed",
          severity: "ERROR",
          message: `MapIndexActor build ${claimed} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
          attributes: { "job.id": claimed, "job.kind": "map_index_rebuild" },
        });
        // The failure is counted (rebuildMapIndex); retry with backoff.
        await this.armRetry(db).catch(() => null);
        throw error;
      }
    });
    return { status: "started", buildId: claimed };
  }

  /** Enqueues the retry {@link mapIndexRetryDue} asks for, if any (F-2). */
  private async armRetry(db: DbOrTx): Promise<void> {
    const delayMs = await mapIndexRetryDue(db);
    if (delayMs === null) return;
    await enqueueOutbox(db, OUTBOX_TARGETS["MapIndexActor.rebuild"], {
      targetId: this.key,
      delayMs,
    });
  }

  async status(ctx: Ctx): Promise<MapIndexStatus> {
    requirePrivileged(ctx, privilegedOnly("status"));
    const state = await readMapIndexState(this.db);
    return {
      status: state.status,
      building: state.buildId !== null,
      builtAt: state.builtAt?.toISOString() ?? null,
      marks: state.marks,
      ms: state.ms,
      clamped: state.clamped,
    };
  }
}
