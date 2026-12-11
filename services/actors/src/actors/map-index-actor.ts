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
 */
import {
  type ActorCategory,
  type Ctx,
  MapIndexActorDescriptor,
  type MapIndexActorInterface,
  type MapIndexRebuildResult,
  type MapIndexStatus,
  type PlacesChangedInput,
  type PlacesChangedResult,
  ValidationError,
} from "@cellar-assistant/contracts";
import { ActorBase } from "../lib/actor-base.ts";
import { deliveryOf } from "../lib/delivery.ts";
import { requirePrivileged } from "../lib/guards.ts";
import {
  applyPlacesChanged,
  claimMapIndexBuild,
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
        const result = await rebuildMapIndex(db, { buildId: claimed });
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
        throw error;
      }
    });
    return { status: "started", buildId: claimed };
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
