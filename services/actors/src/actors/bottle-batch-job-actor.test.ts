/**
 * `BottleBatchJobActor` against a real Postgres, with real `CellarActor`s
 * called in process ({@link World}): what a batch of bottles does, counts and
 * undoes, and what it does when a page is killed half way.
 *
 * A test is one transaction, so `now()` stands still in it and every write
 * would leave the same `updated_at`. {@link world} makes that trigger read the
 * clock instead, for this transaction.
 */
import { randomUUID } from "node:crypto";
import {
  type ActorDescriptor,
  type ActorInterface,
  type ActorProxy,
  adminCtx,
  anonymousCtx,
  BATCH_KEEP_DAYS,
  type BatchCall,
  type BatchRun,
  type BottleBatchDto,
  type BottleBatchPayload,
  ConflictError,
  type Ctx,
  ForbiddenError,
  type ItemRef,
  type NewBatchEntry,
  NOT_YET_LEVEL,
  NotFoundError,
  pageArgs,
  type StoredBatchEntry,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { batchEntries, cellarItems, jobs, outbox } from "@cellar-assistant/db";
import { and, asc, eq, inArray, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import { forwardCtx } from "../lib/delivery.ts";
import type { internal } from "../lib/internal-client.ts";
import {
  activate,
  closeTestDb,
  createActor,
  refusalOf,
  seedUser,
  testDelivery,
  withTestDb,
} from "../lib/testing.ts";
import { BottleBatchJobActor } from "./bottle-batch-job-actor.ts";
import { CellarActor } from "./cellar-actor.ts";
import { UserActor } from "./user-actor.ts";

/**
 * A handler of the test's own under the actions `lib/batch/drafts.ts` has, for
 * what the job owes any handler and bottles never ask of it.
 */
const fake = vi.hoisted(() => ({
  open: vi.fn(),
  pageSize: vi.fn(),
  runPage: vi.fn(),
  undoPage: vi.fn(),
  claim: vi.fn(),
}));
vi.mock("../lib/batch/drafts.ts", () => ({
  openDraftCall: fake.open,
  draftPageSize: fake.pageSize,
  runDraftPage: fake.runPage,
  undoDraftPage: fake.undoPage,
}));

beforeEach(() => {
  for (const mock of Object.values(fake)) mock.mockReset();
});
afterAll(closeTestDb);

/* -------------------------------------------------------------------------- */
/* The world: a batch, its cellars and the outbox between its pages            */
/* -------------------------------------------------------------------------- */

const daprClient = () =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

const overTheWire = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

type Fault = {
  readonly method: string;
  /** `after`: the write is committed and its answer is lost. */
  readonly when: "before" | "after";
  /** Which call of it, from now, counting from 1. */
  readonly call?: number;
};

type World = {
  readonly db: DbOrTx;
  readonly actors: typeof internal;
  readonly job: (id: string) => Promise<BottleBatchJobActor>;
  readonly cellar: (id: string) => Promise<CellarActor>;
  /** Every actor forgets what it holds, as after a restart. */
  readonly restart: () => void;
  readonly fail: (fault: Fault) => void;
  /** `Method(ctx kind)` of each call between actors. */
  readonly calls: string[];
};

const world = async (db: DbOrTx): Promise<World> => {
  await db.execute(sql`select pg_advisory_xact_lock(714_2026)`);
  await db.execute(sql`
    create or replace function public.set_current_timestamp_updated_at()
    returns trigger language plpgsql as $$
    begin new.updated_at = clock_timestamp(); return new; end $$
  `);
  const cellars = new Map<string, CellarActor>();
  const jobActors = new Map<string, BottleBatchJobActor>();
  const calls: string[] = [];
  let fault: (Fault & { left: number }) | null = null;

  const cellar = async (id: string): Promise<CellarActor> => {
    const held = cellars.get(id);
    if (held !== undefined) return held;
    const actor = new CellarActor(daprClient(), new ActorId(id), db);
    await actor.onActivate();
    cellars.set(id, actor);
    return actor;
  };
  const invoke = async (
    ctx: Ctx,
    actorType: string,
    id: string,
    method: string,
    args: readonly unknown[],
  ): Promise<unknown> => {
    if (method === "claimForBatch") return overTheWire(fake.claim(...args));
    if (actorType !== "CellarActor") throw new Error(`no ${actorType} here`);
    calls.push(`${method}(${ctx.kind})`);
    const failing =
      fault !== null && fault.method === method && --fault.left === 0
        ? fault.when
        : null;
    if (failing !== null) fault = null;
    if (failing === "before") throw new Error("connection lost");
    const actor = (await cellar(id)) as unknown as Record<
      string,
      (...args: unknown[]) => Promise<unknown>
    >;
    const answer = await actor[method]?.(forwardCtx(ctx), ...overTheWire(args));
    if (failing === "after") throw new Error("connection lost");
    return overTheWire(answer);
  };
  const actors: typeof internal =
    (ctx) =>
    <TInterface extends ActorInterface, TInternal extends ActorInterface>(
      descriptor: ActorDescriptor<TInterface, TInternal>,
      id: string,
    ) =>
      new Proxy(
        {},
        {
          get:
            (_, method) =>
            (...args: unknown[]) =>
              invoke(ctx, descriptor.actorType, id, String(method), args),
        },
      ) as ActorProxy<TInterface & TInternal>;
  const job = async (id: string): Promise<BottleBatchJobActor> => {
    const held = jobActors.get(id);
    if (held !== undefined) return held;
    const actor = new BottleBatchJobActor(
      daprClient(),
      new ActorId(id),
      db,
      actors,
    );
    await actor.onActivate();
    jobActors.set(id, actor);
    return actor;
  };
  return {
    db,
    actors,
    job,
    cellar,
    restart: () => {
      cellars.clear();
      jobActors.clear();
    },
    fail: (next) => {
      fault = { ...next, left: next.call ?? 1 };
    },
    calls,
  };
};

const pendingRows = (db: DbOrTx, batchId: string) =>
  db
    .select({ id: outbox.id, payload: outbox.payload })
    .from(outbox)
    .where(
      and(
        eq(outbox.targetId, batchId),
        eq(outbox.method, "runBatch"),
        eq(outbox.status, "pending"),
      ),
    )
    .orderBy(asc(outbox.seq));

/** Delivers one waiting page as the outbox does. False: none was waiting. */
const deliverOne = async (w: World, batchId: string): Promise<boolean> => {
  const [row] = await pendingRows(w.db, batchId);
  if (row === undefined) return false;
  const actor = await w.job(batchId);
  await actor.runBatch(
    testDelivery(row.id),
    row.payload as { readonly batch: number },
  );
  await w.db
    .update(outbox)
    .set({ status: "delivered" })
    .where(eq(outbox.id, row.id));
  return true;
};

const deliverAll = async (w: World, batchId: string): Promise<void> => {
  while (await deliverOne(w, batchId));
};

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const seedCellar = async (
  db: DbOrTx,
  createdById: string,
  coOwners: readonly string[] = [],
): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.cellars (id, name, created_by_id, privacy)
    values (${id}::uuid, 'Cellar', ${createdById}::uuid, 'PRIVATE')
  `);
  for (const userId of coOwners) {
    await db.execute(sql`
      insert into public.cellar_owners (cellar_id, user_id)
      values (${id}::uuid, ${userId}::uuid)
    `);
  }
  return id;
};

const seedWine = async (db: DbOrTx, userId: string): Promise<ItemRef> => {
  const onboardingId = randomUUID();
  const id = randomUUID();
  await db.execute(
    sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
  );
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${userId}::uuid, 'WINE')
  `);
  await db.execute(sql`
    insert into public.wines (id, name, created_by_id, style, item_onboarding_id)
    values (${id}::uuid, 'Wine', ${userId}::uuid, 'RED', ${onboardingId}::uuid)
  `);
  return { type: "WINE", id };
};

type BottleSeed = {
  readonly location?: string;
  readonly level?: number;
  readonly openAt?: string;
  readonly emptyAt?: string;
  readonly levelBeforeEmpty?: number;
};

const seedBottles = async (
  db: DbOrTx,
  cellarId: string,
  userId: string,
  wine: ItemRef,
  count: number,
  seed: BottleSeed = {},
): Promise<string[]> => {
  const rows = await db
    .insert(cellarItems)
    .values(
      Array.from({ length: count }, () => ({
        cellarId,
        createdBy: userId,
        wineId: wine.id,
        location: seed.location ?? null,
        percentageRemaining: seed.level ?? 100,
        openAt: seed.openAt === undefined ? null : new Date(seed.openAt),
        emptyAt: seed.emptyAt === undefined ? null : new Date(seed.emptyAt),
        levelBeforeEmpty: seed.levelBeforeEmpty ?? null,
      })),
    )
    .returning({ id: cellarItems.id });
  return rows.map(({ id }) => id);
};

const bottle = async (db: DbOrTx, id: string) => {
  const [row] = await db
    .select()
    .from(cellarItems)
    .where(eq(cellarItems.id, id));
  return row;
};

