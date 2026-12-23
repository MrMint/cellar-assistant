/**
 * `MapIndexActor`'s turns (mapperf P1, L2, L14): `placesChanged` applies a
 * slice and hands the rest on; `rebuild` claims a build, arms the next night,
 * and builds off the turn; the watchdog arms the chain when it is missing.
 */
import { randomUUID } from "node:crypto";
import { systemCtx, userCtx } from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import { BUILD_STALE_MS, type RebuildResult } from "../lib/map-index.ts";
import { seedPlace } from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { MaintenanceActor } from "./maintenance-actor.ts";
import {
  MapIndexActor,
  mapIndexRetryDelay,
  PLACES_CHANGED_SLICE,
  READY_RETRY_ATTEMPTS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  retryDelayMs,
  untilNextRebuild,
} from "./map-index-actor.ts";

const { skip } = await resolveTestDatabase({ own: "map_index_actor" });

describe("C2-5: retries after failed builds while the old index serves", () => {
  const state = (status: "empty" | "ready", failures: number) => ({
    status,
    buildId: null,
    startedAt: null,
    builtAt: status === "ready" ? new Date(0) : null,
    marks: null,
    ms: null,
    places: null,
    clamped: null,
    heartbeatAt: null,
    failures,
  });
  const now = Date.now();

  it("back off, and stop after a few, leaving the nightly chain", () => {
    const ready = Array.from({ length: 12 }, (_, i) =>
      mapIndexRetryDelay(state("ready", i + 1), now),
    );
    expect(ready.slice(0, READY_RETRY_ATTEMPTS)).toEqual(
      Array.from({ length: READY_RETRY_ATTEMPTS }, (_, i) =>
        retryDelayMs(i + 1),
      ),
    );
    expect(ready.slice(READY_RETRY_ATTEMPTS)).toEqual(
      new Array(12 - READY_RETRY_ATTEMPTS).fill(null),
    );
    // A ready index with no failure needs nothing sooner than the nightly.
    expect(mapIndexRetryDelay(state("ready", 0), now)).toBeNull();
  });

  it("while an empty index keeps retrying at the capped backoff (FR-7)", () => {
    expect(mapIndexRetryDelay(state("empty", 50), now)).toBe(RETRY_MAX_MS);
    expect(mapIndexRetryDelay(state("empty", 0), now)).toBe(0);
  });
});

const daprClient = () =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });
const SYSTEM = systemCtx("outbox:test");

const mapIndexActor = (db: DbOrTx) =>
  activate(new MapIndexActor(daprClient(), new ActorId("singleton"), db));

const queued = async (db: DbOrTx, method: string) =>
  (
    await db.execute<{ payload: { ids?: string[] }; due_in: number }>(sql`
      select payload, extract(epoch from run_after - now()) * 1000 as due_in
      from public.outbox
      where target_actor = 'MapIndexActor' and method = ${method} and status = 'pending'`)
  ).rows;

/**
 * Other test files commit outbox rows of their own (an approval queues
 * `placesChanged`, a watchdog arms `rebuild`); this test's transaction starts
 * from none, and rolls the deletion back with everything else.
 */
const clearQueue = (db: DbOrTx) =>
  db.execute(
    sql`delete from public.outbox where target_actor = 'MapIndexActor'`,
  );

const marks = async (db: DbOrTx) =>
  Number(
    (
      await db.execute<{ n: string }>(
        sql`select count(*) as n from public.map_clusters`,
      )
    ).rows[0]?.n,
  );

/** Builds the actor started, held so a test runs each on its own connection's turn. */
const builds: (() => Promise<RebuildResult>)[] = [];
const runBuild = MapIndexActor.runBuild;

/** These build an index in the database; past 5 s on a loaded machine (load average 26–36). */
const DB_TEST_MS = 30_000;
describe("untilNextRebuild", () => {
  it("is the next 09:00 UTC, never now", () => {
    expect(untilNextRebuild(new Date("2026-12-10T08:00:00Z"))).toBe(
      60 * 60 * 1000,
    );
    expect(untilNextRebuild(new Date("2026-12-10T09:00:00Z"))).toBe(
      24 * 60 * 60 * 1000,
    );
    expect(untilNextRebuild(new Date("2026-12-10T10:30:00Z"))).toBe(
      22.5 * 60 * 60 * 1000,
    );
  });
});

