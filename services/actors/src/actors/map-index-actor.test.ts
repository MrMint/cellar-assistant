/**
 * `MapIndexActor`'s turns (mapperf P1, L2, L14): `placesChanged` applies a
 * slice and hands the rest on; `rebuild` claims a build, arms the next night,
 * and builds off the turn; the watchdog arms the chain when it is missing.
 */
import { randomUUID } from "node:crypto";
import { systemCtx, userCtx } from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import type { RebuildResult } from "../lib/map-index.ts";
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
  PLACES_CHANGED_SLICE,
  untilNextRebuild,
} from "./map-index-actor.ts";

const { skip } = await resolveTestDatabase();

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
  afterEach(() => {
    MapIndexActor.runBuild = runBuild;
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

        const next = await queued(db, "rebuild");
        expect(next).toHaveLength(1);
        expect(Number(next[0]?.due_in ?? 0)).toBeGreaterThan(0);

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