/** All a batch may not leave different, and the stamp it may. */
const stateOf = async (db: DbOrTx, ids: readonly string[]) =>
  db
    .select({
      id: cellarItems.id,
      cellarId: cellarItems.cellarId,
      location: cellarItems.location,
      level: cellarItems.percentageRemaining,
      openAt: sql<string | null>`${cellarItems.openAt}::text`,
      emptyAt: sql<string | null>`${cellarItems.emptyAt}::text`,
      kept: cellarItems.levelBeforeEmpty,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...ids]))
    .orderBy(asc(cellarItems.id));

const logOn = async (db: DbOrTx, userId: string, bottleId: string) => {
  const row = await bottle(db, bottleId);
  // Backdated, as "I drank this on Saturday" is.
  await db.execute(sql`
    insert into public.check_ins
      (user_id, created_by_id, group_id, cellar_item_id, wine_id,
       created_at, updated_at)
    values (${userId}::uuid, ${userId}::uuid, gen_random_uuid(), ${bottleId}::uuid, ${row?.wineId}::uuid,
            now() - interval '3 days', clock_timestamp())
  `);
};

type Scene = World & {
  readonly me: string;
  readonly ctx: Ctx;
  readonly wine: ItemRef;
  readonly from: string;
  readonly to: string;
};

const scene = async (db: DbOrTx): Promise<Scene> => {
  const w = await world(db);
  const me = await seedUser(db);
  return {
    ...w,
    me,
    ctx: userCtx(me, "r"),
    wine: await seedWine(db, me),
    from: await seedCellar(db, me),
    to: await seedCellar(db, me),
  };
};

const start = async (
  { job, ctx }: Pick<Scene, "job" | "ctx">,
  payload: BottleBatchPayload,
  call: Partial<BatchCall> = {},
  batchId: string = randomUUID(),
): Promise<{ batchId: string; dto: BottleBatchDto }> => ({
  batchId,
  dto: await (
    await job(batchId)
  ).start(ctx, {
    payload,
    call: { page: 0, ...call },
  }),
});

const FINISH = { action: "FINISH" } as const;
const PUT_BACK = { action: "PUT_BACK" } as const;
const moveTo = (targetCellarId: string, location: string | null = null) =>
  ({ action: "MOVE", targetCellarId, location }) as const;
const add = ({ to, wine }: Scene, quantity: number, bottleFields = {}) =>
  ({
    action: "ADD",
    targetCellarId: to,
    item: wine,
    quantity,
    bottle: bottleFields,
  }) as const satisfies BottleBatchPayload;

/** The counts every board line is made of. */
const counts = (dto: BottleBatchDto) => ({
  status: dto.status,
  done: dto.bottlesDone,
  failed: dto.bottlesFailed,
  skipped: dto.bottlesSkipped,
  undone: dto.bottlesUndone,
  stayed: dto.bottlesStayed,
});

const codesOf = async (w: World, batchId: string) =>
  (
    await w.db
      .select({
        id: batchEntries.subjectId,
        status: batchEntries.status,
        code: batchEntries.code,
      })
      .from(batchEntries)
      .where(eq(batchEntries.batchId, batchId))
      .orderBy(asc(batchEntries.seq))
  ).reduce<Record<string, string>>((all, { id, status, code }) => {
    if (id !== null) all[id] = code === null ? status : `${status}/${code}`;
    return all;
  }, {});

/* -------------------------------------------------------------------------- */

describe("a small batch answers at once (B6)", () => {
  it("adds bottles alike in the start's own turn, as the runner", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId, dto } = await start(
        s,
        add(s, 3, {
          location: " Rack A ",
          priceAmount: 12.5,
          priceCurrency: "EUR",
        }),
      );
      expect(counts(dto)).toEqual({
        status: "COMPLETED",
        done: 3,
        failed: 0,
        skipped: 0,
        undone: 0,
        stayed: 0,
      });
      expect(dto).toMatchObject({
        action: "ADD",
        bottlesTotal: 3,
        drinksTotal: 0,
        cellars: [{ cellarId: s.to, bottles: 3 }],
      });
      expect(dto.undoableUntil).toBe(
        new Date(Date.parse(dto.finishedAt ?? "") + 86_400_000).toISOString(),
      );
      expect(s.calls).toEqual(["addMany(user)"]);

      const ids = await (await s.job(batchId)).bottleIds(s.ctx);
      expect(ids).toHaveLength(3);
      for (const id of ids) {
        expect(await bottle(db, id)).toMatchObject({
          cellarId: s.to,
          createdBy: s.me,
          wineId: s.wine.id,
          location: "Rack A",
          batchId,
        });
      }
      // The page the outbox still holds is one that was run.
      await deliverAll(s, batchId);
      expect(s.calls).toHaveLength(1);
      // LB8: the cellar's own list has them.
      const page = await (
        await s.cellar(s.to)
      ).items(s.ctx, { page: pageArgs({}) });
      expect(page.totalCount).toBe(3);
    }));

  it("answers the same id with the batch as it stands, and writes nothing", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId, dto } = await start(s, add(s, 2));
      s.restart();
      const again = await start(s, add(s, 2), {}, batchId);
      expect(again.dto).toEqual(dto);
      expect(s.calls).toHaveLength(1);
      await expect(start(s, FINISH, { ids: [] }, batchId)).rejects.toThrow(
        ConflictError,
      );
    }));

  it("leaves a page that throws to the outbox", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      s.fail({ method: "addMany", when: "before" });
      const { batchId, dto } = await start(s, add(s, 2));
      expect(counts(dto)).toMatchObject({ status: "RUNNING", done: 0 });
      await deliverAll(s, batchId);
      expect(s.calls).toEqual(["addMany(user)", "addMany(system)"]);
      expect(counts(await (await s.job(batchId)).get(s.ctx))).toMatchObject({
        status: "COMPLETED",
        done: 2,
      });
    }));

  it.each([
    ["no bottles", 0, {}],
    ["too many", 100, {}],
    ["half a bottle", 1.5, {}],
    ["a level over 100", 1, { percentageRemaining: 101 }],
    ["a date that is none", 1, { openAt: "yesterday" }],
  ])("refuses %s before storing anything", (_, quantity, fields) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const batchId = randomUUID();
      await expect(
        start(s, add(s, quantity, fields), {}, batchId),
      ).rejects.toThrow(ValidationError);
      expect(await db.select().from(jobs).where(eq(jobs.id, batchId))).toEqual(
        [],
      );
    }),
  );

  it.each([
    [
      "a drink",
      (s: Scene) => ({ ...add(s, 1), item: { ...s.wine, id: randomUUID() } }),
    ],
    [
      "a cellar",
      (s: Scene) => ({ ...add(s, 1), targetCellarId: randomUUID() }),
    ],
    ["an image", (s: Scene) => add(s, 1, { displayImageId: randomUUID() })],
    [
      "a menu item",
      (s: Scene) => add(s, 1, { sourceMenuItemId: randomUUID() }),
    ],
    ["a place", (s: Scene) => add(s, 1, { sourcePlaceId: randomUUID() })],
  ])("answers NotFound for %s that is not there", (_, payload) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      await expect(start(s, payload(s))).rejects.toThrow(NotFoundError);
    }),
  );
});