describe.skipIf(skip)("MapIndexActor", () => {
  afterAll(closeTestDb);
  /** R-465: the next night is always this far off, also just before 09:00. */
  const NIGHT_MS = 12 * 60 * 60 * 1000;
  beforeEach(() => {
    vi.spyOn(Date.prototype, "setUTCHours").mockImplementation(function (
      this: Date,
    ) {
      return this.setTime(this.getTime() + NIGHT_MS);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    MapIndexActor.runBuild = runBuild;
    MapIndexActor.buildOptions = {};
    builds.length = 0;
  });
  const captureBuilds = () => {
    MapIndexActor.runBuild = (build) => {
      builds.push(build);
    };
  };

  it("refuses a user", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const actor = await mapIndexActor(db);
      await expect(
        actor.placesChanged(userCtx(user, "r"), { ids: [] }),
      ).rejects.toThrow(/system\/admin only/);
      await expect(actor.rebuild(userCtx(user, "r"))).rejects.toThrow(
        /system\/admin only/,
      );
      await expect(actor.status(userCtx(user, "r"))).rejects.toThrow(
        /system\/admin only/,
      );
    });
  });

  it("refuses ids that are not uuids", async () => {
    await withTestDb(async (db) => {
      const actor = await mapIndexActor(db);
      await expect(
        actor.placesChanged(SYSTEM, { ids: ["nope"] }),
      ).rejects.toThrow(/uuid/);
    });
  });

  it(
    "rebuild claims a build, arms the next night, builds, and reports ready",
    async () => {
      await withTestDb(async (db) => {
        await clearQueue(db);
        captureBuilds();
        for (let i = 0; i < 5; i += 1) {
          await seedPlace(db, { name: `Actor ${i}`, lng: 30 + i, lat: 10 });
        }
        const actor = await mapIndexActor(db);
        expect((await actor.status(SYSTEM)).status).toBe("empty");

        const started = await actor.rebuild(SYSTEM);
        expect(started.status).toBe("started");
        // A second run while the first is building does not start another.
        expect((await actor.rebuild(SYSTEM)).status).toBe("running");
        expect((await actor.status(SYSTEM)).building).toBe(true);

        // The next night, and (the index being empty) a check-back for when
        // the running build's claim would go stale, should its host die (F-2).
        const next = (await queued(db, "rebuild"))
          .map((row) => Number(row.due_in))
          .sort((a, b) => a - b);
        expect(next).toHaveLength(2);
        expect(next[0]).toBeGreaterThan(BUILD_STALE_MS - 10_000);
        expect(next[0]).toBeLessThan(BUILD_STALE_MS + 20_000);
        expect(next[1]).toBeGreaterThan(BUILD_STALE_MS + 60_000);

        expect(builds).toHaveLength(1);
        await builds[0]?.();
        const status = await actor.status(SYSTEM);
        expect(status.status).toBe("ready");
        expect(status.building).toBe(false);
        expect(status.marks).toBe(await marks(db));
      });
    },
    DB_TEST_MS,
  );

  it(
    "placesChanged applies a slice and hands the rest to a follow-up delivery",
    async () => {
      await withTestDb(async (db) => {
        await clearQueue(db);
        captureBuilds();
        const actor = await mapIndexActor(db);
        await actor.rebuild(SYSTEM);
        await builds[0]?.();

        const added = await seedPlace(db, { name: "Fresh", lng: 31, lat: 11 });
        const ids = [
          added,
          ...Array.from({ length: PLACES_CHANGED_SLICE + 10 }, () =>
            randomUUID(),
          ),
        ];
        const result = await actor.placesChanged(SYSTEM, {
          ids: [...ids, added],
        });
        expect(result.applied + result.deferred).toBe(ids.length);
        expect(result.deferred).toBe(ids.length - PLACES_CHANGED_SLICE);
        const rest = await queued(db, "placesChanged");
        expect(rest).toHaveLength(1);
        expect(rest[0]?.payload.ids).toHaveLength(result.deferred);

        // Delivering the rest applies it; nothing more is queued.
        await actor.placesChanged(SYSTEM, { ids: rest[0]?.payload.ids ?? [] });
        expect(await queued(db, "placesChanged")).toHaveLength(1);
        const { rows } = await db.execute<{ n: string }>(sql`
        select count(*) as n from public.map_place_leaf where place_id = ${added}::uuid`);
        expect(Number(rows[0]?.n)).toBe(1);
      });
    },
    DB_TEST_MS,
  );

  it(
    "a failed first build retries with backoff, never waiting for the next 09:00 (F-2)",
    async () => {
      await withTestDb(async (db) => {
        await clearQueue(db);
        captureBuilds();
        await seedPlace(db, { name: "Retry", lng: 30, lat: 10 });
        const actor = await mapIndexActor(db);
        // Every build fails after its load, until mended.
        MapIndexActor.buildOptions = {
          onPhase: (phase) => {
            if (phase === "load") throw new Error("mapperf: injected failure");
          },
        };
        const dues = async () =>
          (await queued(db, "rebuild"))
            .map((row) => Number(row.due_in))
            .sort((a, b) => a - b);
        await actor.rebuild(SYSTEM);
        await expect(builds[0]?.()).rejects.toThrow();
        const first = await dues();
        expect(first).toHaveLength(2);
        expect(first[0]).toBeGreaterThan(RETRY_BASE_MS - 10_000);
        expect(first[0]).toBeLessThanOrEqual(RETRY_BASE_MS);
        expect((await actor.status(SYSTEM)).building).toBe(false);

        // The retry fails too: the next waits twice as long.
        await clearQueue(db);
        await actor.rebuild(SYSTEM);
        await expect(builds[1]?.()).rejects.toThrow();
        expect((await dues())[0]).toBeGreaterThan(2 * RETRY_BASE_MS - 10_000);
        expect(retryDelayMs(10)).toBe(RETRY_MAX_MS);

        // Mended, the next build succeeds and the count resets.
        MapIndexActor.buildOptions = {};
        await actor.rebuild(SYSTEM);
        await builds[2]?.();
        expect((await actor.status(SYSTEM)).status).toBe("ready");
        const { rows } = await db.execute<{ failures: number }>(
          sql`select failures from public.map_index_state`,
        );
        expect(rows[0]?.failures).toBe(0);
      });
    },
    DB_TEST_MS,
  );

  it(
    "the watchdog takes over a first build whose host died, once its heartbeat is stale (F-2, F-4)",
    async () => {
      await withTestDb(async (db) => {
        await clearQueue(db);
        captureBuilds();
        await seedPlace(db, { name: "Orphan", lng: 30, lat: 10 });
        // A claim from a host that died 10 minutes ago, plus the nightly row.
        await db.execute(sql`update public.map_index_state
          set build_id = gen_random_uuid(), started_at = now() - interval '10 minutes',
              heartbeat_at = now() - interval '10 minutes'`);
        await db.execute(sql`insert into public.outbox
            (target_actor, target_id, method, payload, run_after)
          values ('MapIndexActor', 'singleton', 'rebuild', '{}', now() + interval '12 hours')`);
        const maintenance = await activate(
          new MaintenanceActor(daprClient(), new ActorId("singleton"), db),
        );
        await maintenance.receiveReminder("");
        const due = (await queued(db, "rebuild")).map((row) =>
          Number(row.due_in),
        );
        expect(due.some((d) => d <= 0)).toBe(true);
        // And that rebuild takes the stale claim over.
        expect((await (await mapIndexActor(db)).rebuild(SYSTEM)).status).toBe(
          "started",
        );
        // A live heartbeat is not taken over.
        await clearQueue(db);
        await db.execute(sql`update public.map_index_state
          set status = 'empty', build_id = gen_random_uuid(), heartbeat_at = now()`);
        expect((await (await mapIndexActor(db)).rebuild(SYSTEM)).status).toBe(
          "running",
        );
      });
    },
    DB_TEST_MS,
  );

  it(
    "MaintenanceActor's watchdog arms the rebuild chain due now when it is missing, once",
    async () => {
      await withTestDb(async (db) => {
        await clearQueue(db);
        const maintenance = await activate(
          new MaintenanceActor(daprClient(), new ActorId("singleton"), db),
        );
        await maintenance.receiveReminder("");
        const first = await queued(db, "rebuild");
        expect(first).toHaveLength(1);
        expect(Number(first[0]?.due_in ?? 1)).toBeLessThanOrEqual(0);
        await maintenance.receiveReminder("");
        expect(await queued(db, "rebuild")).toHaveLength(1);
      });
    },
    DB_TEST_MS,
  );
});