describe("what each action does, and how its Undo leaves it", () => {
  it("moves: the location goes, both cellars' lists are right, and Undo restores it", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { from, to, ctx } = s;
      const spot = await seedBottles(db, from, s.me, s.wine, 2, {
        location: "Shelf 2",
        level: 40,
        openAt: "2026-01-02T03:04:05.678901Z",
      });
      const bare = await seedBottles(db, from, s.me, s.wine, 1);
      const there = await seedBottles(db, to, s.me, s.wine, 1, {
        location: "Stays",
      });
      const ids = [...spot, ...bare, ...there];
      const before = await stateOf(db, ids);
      // Both hold their lists before the move.
      const listed = async (cellarId: string) =>
        (await (await s.cellar(cellarId)).items(ctx, { page: pageArgs({}) }))
          .totalCount;
      expect([await listed(from), await listed(to)]).toEqual([3, 1]);

      const { batchId, dto } = await start(s, moveTo(to), { ids });
      expect(counts(dto)).toMatchObject({
        status: "COMPLETED",
        done: 3,
        skipped: 1,
      });
      expect(dto.locationsCleared).toBe(2);
      expect(dto.cellars).toEqual([{ cellarId: to, bottles: 3 }]);
      expect((await codesOf(s, batchId))[there[0] ?? ""]).toBe(
        "SKIPPED/ALREADY_THERE",
      );
      expect((await bottle(db, there[0] ?? ""))?.location).toBe("Stays");
      expect(await bottle(db, spot[0] ?? "")).toMatchObject({
        cellarId: to,
        location: null,
      });
      expect([await listed(from), await listed(to)]).toEqual([0, 4]);
      expect(await (await s.job(batchId)).bottleIds(ctx)).toHaveLength(3);

      const undone = await (await s.job(batchId)).undo(ctx);
      expect(counts(undone)).toMatchObject({
        status: "UNDONE",
        done: 0,
        skipped: 1,
        undone: 3,
      });
      // What the act did is still said.
      expect(undone.cellars).toEqual([{ cellarId: to, bottles: 3 }]);
      expect(undone.locationsCleared).toBe(2);
      expect(undone.undoableUntil).toBeNull();
      expect(await stateOf(db, ids)).toEqual(before);
      expect([await listed(from), await listed(to)]).toEqual([3, 1]);
    }));

  it("moves to a spot, which clears none", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 1, {
        location: "Shelf 2",
      });
      const { dto } = await start(s, moveTo(s.to, "Shelf 9"), { ids });
      expect(dto.locationsCleared).toBe(0);
      expect((await bottle(db, ids[0] ?? ""))?.location).toBe("Shelf 9");
    }));

  it("finishes, skips the finished, and Undo puts back level and dates", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const [sealed] = await seedBottles(db, s.from, s.me, s.wine, 1);
      const [open] = await seedBottles(db, s.from, s.me, s.wine, 1, {
        level: 35,
        openAt: "2026-01-02T03:04:05.678901Z",
      });
      const [over] = await seedBottles(db, s.from, s.me, s.wine, 1, {
        level: 0,
        openAt: "2026-01-02T00:00:00Z",
        emptyAt: "2026-01-03T00:00:00Z",
        levelBeforeEmpty: 20,
      });
      const ids = [sealed, open, over].map((id) => id ?? "");
      const before = await stateOf(db, ids);
      const { batchId, dto } = await start(s, FINISH, { ids });
      expect(counts(dto)).toMatchObject({ done: 2, skipped: 1 });
      expect(dto.cellars).toEqual([{ cellarId: s.from, bottles: 2 }]);
      const row = await bottle(db, open ?? "");
      expect(Number(row?.percentageRemaining)).toBe(0);
      expect(Number(row?.levelBeforeEmpty)).toBe(35);
      expect(row?.emptyAt).not.toBeNull();
      expect((await bottle(db, sealed ?? ""))?.openAt).not.toBeNull();

      await (await s.job(batchId)).undo(s.ctx);
      expect(await stateOf(db, ids)).toEqual(before);
    }));

  it("puts back at the level each had, else a drop, and Undo finishes them again", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const done = { level: 0, emptyAt: "2026-01-03T00:00:00.123456Z" };
      const [kept] = await seedBottles(db, s.from, s.me, s.wine, 1, {
        ...done,
        openAt: "2026-01-02T00:00:00Z",
        levelBeforeEmpty: 20,
      });
      const [unknown] = await seedBottles(db, s.from, s.me, s.wine, 1, {
        ...done,
        openAt: done.emptyAt,
      });
      const [live] = await seedBottles(db, s.from, s.me, s.wine, 1);
      const ids = [kept, unknown, live].map((id) => id ?? "");
      const before = await stateOf(db, ids);
      const { batchId, dto } = await start(s, PUT_BACK, { ids });
      expect(counts(dto)).toMatchObject({ done: 2, skipped: 1 });
      const back = await bottle(db, kept ?? "");
      expect(Number(back?.percentageRemaining)).toBe(20);
      expect(back?.openAt).not.toBeNull();
      expect(back?.emptyAt).toBeNull();
      const drop = await bottle(db, unknown ?? "");
      expect(Number(drop?.percentageRemaining)).toBe(NOT_YET_LEVEL);
      // Finishing was what opened it.
      expect(drop?.openAt).toBeNull();

      await (await s.job(batchId)).undo(s.ctx);
      expect(await stateOf(db, ids)).toEqual(before);
    }));

  it("takes the bottles of an add out again", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId } = await start(s, add(s, 3));
      const undone = await (await s.job(batchId)).undo(s.ctx);
      expect(counts(undone)).toMatchObject({ status: "UNDONE", undone: 3 });
      expect(
        await db
          .select()
          .from(cellarItems)
          .where(eq(cellarItems.cellarId, s.to)),
      ).toEqual([]);
      // A second Undo of an undone batch is that batch (rule 5).
      expect(await (await s.job(batchId)).undo(s.ctx)).toEqual(undone);
    }));
});

describe("many pages", () => {
  const MANY = 230;

  it("goes on by itself, with a restart between any two pages", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, MANY);
      const { batchId, dto } = await start(s, moveTo(s.to), { ids });
      expect(counts(dto)).toMatchObject({ status: "RUNNING", done: 100 });
      expect(dto.undoableUntil).toBeNull();
      const seen: number[] = [];
      do {
        s.restart();
        seen.push((await (await s.job(batchId)).get(s.ctx)).bottlesDone);
      } while (await deliverOne(s, batchId));
      expect(new Set(seen)).toEqual(new Set([100, 200, MANY]));
      const undo = await (await s.job(batchId)).undo(s.ctx);
      expect(counts(undo)).toMatchObject({
        status: "UNDOING",
        done: MANY - 100,
        undone: 100,
      });
      // Again while it runs: the same undo.
      expect(await (await s.job(batchId)).undo(s.ctx)).toEqual(undo);
      await deliverAll(s, batchId);
      expect(counts(await (await s.job(batchId)).get(s.ctx))).toMatchObject({
        status: "UNDONE",
        undone: MANY,
      });
    }));

  it("stops between pages, goes on, and undoes what went in after a stop", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, MANY);
      const { batchId } = await start(s, FINISH, { ids });
      const job = await s.job(batchId);
      await expect(job.undo(s.ctx)).rejects.toMatchObject({
        reason: "BATCH_RUNNING",
      });
      const stopped = await job.cancel(s.ctx);
      expect(counts(stopped)).toMatchObject({ status: "STOPPED", done: 100 });
      expect(stopped.undoableUntil).not.toBeNull();
      // The page that was waiting finds the batch stopped.
      expect(await deliverOne(s, batchId)).toBe(true);
      expect(counts(await job.get(s.ctx))).toMatchObject({ done: 100 });

      const on = await job.resume(s.ctx, { retryFailed: false });
      expect(counts(on)).toMatchObject({ status: "RUNNING", done: 200 });
      await job.cancel(s.ctx);
      const undone = await job.undo(s.ctx);
      expect(counts(undone)).toMatchObject({ status: "UNDOING", undone: 100 });
      // Stop does not stop an undo.
      expect(await job.cancel(s.ctx)).toEqual(undone);
      await deliverAll(s, batchId);
      const over = await job.get(s.ctx);
      expect(counts(over)).toMatchObject({ status: "UNDONE", undone: 200 });
      expect(over.bottlesTotal).toBe(MANY);
      // The rest is not gone on with once it was undone.
      expect(await job.resume(s.ctx, { retryFailed: true })).toEqual(over);
    }));

  it("collects calls, stores one sent again once, and starts with the last", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 6);
      const batchId = randomUUID();
      const job = await s.job(batchId);
      const payload = moveTo(s.to);
      const first = { payload, call: { page: 0, ids: ids.slice(0, 3) } };
      await job.collect(s.ctx, first);
      const again = await job.collect(s.ctx, first);
      expect(again).toMatchObject({ status: "COLLECTING", bottlesTotal: 3 });
      expect(s.calls).toEqual([]);
      await expect(job.undo(s.ctx)).rejects.toThrow(ConflictError);
      await expect(
        job.collect(s.ctx, {
          payload: moveTo(s.from),
          call: { page: 1, ids },
        }),
      ).rejects.toThrow(ConflictError);
      // A lost page is said, not passed over.
      await expect(
        job.start(s.ctx, { payload, call: { page: 2, ids: ids.slice(4) } }),
      ).rejects.toThrow("page 1");
      s.restart();
      const { dto } = await start(
        s,
        payload,
        // One overlaps the first call.
        { page: 1, ids: ids.slice(2) },
        batchId,
      );
      expect(counts(dto)).toMatchObject({ status: "COMPLETED", done: 6 });
    }));

  it("refuses more than a batch or a call may hold", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const some = (n: number) => Array.from({ length: n }, () => randomUUID());
      await expect(start(s, FINISH, { ids: some(1_001) })).rejects.toThrow(
        ValidationError,
      );
      const job = await s.job(randomUUID());
      for (let page = 0; page < 5; page += 1) {
        await job.collect(s.ctx, {
          payload: FINISH,
          call: { page, ids: some(1_000) },
        });
      }
      await expect(
        job.collect(s.ctx, {
          payload: FINISH,
          call: { page: 5, ids: some(1) },
        }),
      ).rejects.toThrow(ValidationError);
      await expect(start(s, FINISH, { ids: [] })).rejects.toThrow(
        ValidationError,
      );
    }));
});

describe("a page killed between the bottles' commit and the job's save (B4)", () => {
  /** Seeds bottles `action` changes, and says which method writes them. */
  const ACTS = [
    { name: "ADD", method: "addMany", payload: (s: Scene) => add(s, 3) },
    { name: "MOVE", method: "moveMany", payload: (s: Scene) => moveTo(s.to) },
    { name: "FINISH", method: "finishMany", payload: () => FINISH },
    { name: "PUT_BACK", method: "putBackMany", payload: () => PUT_BACK },
  ] as const;

  const seedFor = (s: Scene, name: string) =>
    name === "ADD"
      ? undefined
      : seedBottles(s.db, s.from, s.me, s.wine, 3, {
          location: "Shelf",
          ...(name === "PUT_BACK"
            ? {
                level: 0,
                levelBeforeEmpty: 45,
                openAt: "2026-01-01T00:00:00Z",
                emptyAt: "2026-01-02T00:00:00Z",
              }
            : { level: 60 }),
        });

  const allBottles = async (s: Scene) =>
    s.db
      .select()
      .from(cellarItems)
      .where(inArray(cellarItems.cellarId, [s.from, s.to]))
      .orderBy(asc(cellarItems.id));

  it.each(ACTS)("$name: run again, it changes nothing twice", (act) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedFor(s, act.name);
      const before = await allBottles(s);
      s.fail({ method: act.method, when: "after" });
      const { batchId, dto } = await start(
        s,
        act.payload(s),
        ids === undefined ? {} : { ids },
      );
      expect(counts(dto)).toMatchObject({ status: "RUNNING", done: 0 });
      const once = await allBottles(s);
      expect(once).not.toEqual(before);

      s.restart();
      await deliverAll(s, batchId);
      // Not even `updated_at` moved.
      expect(await allBottles(s)).toEqual(once);
      const job = await s.job(batchId);
      expect(counts(await job.get(s.ctx))).toMatchObject({
        status: "COMPLETED",
        done: 3,
        skipped: 0,
        failed: 0,
      });

      // And so for its undo.
      s.fail({ method: "undoMany", when: "after" });
      expect(counts(await job.undo(s.ctx))).toMatchObject({
        status: "UNDOING",
        undone: 0,
      });
      const back = await allBottles(s);
      s.restart();
      await deliverAll(s, batchId);
      expect(await allBottles(s)).toEqual(back);
      expect(counts(await (await s.job(batchId)).get(s.ctx))).toMatchObject({
        status: "UNDONE",
        undone: 3,
        stayed: 0,
      });
      const bare = (rows: typeof before) =>
        rows.map(({ updatedAt: _, batchId: __, ...row }) => row);
      expect(bare(back)).toEqual(bare(before));
    }),
  );

  it.each(ACTS)("$name: Stop counts it, and Undo takes it back", (act) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedFor(s, act.name);
      s.fail({ method: act.method, when: "after" });
      const { batchId } = await start(
        s,
        act.payload(s),
        ids === undefined ? {} : { ids },
      );
      const job = await s.job(batchId);
      expect(counts(await job.cancel(s.ctx))).toMatchObject({
        status: "COMPLETED",
        done: 3,
      });
      expect(counts(await job.undo(s.ctx))).toMatchObject({
        status: "UNDONE",
        undone: 3,
      });
    }),
  );

  it("Undo settles it where Stop could not", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedFor(s, "MOVE");
      const before = await stateOf(db, ids ?? []);
      s.fail({ method: "moveMany", when: "after" });
      const { batchId } = await start(s, moveTo(s.to), { ids: ids ?? [] });
      const job = await s.job(batchId);
      s.fail({ method: "moveMany", when: "before" });
      const stopped = await job.cancel(s.ctx);
      expect(counts(stopped)).toMatchObject({ status: "STOPPED", done: 0 });
      expect(stopped.undoableUntil).not.toBeNull();
      await job.undo(s.ctx);
      await deliverAll(s, batchId);
      expect(counts(await job.get(s.ctx))).toMatchObject({
        status: "UNDONE",
        undone: 3,
      });
      expect(await stateOf(db, ids ?? [])).toEqual(before);
    }));

  it("both lists of a move are right when the telling was lost", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedFor(s, "MOVE");
      const listed = async (cellarId: string) =>
        (await (await s.cellar(cellarId)).items(s.ctx, { page: pageArgs({}) }))
          .totalCount;
      expect([await listed(s.from), await listed(s.to)]).toEqual([3, 0]);
      s.fail({ method: "bottleMovedIn", when: "before" });
      const { batchId } = await start(s, moveTo(s.to), { ids: ids ?? [] });
      await deliverAll(s, batchId);
      expect([await listed(s.from), await listed(s.to)]).toEqual([0, 3]);
      s.fail({ method: "bottleMovedIn", when: "before" });
      await (await s.job(batchId)).undo(s.ctx);
      await deliverAll(s, batchId);
      expect([await listed(s.from), await listed(s.to)]).toEqual([3, 0]);
    }));
});

describe("Try again (B2)", () => {
  it("does over what failed, but not what is not there", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 3);
      const [changed = "", removed = ""] = ids;
      s.fail({ method: "finishMany", when: "before" });
      const { batchId } = await start(s, FINISH, { ids });
      // Poured and removed after the page looked at them.
      const cellar = await s.cellar(s.from);
      await cellar.setItemPercentage(s.ctx, changed, 50);
      await cellar.removeItem(s.ctx, removed);
      await deliverAll(s, batchId);
      const job = await s.job(batchId);
      expect(counts(await job.get(s.ctx))).toMatchObject({
        status: "COMPLETED",
        done: 1,
        failed: 2,
      });
      expect(await codesOf(s, batchId)).toMatchObject({
        [changed]: "FAILED/CHANGED",
        [removed]: "FAILED/NOT_FOUND",
      });
      const plain = await job.resume(s.ctx, { retryFailed: false });
      expect(plain.bottlesDone).toBe(1);
      const again = await job.resume(s.ctx, { retryFailed: true });
      expect(counts(again)).toMatchObject({
        status: "COMPLETED",
        done: 2,
        failed: 1,
      });
      // Undo puts back the 50 it was at when it was tried again.
      await job.undo(s.ctx);
      expect(Number((await bottle(db, changed))?.percentageRemaining)).toBe(50);
    }));

  it("goes on after the outbox gave up, running or undoing", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2);
      const giveUp = async (batchId: string) => {
        // Rows before the last are pages that were run in a caller's turn.
        const row = (await pendingRows(db, batchId)).at(-1);
        await db
          .update(outbox)
          .set({ status: "dead" })
          .where(eq(outbox.id, row?.id ?? ""));
        await (
          await s.job(batchId)
        ).markFailed(systemCtx("r"), {
          reason: "attempts",
          deadMethod: "runBatch",
          deadOutboxId: row?.id ?? "",
          deadPayload: row?.payload,
        });
      };
      s.fail({ method: "finishMany", when: "before" });
      const { batchId } = await start(s, FINISH, { ids });
      await giveUp(batchId);
      const job = await s.job(batchId);
      expect((await job.get(s.ctx)).status).toBe("FAILED");
      expect(
        counts(await job.resume(s.ctx, { retryFailed: true })),
      ).toMatchObject({ status: "COMPLETED", done: 2 });
      s.fail({ method: "undoMany", when: "before" });
      await job.undo(s.ctx);
      await giveUp(batchId);
      const failed = await job.get(s.ctx);
      expect(failed.status).toBe("FAILED");
      expect(failed.undoableUntil).not.toBeNull();
      expect(
        counts(await job.resume(s.ctx, { retryFailed: true })),
      ).toMatchObject({ status: "UNDONE", undone: 2 });
    }));
});

describe("Undo leaves alone what somebody touched since (B5)", () => {
  type Touch = (s: Scene, id: string) => Promise<unknown>;
  const pour: Touch = async (s, id) =>
    (await s.cellar(s.to)).setItemPercentage(s.ctx, id, 70);
  const edit: Touch = async (s, id) =>
    (await s.cellar(s.to)).updateItem(s.ctx, id, {
      location: "Mine",
    });
  const move: Touch = async (s, id) =>
    (await s.cellar(s.to)).updateItem(s.ctx, id, {
      cellarId: s.from,
    });
  const logged: Touch = (s, id) => logOn(s.db, s.me, id);
  const TOUCHES = { pour, edit, move, logged };

  it.each(["ADD", "MOVE"] as const)("%s", (action) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId } =
        action === "ADD"
          ? await start(s, add(s, 6))
          : await start(s, moveTo(s.to), {
              ids: await seedBottles(db, s.from, s.me, s.wine, 6),
            });
      const job = await s.job(batchId);
      const ids = await job.bottleIds(s.ctx);
      const names = Object.keys(TOUCHES) as (keyof typeof TOUCHES)[];
      for (const [index, name] of names.entries()) {
        await TOUCHES[name](s, ids[index] ?? "");
      }
      const held = await stateOf(db, ids.slice(0, 4));
      const undone = await job.undo(s.ctx);
      const codes = await codesOf(s, batchId);
      if (action === "ADD") {
        expect(counts(undone)).toMatchObject({ undone: 2, stayed: 4 });
        for (const id of ids.slice(0, 4)) {
          expect(codes[id]).toBe("STAYED/CHANGED");
        }
      } else {
        // Moved home by hand already, the last thing undoing it would do.
        expect(codes[ids[2] ?? ""]).toBe("UNDONE");
        expect(counts(undone)).toMatchObject({ undone: 3, stayed: 3 });
      }
      expect(await stateOf(db, ids.slice(0, 4))).toEqual(held);
      // What stayed is still named; and changed since is for good.
      expect(await job.bottleIds(s.ctx)).toHaveLength(undone.bottlesStayed);
      expect(undone.undoableUntil).toBeNull();
      expect(await job.undo(s.ctx)).toEqual(undone);
    }),
  );

  it("counts a bottle removed since as gone for an add, and as stayed for a move", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const added = await start(s, add(s, 2));
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2);
      const moved = await start(s, moveTo(s.to), { ids });
      const cellar = await s.cellar(s.to);
      const [first = ""] = await (await s.job(added.batchId)).bottleIds(s.ctx);
      await cellar.removeItem(s.ctx, first);
      await cellar.removeItem(s.ctx, ids[0] ?? "");
      expect(
        counts(await (await s.job(added.batchId)).undo(s.ctx)),
      ).toMatchObject({ undone: 2, stayed: 0 });
      expect(
        counts(await (await s.job(moved.batchId)).undo(s.ctx)),
      ).toMatchObject({ undone: 1, stayed: 1 });
    }));

  it("a later batch over the same bottles keeps them", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2);
      const moved = await start(s, moveTo(s.to), { ids });
      const finished = await start(s, FINISH, { ids });
      expect(
        counts(await (await s.job(moved.batchId)).undo(s.ctx)),
      ).toMatchObject({ undone: 0, stayed: 2 });
      expect(
        counts(await (await s.job(finished.batchId)).undo(s.ctx)),
      ).toMatchObject({ undone: 2 });
    }));

  it("a move whose old cellar is gone stays, and goes home once it is back (B13)", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2, {
        location: "Shelf",
      });
      const before = await stateOf(db, ids);
      const { batchId } = await start(s, moveTo(s.to), { ids });
      const deleted = await db.execute<{ row: unknown }>(sql`
        delete from public.cellars c where c.id = ${s.from}::uuid
        returning to_jsonb(c) as row
      `);
      const job = await s.job(batchId);
      const undone = await job.undo(s.ctx);
      expect(counts(undone)).toMatchObject({
        status: "UNDONE",
        undone: 0,
        stayed: 2,
      });
      expect(await codesOf(s, batchId)).toEqual(
        Object.fromEntries(ids.map((id) => [id, "STAYED/CELLAR_GONE"])),
      );
      // Still undoable, until the day the run ended is over.
      expect(undone.undoableUntil).not.toBeNull();
      await db.execute(sql`
        insert into public.cellars
        select * from jsonb_populate_record(
          null::public.cellars, ${JSON.stringify(deleted.rows[0]?.row)}::jsonb)
      `);
      s.restart();
      const again = await (await s.job(batchId)).undo(s.ctx);
      expect(counts(again)).toMatchObject({
        status: "UNDONE",
        undone: 2,
        stayed: 0,
      });
      expect(await stateOf(db, ids)).toEqual(before);
    }));

  it("is over a day after the run ended", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId } = await start(s, add(s, 1));
      await db
        .update(jobs)
        .set({ finishedAt: new Date(Date.now() - 86_400_001) })
        .where(eq(jobs.id, batchId));
      s.restart();
      const job = await s.job(batchId);
      expect((await job.get(s.ctx)).undoableUntil).toBeNull();
      await expect(job.undo(s.ctx)).rejects.toMatchObject({
        reason: "BATCH_EXPIRED",
      });
      await expect(
        job.setBottleCount(s.ctx, { quantity: 2 }),
      ).rejects.toMatchObject({ reason: "BATCH_EXPIRED" });
    }));
});

describe("Undo after a later batch was undone (R-332)", () => {
  type Later = {
    readonly payload: (s: Scene) => BottleBatchPayload;
    /** What the bottles must be for it to have something to do. */
    readonly bottle?: { readonly emptyAt: string };
  };
  const LATER: Record<string, Later> = {
    move: { payload: (s) => moveTo(s.from) },
    finish: { payload: () => FINISH },
    "put back": {
      payload: () => PUT_BACK,
      bottle: { emptyAt: "2026-12-01T10:00:00.000Z" },
    },
  };
  const undo = async (s: Scene, batchId: string) =>
    (await s.job(batchId)).undo(s.ctx);
  const added = async (s: Scene, n: number, fields = {}) => {
    const { batchId } = await start(s, add(s, n, fields));
    return { batchId, ids: await (await s.job(batchId)).bottleIds(s.ctx) };
  };
  const lastOf = async (s: Scene) =>
    (await activate(createActor(UserActor, s.me, s.db))).lastBatch(s.ctx, {});

  it.each(Object.entries(LATER))(
    "takes added bottles out once a later %s is undone",
    (_, later) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId, ids } = await added(s, 3, later.bottle);
        const before = await stateOf(db, ids);
        const second = await start(s, later.payload(s), { ids });
        expect(second.dto.bottlesDone).toBe(3);
        s.restart();
        expect(counts(await undo(s, second.batchId))).toMatchObject({
          undone: 3,
        });
        expect(await stateOf(db, ids)).toEqual(before);
        expect(counts(await undo(s, batchId))).toMatchObject({
          undone: 3,
          stayed: 0,
        });
        expect(await stateOf(db, ids)).toEqual([]);
      }),
  );

  it.each(Object.entries(LATER))(
    "oldest first: the add keeps them for a later %s, then takes them",
    (_, later) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId, ids } = await added(s, 3, later.bottle);
        const some = ids.slice(0, 2);
        const second = await start(s, later.payload(s), { ids: some });
        const first = await undo(s, batchId);
        expect(counts(first)).toMatchObject({ undone: 1, stayed: 2 });
        for (const id of some) {
          expect((await codesOf(s, batchId))[id]).toBe("STAYED/CHANGED");
        }
        // Nothing to offer while the later one holds them.
        expect(first.undoableUntil).toBeNull();
        expect(await undo(s, batchId)).toEqual(first);
        expect(await lastOf(s)).toBe(second.batchId);

        await undo(s, second.batchId);
        expect(await lastOf(s)).toBe(batchId);
        const calls = s.calls.length;
        expect(counts(await undo(s, batchId))).toMatchObject({
          status: "UNDONE",
          undone: 3,
          stayed: 0,
        });
        // The page of the two that had stayed: none is undone twice.
        expect(s.calls.slice(calls)).toEqual(["undoMany(user)"]);
        expect(await stateOf(db, ids)).toEqual([]);
        expect(await lastOf(s)).toBeNull();
      }),
  );

  it("unwinds three in turn, and a move whose later move was undone", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2, {
        location: "Shelf",
      });
      const third = await seedCellar(db, s.me);
      const states = [await stateOf(db, ids)];
      const batches: string[] = [];
      for (const payload of [
        moveTo(s.to, "Rack"),
        moveTo(third),
        FINISH,
      ] as const) {
        batches.push((await start(s, payload, { ids })).batchId);
        states.push(await stateOf(db, ids));
      }
      for (const [index, batchId] of [...batches.entries()].reverse()) {
        expect(counts(await undo(s, batchId))).toMatchObject({ undone: 2 });
        expect(await stateOf(db, ids)).toEqual(states[index]);
      }
      // And one after another over the same add, each undone before the next.
      const { batchId, ids: more } = await added(s, 2);
      for (const payload of [FINISH, moveTo(third), FINISH] as const) {
        await undo(s, (await start(s, payload, { ids: more })).batchId);
      }
      expect(counts(await undo(s, batchId))).toMatchObject({ undone: 2 });
    }));

  it("a move home by a later batch is that batch's, not the older's undo", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2);
      const before = await stateOf(db, ids);
      const away = await start(s, moveTo(s.to), { ids });
      const home = await start(s, moveTo(s.from), { ids });
      expect(counts(await undo(s, away.batchId))).toMatchObject({
        undone: 0,
        stayed: 2,
      });
      await undo(s, home.batchId);
      expect(counts(await undo(s, away.batchId))).toMatchObject({ undone: 2 });
      expect(await stateOf(db, ids)).toEqual(before);
    }));

  describe("keeps for good what a person changed", () => {
    type Order = "before" | "during" | "after";
    const cases = (["before", "during", "after"] as const).flatMap((order) =>
      (["the runner", "a co-owner"] as const).map(
        (who) => [who, order] as const,
      ),
    );
    it.each(cases)("%s, %s the later batch", (who, order: Order) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const friend = await seedUser(db);
        await db.execute(sql`
          insert into public.cellar_owners (cellar_id, user_id)
          values (${s.to}::uuid, ${friend}::uuid)
        `);
        const ctx = who === "the runner" ? s.ctx : userCtx(friend, "r");
        const { batchId, ids } = await added(s, 3);
        const [touched = "", putBack = "", logged = ""] = ids;
        // The second ends as it began: by its values nobody touched it.
        const touch = async (at: Order) => {
          if (at !== order) return;
          s.restart();
          const cellar = await s.cellar(s.to);
          await cellar.updateItem(ctx, touched, { location: "Mine" });
          await cellar.updateItem(ctx, putBack, { location: "Mine" });
          await cellar.updateItem(ctx, putBack, { location: null });
          await logOn(db, s.me, logged);
        };
        await touch("before");
        const later = await start(s, FINISH, { ids });
        await touch("during");
        await undo(s, later.batchId);
        await touch("after");
        const held = await stateOf(db, ids);
        const kept = await undo(s, batchId);
        expect(await codesOf(s, batchId)).toEqual(
          Object.fromEntries(ids.map((id) => [id, "STAYED/CHANGED"])),
        );
        expect(await stateOf(db, ids)).toEqual(held);
        expect(kept.undoableUntil).toBeNull();
        expect(await undo(s, batchId)).toEqual(kept);
        expect(await lastOf(s)).toBeNull();
      }),
    );

    it("and what moved the stamp with no batch in between", () =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId, ids } = await added(s, 1);
        await db.execute(sql`
          update public.cellar_items set source_type = null
          where id = ${ids[0]}::uuid
        `);
        expect(counts(await undo(s, batchId))).toMatchObject({ stayed: 1 });
      }));
  });

  it.each(["before", "after"] as const)(
    "waits for a later undo that died %s its write",
    (when) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId, ids } = await added(s, 2);
        const later = await start(s, moveTo(s.from), { ids });
        s.fail({ method: "undoMany", when });
        expect((await undo(s, later.batchId)).status).toBe("UNDOING");
        s.restart();
        await deliverAll(s, later.batchId);
        expect(
          counts(await (await s.job(later.batchId)).get(s.ctx)),
        ).toMatchObject({ status: "UNDONE", undone: 2, stayed: 0 });
        expect(counts(await undo(s, batchId))).toMatchObject({ undone: 2 });
        expect(await stateOf(db, ids)).toEqual([]);
      }),
  );

  it("counts the day from the add, not from its first undo", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId, ids } = await added(s, 1);
      const ranAt = Date.now() - 86_000_000;
      await db
        .update(jobs)
        .set({ finishedAt: new Date(ranAt) })
        .where(eq(jobs.id, batchId));
      s.restart();
      const later = await start(s, FINISH, { ids });
      await undo(s, batchId);
      await undo(s, later.batchId);
      const again = await (await s.job(batchId)).get(s.ctx);
      expect(again.undoableUntil).toBe(
        new Date(ranAt + 86_400_000).toISOString(),
      );
      await db.execute(sql`
        update public.jobs
        set cursor = jsonb_set(cursor, '{value,ranAt}',
          to_jsonb(${new Date(ranAt - 500_000).toISOString()}::text))
        where id = ${batchId}::uuid
      `);
      s.restart();
      await expect(undo(s, batchId)).rejects.toMatchObject({
        reason: "BATCH_EXPIRED",
      });
      expect(await lastOf(s)).toBeNull();
    }));

  it("a co-owner's later batch, undone, gives them back too", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const friend = await seedUser(db);
      await db.execute(sql`
        insert into public.cellar_owners (cellar_id, user_id)
        values (${s.to}::uuid, ${friend}::uuid)
      `);
      const { batchId, ids } = await added(s, 2);
      const theirs = { ...s, ctx: userCtx(friend, "r") };
      const later = await start(theirs, FINISH, { ids });
      expect(counts(await undo(s, batchId))).toMatchObject({ stayed: 2 });
      await undo(theirs, later.batchId);
      expect(counts(await undo(s, batchId))).toMatchObject({ undone: 2 });
    }));

  it("make it 1 takes from bottles that were given back (B16)", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId, ids } = await added(s, 3);
      await undo(s, (await start(s, FINISH, { ids })).batchId);
      const job = await s.job(batchId);
      expect(
        (await job.setBottleCount(s.ctx, { quantity: 1 })).bottlesDone,
      ).toBe(1);
      expect(counts(await job.undo(s.ctx))).toMatchObject({ undone: 1 });
    }));
});

describe("make it 6 (B16)", () => {
  it("adds and takes out, newest first, and Undo takes what there is", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId } = await start(s, add(s, 2, { location: "Rack" }));
      const job = await s.job(batchId);
      const first = await job.bottleIds(s.ctx);
      const six = await job.setBottleCount(s.ctx, { quantity: 6 });
      expect(counts(six)).toMatchObject({ status: "COMPLETED", done: 6 });
      expect(six.bottlesTotal).toBe(6);
      const ids = await job.bottleIds(s.ctx);
      expect(ids.slice(0, 2)).toEqual(first);
      expect((await bottle(db, ids[5] ?? ""))?.location).toBe("Rack");
      // The same again changes nothing.
      expect(await job.setBottleCount(s.ctx, { quantity: 6 })).toMatchObject(
        counts(six).done === 6 ? { bottlesDone: 6 } : {},
      );
      const one = await job.setBottleCount(s.ctx, { quantity: 1 });
      expect(one.bottlesTotal).toBe(1);
      expect(await job.bottleIds(s.ctx)).toEqual(first.slice(0, 1));
      expect(
        await db
          .select()
          .from(cellarItems)
          .where(eq(cellarItems.cellarId, s.to)),
      ).toHaveLength(1);
      expect(counts(await job.undo(s.ctx))).toMatchObject({ undone: 1 });
      await expect(job.setBottleCount(s.ctx, { quantity: 2 })).rejects.toThrow(
        ConflictError,
      );
    }));

  describe("one of them is already open (LB21)", () => {
    const OPEN = {
      openAt: "2026-12-01T00:00:00.000Z",
      percentageRemaining: 40,
    } as const;
    /** Each of the batch's bottles in order: open or sealed, and its level. */
    const levels = async (s: Scene, batchId: string) => {
      const ids = await (await s.job(batchId)).bottleIds(s.ctx);
      const rows = await Promise.all(ids.map((id) => bottle(s.db, id)));
      return rows.map((row) => [
        row?.openAt === null ? "sealed" : "open",
        Number(row?.percentageRemaining),
      ]);
    };
    const open = ["open", 40];
    const sealed = ["sealed", 100];

    it("opens the first alone, and those added later are sealed", () =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId } = await start(s, add(s, 3, OPEN));
        expect(await levels(s, batchId)).toEqual([open, sealed, sealed]);
        s.restart();
        const job = await s.job(batchId);
        await job.setBottleCount(s.ctx, { quantity: 5 });
        expect(await levels(s, batchId)).toEqual([
          open,
          ...Array(4).fill(sealed),
        ]);
        // Fewer takes the sealed first.
        await job.setBottleCount(s.ctx, { quantity: 1 });
        expect(await levels(s, batchId)).toEqual([open]);
        // More again, with the open one removed by hand: all sealed.
        const [first] = await job.bottleIds(s.ctx);
        await db.delete(cellarItems).where(eq(cellarItems.id, first ?? ""));
        await job.setBottleCount(s.ctx, { quantity: 2 });
        expect(await levels(s, batchId)).toEqual([sealed, sealed]);
      }));

    it("gives one bottle all it was sent, and every bottle its emptyAt", () =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const emptyAt = "2026-12-02T00:00:00.000Z";
        const one = await start(s, add(s, 1, OPEN));
        expect(await levels(s, one.batchId)).toEqual([open]);
        const two = await start(s, add(s, 2, { ...OPEN, emptyAt }));
        const ids = await (await s.job(two.batchId)).bottleIds(s.ctx);
        for (const id of ids) {
          expect((await bottle(db, id))?.emptyAt).toEqual(new Date(emptyAt));
        }
      }));

    it.each(["before", "after"] as const)(
      "keeps to it on a page run again, killed %s the bottles went in",
      (when) =>
        withTestDb(async (db) => {
          const s = await scene(db);
          s.fail({ method: "addMany", when });
          const { batchId } = await start(s, add(s, 3, OPEN));
          s.restart();
          await deliverAll(s, batchId);
          expect(await levels(s, batchId)).toEqual([open, sealed, sealed]);
        }),
    );

    it.each([0, 1])("keeps to it when bottle %i comes in a later run", (seq) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        s.fail({ method: "addMany", when: "before" });
        const { batchId } = await start(s, add(s, 2, OPEN));
        // The other goes in alone; this one failed and is tried again.
        await db
          .update(batchEntries)
          .set({ status: "FAILED", code: "FAILED" })
          .where(
            and(eq(batchEntries.batchId, batchId), eq(batchEntries.seq, seq)),
          );
        await deliverAll(s, batchId);
        s.restart();
        const job = await s.job(batchId);
        expect(await job.get(s.ctx)).toMatchObject({
          bottlesDone: 1,
          bottlesFailed: 1,
        });
        await job.resume(s.ctx, { retryFailed: true });
        await deliverAll(s, batchId);
        expect(await levels(s, batchId)).toEqual([open, sealed]);
      }),
    );
  });

  it("changes nothing where too few are untouched", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const { batchId } = await start(s, add(s, 3));
      const job = await s.job(batchId);
      const ids = await job.bottleIds(s.ctx);
      const cellar = await s.cellar(s.to);
      await cellar.setItemPercentage(s.ctx, ids[2] ?? "", 50);
      await logOn(db, s.me, ids[1] ?? "");
      await expect(
        job.setBottleCount(s.ctx, { quantity: 1 }),
      ).rejects.toMatchObject({ reason: "BATCH_TOUCHED" });
      expect(await job.bottleIds(s.ctx)).toEqual(ids);
      // Two can stay: the one nobody touched goes.
      await job.setBottleCount(s.ctx, { quantity: 2 });
      expect(await job.bottleIds(s.ctx)).toEqual(ids.slice(1));
    }));

  it.each(["after", "before"] as const)(
    "sent again after its answer was lost (%s the write), is right",
    (when) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const { batchId } = await start(s, add(s, 2));
        const there = () =>
          db.select().from(cellarItems).where(eq(cellarItems.cellarId, s.to));
        for (const [method, quantity] of [
          ["addMany", 5],
          ["undoMany", 3],
        ] as const) {
          s.fail({ method, when });
          const job = await s.job(batchId);
          await expect(job.setBottleCount(s.ctx, { quantity })).rejects.toThrow(
            "connection lost",
          );
          s.restart();
          const dto = await (
            await s.job(batchId)
          ).setBottleCount(s.ctx, {
            quantity,
          });
          expect(dto).toMatchObject({
            bottlesTotal: quantity,
            bottlesDone: quantity,
          });
          expect(await there()).toHaveLength(quantity);
        }
      }),
  );

  it("is for a finished add alone, and for a number a bottle count can be", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 1);
      const { batchId } = await start(s, FINISH, { ids });
      const job = await s.job(batchId);
      await expect(job.setBottleCount(s.ctx, { quantity: 2 })).rejects.toThrow(
        ConflictError,
      );
      for (const quantity of [0, 100, 1.5]) {
        await expect(job.setBottleCount(s.ctx, { quantity })).rejects.toThrow(
          ValidationError,
        );
      }
    }));

  it("adds none to a cellar that is no longer theirs", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const other = await seedUser(db);
      const shared = await seedCellar(db, other, [s.me]);
      const { batchId } = await start(
        { ...s },
        { ...add(s, 1), targetCellarId: shared },
      );
      await db.execute(
        sql`delete from public.cellar_owners where cellar_id = ${shared}::uuid`,
      );
      const job = await s.job(batchId);
      await expect(job.setBottleCount(s.ctx, { quantity: 3 })).rejects.toThrow(
        NotFoundError,
      );
      expect((await job.get(s.ctx)).bottlesTotal).toBe(1);
    }));
});

describe("whose batch, and whose bottles (B3, LB9, LB16)", () => {
  it("is its runner's alone: to anyone else it is not there", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const coOwner = await seedUser(db);
      const shared = await seedCellar(db, s.me, [coOwner]);
      const { batchId } = await start(s, {
        ...add(s, 2),
        targetCellarId: shared,
      });
      const none = randomUUID();
      const calls: Record<
        string,
        (job: BottleBatchJobActor, ctx: Ctx) => Promise<unknown>
      > = {
        get: (job, ctx) => job.get(ctx),
        cancel: (job, ctx) => job.cancel(ctx),
        resume: (job, ctx) => job.resume(ctx, { retryFailed: true }),
        undo: (job, ctx) => job.undo(ctx),
        setBottleCount: (job, ctx) => job.setBottleCount(ctx, { quantity: 1 }),
        entries: (job, ctx) => job.entries(ctx, { page: pageArgs({}) }),
        bottleIds: (job, ctx) => job.bottleIds(ctx),
      };
      for (const [name, call] of Object.entries(calls)) {
        for (const ctx of [
          userCtx(coOwner, "r"),
          userCtx(await seedUser(db), "r"),
          adminCtx(coOwner, "r"),
          anonymousCtx("r"),
        ]) {
          const theirs = await refusalOf(
            async () => call(await s.job(batchId), ctx),
            batchId,
          );
          const absent = await refusalOf(
            async () => call(await s.job(none), ctx),
            none,
          );
          expect([name, theirs]).toEqual([name, absent]);
        }
      }
      for (const method of ["start", "collect"] as const) {
        await expect(
          (await s.job(batchId))[method](userCtx(coOwner, "r"), {
            payload: { ...add(s, 2), targetCellarId: shared },
            call: { page: 0 },
          }),
        ).rejects.toThrow(NotFoundError);
        await expect(
          (await s.job(none))[method](anonymousCtx("r"), {
            payload: add(s, 1),
            call: { page: 0 },
          }),
        ).rejects.toThrow(ForbiddenError);
      }
      expect((await (await s.job(batchId)).get(s.ctx)).bottlesDone).toBe(2);
    }));

  it("touches no bottle that is not theirs, and says so as for one not there", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const other = await seedUser(db);
      await db.execute(sql`
        insert into public.friends (user_id, friend_id)
        values (${other}::uuid, ${s.me}::uuid)
      `);
      const theirs = await seedCellar(db, other);
      const ids = await seedBottles(db, theirs, other, s.wine, 1);
      const before = await stateOf(db, ids);
      const asked = [...ids, randomUUID()];
      for (const payload of [FINISH, PUT_BACK, moveTo(s.to)]) {
        const { batchId, dto } = await start(s, payload, { ids: asked });
        expect(counts(dto)).toMatchObject({ status: "COMPLETED", failed: 2 });
        expect(new Set(Object.values(await codesOf(s, batchId)))).toEqual(
          new Set(["FAILED/NOT_FOUND"]),
        );
        expect(dto.undoableUntil).toBeNull();
      }
      expect(await stateOf(db, ids)).toEqual(before);
      const mine = await seedBottles(db, s.from, s.me, s.wine, 1);
      await expect(start(s, moveTo(theirs), { ids: mine })).rejects.toThrow(
        NotFoundError,
      );
      await expect(
        start(s, { ...add(s, 1), targetCellarId: theirs }),
      ).rejects.toThrow(NotFoundError);
    }));

  it("stops at a co-owner removed while it runs, and at their Undo", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const owner = await seedUser(db);
      const shared = await seedCellar(db, owner, [s.me]);
      const ids = await seedBottles(db, shared, owner, s.wine, 150);
      const { batchId } = await start(s, FINISH, { ids });
      await db.execute(
        sql`delete from public.cellar_owners where cellar_id = ${shared}::uuid`,
      );
      await deliverAll(s, batchId);
      const job = await s.job(batchId);
      expect(counts(await job.get(s.ctx))).toMatchObject({
        status: "COMPLETED",
        done: 100,
        failed: 50,
      });
      const undone = await job.undo(s.ctx);
      expect(counts(undone)).toMatchObject({ undone: 0, stayed: 100 });
      expect(new Set(Object.values(await codesOf(s, batchId)))).toEqual(
        new Set(["STAYED/NOT_FOUND", "FAILED/NOT_FOUND"]),
      );
    }));

  it("moves only into a cellar that is theirs when the page runs", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const owner = await seedUser(db);
      const shared = await seedCellar(db, owner, [s.me]);
      const ids = await seedBottles(db, s.from, s.me, s.wine, 2);
      s.fail({ method: "moveMany", when: "before" });
      const { batchId } = await start(s, moveTo(shared), { ids });
      await db.execute(
        sql`delete from public.cellar_owners where cellar_id = ${shared}::uuid`,
      );
      await deliverAll(s, batchId);
      expect(counts(await (await s.job(batchId)).get(s.ctx))).toMatchObject({
        done: 0,
        failed: 2,
      });
      expect((await bottle(db, ids[0] ?? ""))?.cellarId).toBe(s.from);
    }));
});

const entry = (
  rest: Partial<NewBatchEntry> & Pick<NewBatchEntry, "kind">,
): NewBatchEntry => ({
  subjectId: null,
  fromCellarId: null,
  toCellarId: null,
  bottles: 0,
  bottleIds: [],
  input: null,
  ...rest,
});

describe("with any handler", () => {
  it("stores what each page answers, asks again for the rest, and undoes newest first", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const wine = s.wine;
      const [made, draftId] = [randomUUID(), randomUUID()];
      fake.open.mockResolvedValue(
        [0, 1, 2].map((rowIndex) =>
          entry({
            kind: "ROW",
            toCellarId: s.to,
            bottles: 2,
            input: { rowIndex, name: null },
          }),
        ),
      );
      fake.pageSize.mockReturnValue(2);
      const seen: unknown[] = [];
      fake.runPage.mockImplementation(
        async (_deps: unknown, run: BatchRun, page: StoredBatchEntry[]) => {
          seen.push([
            run.ctx.kind,
            page.map(({ seq, before }) => [seq, before]),
          ]);
          await run.saveBefore(
            page.map(({ seq }) => ({ seq, before: { seq } })),
          );
          // Kept: one that has a `before` keeps it.
          await run.saveBefore(
            page.map(({ seq }) => ({ seq, before: "later" })),
          );
          const [first] = page;
          return [
            first?.seq === 0
              ? {
                  seq: 0,
                  status: "DONE",
                  code: null,
                  bottleIds: [made],
                  bottles: 1,
                  created: wine,
                  afterStamp: "2026-01-02 03:04:05.678901+00",
                }
              : first?.seq === 1
                ? {
                    seq: 1,
                    status: "DONE",
                    code: null,
                    subjectId: draftId,
                    bottles: 0,
                    toCellarId: null,
                  }
                : { seq: 2, status: "FAILED", code: "UNKNOWN_STYLE" },
          ];
        },
      );
      const { batchId, dto } = await start(
        s,
        { action: "IMPORT", targetCellarId: s.to },
        { rows: [] },
      );
      expect(dto).toMatchObject({ status: "RUNNING", drinksDone: 1 });
      await deliverAll(s, batchId);
      expect(seen).toEqual([
        [
          "user",
          [
            [0, null],
            [1, null],
          ],
        ],
        [
          "system",
          [
            [1, { seq: 1 }],
            [2, null],
          ],
        ],
        ["system", [[2, { seq: 2 }]]],
      ]);
      const job = await s.job(batchId);
      expect(await job.get(s.ctx)).toMatchObject({
        status: "COMPLETED",
        drinksTotal: 3,
        drinksDone: 2,
        draftsMade: 1,
        bottlesTotal: 3,
        bottlesDone: 1,
        bottlesFailed: 2,
        cellars: [{ cellarId: s.to, bottles: 1 }],
      });
      expect(await job.bottleIds(s.ctx)).toEqual([made]);
      const { entries } = await job.entries(s.ctx, { page: pageArgs({}) });
      expect(entries.map(({ node }) => [node.rowIndex, node.draftId])).toEqual([
        [0, null],
        [1, draftId],
        [2, null],
      ]);

      const undoing: StoredBatchEntry[][] = [];
      fake.undoPage.mockImplementation(
        async (_deps: unknown, _run: BatchRun, page: StoredBatchEntry[]) => {
          undoing.push(page);
          return page.map(({ seq }) => ({ seq, status: "UNDONE", code: null }));
        },
      );
      expect((await job.undo(s.ctx)).status).toBe("UNDONE");
      expect(undoing).toHaveLength(1);
      expect(undoing[0]?.map(({ seq }) => seq)).toEqual([1, 0]);
      expect(undoing[0]?.[1]).toMatchObject({
        created: wine,
        before: { seq: 0 },
        bottleIds: [made],
        afterStamp: "2026-01-02 03:04:05.678901+00",
      });
    }));

  it("does not go round on a page that answers for nothing", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      fake.open.mockResolvedValue([entry({ kind: "ROW" })]);
      fake.pageSize.mockReturnValue(1);
      fake.runPage.mockResolvedValue([]);
      const { batchId } = await start(
        s,
        { action: "IMPORT", targetCellarId: s.to },
        { rows: [] },
      );
      await expect(deliverOne(s, batchId)).rejects.toThrow("for no entry");
      expect(await pendingRows(db, batchId)).toHaveLength(1);
    }));

  it("stores nothing of a call its handler refuses", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      fake.open.mockRejectedValue(new ConflictError("other", "READY_CHANGED"));
      const batchId = randomUUID();
      await expect(
        start(
          s,
          { action: "IMPORT", targetCellarId: s.to },
          { rows: [] },
          batchId,
        ),
      ).rejects.toMatchObject({ reason: "READY_CHANGED" });
      expect(await db.select().from(jobs).where(eq(jobs.id, batchId))).toEqual(
        [],
      );
    }));

  it("changes the number of a one-draft landing, with the draft's own fields", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const draftId = randomUUID();
      const ids = [randomUUID(), randomUUID()];
      const oneDraft = {
        action: "CONFIRM_DRAFTS",
        only: [draftId],
        except: null,
        expectedDrinks: 1,
        expectedBottles: 2,
      } as const;
      fake.open.mockResolvedValue([
        entry({
          kind: "DRAFT",
          subjectId: draftId,
          toCellarId: s.to,
          bottles: 2,
          bottleIds: ids,
        }),
      ]);
      fake.pageSize.mockReturnValue(1);
      fake.runPage.mockImplementation(
        async (_deps: unknown, run: BatchRun, page: StoredBatchEntry[]) => {
          await (
            await s.cellar(s.to)
          ).addMany(run.ctx, {
            batchId: run.batchId,
            actorUserId: run.actorUserId,
            bottles: ids.map((cellarItemId) => ({
              cellarItemId,
              item: s.wine,
              location: "Rack",
            })),
          });
          return page.map(({ seq }) => ({ seq, status: "DONE", code: null }));
        },
      );
      fake.claim.mockReturnValue({
        claimed: {
          item: s.wine,
          cellarId: s.to,
          bottle: { location: "Rack" },
          bottleIds: ids,
        },
      });
      const { batchId } = await start(s, oneDraft);
      const job = await s.job(batchId);
      const four = await job.setBottleCount(s.ctx, { quantity: 4 });
      expect(four).toMatchObject({ bottlesDone: 4, drinksDone: 1 });
      expect(fake.claim).toHaveBeenCalledWith({ batchId, actorUserId: s.me });
      const now = await job.bottleIds(s.ctx);
      expect(now.slice(0, 2)).toEqual(ids);
      expect(await bottle(db, now[3] ?? "")).toMatchObject({
        location: "Rack",
        batchId,
      });
      const one = await job.setBottleCount(s.ctx, { quantity: 1 });
      expect(one.bottlesDone).toBe(1);
      expect(await job.bottleIds(s.ctx)).toEqual([ids[0]]);
      // Two drafts have no one number.
      const many = await start(s, {
        ...oneDraft,
        only: null,
      });
      await db.insert(batchEntries).values({
        batchId: many.batchId,
        seq: 1,
        kind: "DRAFT",
        status: "DONE",
      });
      await expect(
        (await s.job(many.batchId)).setBottleCount(s.ctx, { quantity: 1 }),
      ).rejects.toThrow(ConflictError);
    }));
});

describe("reading and keeping", () => {
  it("pages its entries, all or by status", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const live = await seedBottles(db, s.from, s.me, s.wine, 3);
      const over = await seedBottles(db, s.from, s.me, s.wine, 2, {
        level: 0,
        emptyAt: "2026-01-01T00:00:00Z",
      });
      const { batchId } = await start(s, FINISH, { ids: [...live, ...over] });
      const job = await s.job(batchId);
      const first = await job.entries(s.ctx, { page: pageArgs({ first: 2 }) });
      expect(first).toMatchObject({ hasNextPage: true, totalCount: 5 });
      const rest = await job.entries(s.ctx, {
        page: pageArgs({ first: 9, after: first.entries[1]?.cursor ?? null }),
      });
      expect(
        [...first.entries, ...rest.entries].map(
          ({ node }) => node.cellarItemId,
        ),
      ).toEqual([...live, ...over]);
      const skipped = await job.entries(s.ctx, {
        page: pageArgs({}),
        status: ["SKIPPED"],
      });
      expect(skipped.totalCount).toBe(2);
      expect(skipped.entries[0]?.node).toEqual({
        seq: 3,
        status: "SKIPPED",
        code: "ALREADY_THERE",
        cellarItemId: over[0],
        draftId: null,
        rowIndex: null,
        bottles: 1,
      });
      await expect(
        job.entries(s.ctx, { page: pageArgs({ after: "offset:1" }) }),
      ).rejects.toThrow(ValidationError);
    }));

  it("a new batch deletes its runner's batches of over a week ago (B20)", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const other = await seedUser(db);
      const old = (await start(s, add(s, 1))).batchId;
      const recent = (await start(s, add(s, 1))).batchId;
      const theirCellar = await seedCellar(db, other);
      const theirs = (
        await start(
          { ...s, ctx: userCtx(other, "r") },
          { ...add(s, 1), targetCellarId: theirCellar },
        )
      ).batchId;
      await db
        .update(jobs)
        .set({
          createdAt: new Date(
            Date.now() - (BATCH_KEEP_DAYS * 24 + 1) * 3_600_000,
          ),
        })
        .where(inArray(jobs.id, [old, theirs]));
      await start(s, add(s, 1));
      const left = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(inArray(jobs.id, [old, recent, theirs]));
      expect(new Set(left.map(({ id }) => id))).toEqual(
        new Set([recent, theirs]),
      );
      expect(
        await db
          .select()
          .from(batchEntries)
          .where(eq(batchEntries.batchId, old)),
      ).toEqual([]);
    }));

  it("lets only one batch of new drinks run at a time (B18)", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      await db.insert(jobs).values({
        kind: "bottle-batch",
        status: "running",
        createdBy: s.me,
        payload: { action: "IMPORT", targetCellarId: s.to },
        cursor: { batch: 0, value: { phase: "RUN" } },
      });
      await expect(
        start(s, { action: "IMPORT", targetCellarId: s.to }, { rows: [] }),
      ).rejects.toMatchObject({ reason: "BATCH_RUNNING" });
      // Bottles never wait.
      expect((await start(s, add(s, 1))).dto.status).toBe("COMPLETED");
      // Nor does one draft by name (R-402).
      const draftId = randomUUID();
      fake.open.mockResolvedValue([
        entry({ kind: "DRAFT", subjectId: draftId }),
      ]);
      fake.pageSize.mockReturnValue(1);
      fake.runPage.mockResolvedValue([
        { seq: 0, status: "SKIPPED", code: "ALREADY_THERE" },
      ]);
      const oneDraft = {
        action: "CONFIRM_DRAFTS",
        only: [draftId],
        except: null,
        expectedDrinks: 1,
        expectedBottles: 0,
      } as const;
      // R-404: what went another way is none of this one's drinks.
      expect((await start(s, oneDraft)).dto).toMatchObject({
        status: "COMPLETED",
        drinksTotal: 0,
        drinksDone: 0,
      });
      await expect(start(s, { ...oneDraft, only: null })).rejects.toMatchObject(
        { reason: "BATCH_RUNNING" },
      );
    }));

  it("doesn't hold the others up with one draft by name (R-402)", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      await db.insert(jobs).values({
        kind: "bottle-batch",
        status: "running",
        createdBy: s.me,
        payload: {
          action: "CONFIRM_DRAFTS",
          only: [randomUUID()],
          except: null,
          expectedDrinks: 1,
          expectedBottles: 1,
        },
        cursor: { batch: 0, value: { phase: "RUN" } },
      });
      fake.open.mockResolvedValue([entry({ kind: "ROW" })]);
      fake.pageSize.mockReturnValue(1);
      fake.runPage.mockResolvedValue([{ seq: 0, status: "DONE", code: null }]);
      const { dto } = await start(
        s,
        { action: "IMPORT", targetCellarId: s.to },
        { rows: [] },
      );
      expect(dto.status).toBe("COMPLETED");
    }));
});
