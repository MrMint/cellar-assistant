/**
 * Batches of drafts against real rows: the job, the handler and the actors it
 * calls as they run in production, in one transaction. Most cases drive the
 * handler a page at a time; the last ones go through `BottleBatchJobActor`.
 */
import { randomUUID } from "node:crypto";
import {
  BATCH_FOLLOW_UP_DELAY_MS,
  type BatchCall,
  type BatchEntryResult,
  type BatchJson,
  type BatchPayloadOf,
  type BatchRun,
  type BottleBatchInput,
  CheckInActorDescriptor,
  ConflictError,
  type Ctx,
  type DraftsPayload,
  draftBatchIds,
  draftFinishBatchId,
  type ImportBottleRow,
  ItemActorDescriptor,
  ItemOnboardingActorDescriptor,
  type ItemRef,
  itemActorId,
  type StoredBatchEntry,
  systemCtx,
  userCtx,
} from "@cellar-assistant/contracts";
import { draftNeedOf } from "@cellar-assistant/contracts/draft-needs";
import {
  batchEntries,
  beers,
  cellarItems,
  checkIns,
  itemImage,
  itemOnboardings,
  jobs,
  outbox,
  wines,
} from "@cellar-assistant/db";
import { and, eq, type SQL, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import { BarcodeActor } from "../../actors/barcode-actor.ts";
import { BottleBatchJobActor } from "../../actors/bottle-batch-job-actor.ts";
import { CellarActor } from "../../actors/cellar-actor.ts";
import { CheckInActor } from "../../actors/check-in-actor.ts";
import { FlavourProfileActor } from "../../actors/flavour-profile-actor.ts";
import { ItemActor } from "../../actors/item-actor.ts";
import {
  ItemOnboardingActor,
  onboardingRowToDto,
} from "../../actors/item-onboarding-actor.ts";
import { UserActor } from "../../actors/user-actor.ts";
import { importDraftId } from "../cellar-import.ts";
import type { DbOrTx } from "../db.ts";
import { forwardCtx } from "../delivery.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  stampByTheClock,
  testDelivery,
  withTestDb,
} from "../testing.ts";
import {
  draftPageSize,
  openDraftCall,
  runDraftPage,
  undoDraftPage,
} from "./drafts.ts";
import type { BatchDeps } from "./index.ts";

await resolveTestDatabase();
afterAll(closeTestDb);

/* -------------------------------------------------------------------------- */
/* The world                                                                   */
/* -------------------------------------------------------------------------- */

const client = new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

/** A stamp moves with every write here, as it does in production. */
const withDb = (fn: (db: DbOrTx) => Promise<void>): Promise<void> =>
  withTestDb(async (db) => {
    await stampByTheClock(db);
    await db.execute(sql`
      insert into public.wine_style (value) values ('RED'), ('WHITE')
      on conflict do nothing
    `);
    await fn(db);
  });

/** Where a page dies: just before a method runs, or just after it did. */
type Death = { readonly at: "before" | "after"; readonly method: string };

const depsOf = (db: DbOrTx, death: Death | null = null) => {
  const calls: string[] = [];
  let live = death;
  const instance = (type: string, id: string): Promise<object> => {
    if (type === "CellarActor") {
      return activate(createActor(CellarActor, id, db));
    }
    if (type === "ItemActor") {
      return activate(
        new ItemActor(
          client,
          new ActorId(id),
          db,
          async (_ctx, fileId) => {
            const { rows } = await db.execute<{ verified: string | null }>(sql`
              select verified_at::text as verified from public.files
              where id = ${fileId}`);
            return { id: fileId, verifiedAt: rows[0]?.verified ?? null };
          },
          undefined,
          undefined,
          undefined,
          () => Promise.resolve(),
        ),
      );
    }
    if (type === "BarcodeActor") {
      return activate(createActor(BarcodeActor, id, db));
    }
    if (type === "CheckInActor") {
      return activate(createActor(CheckInActor, id, db));
    }
    return activate(
      new ItemOnboardingActor(
        client,
        new ActorId(id),
        db,
        () => Promise.reject(new Error("no reader")),
        (_ctx, code) => Promise.resolve({ code }),
        async (_ctx, name) => {
          const found = await db.execute<{ id: string }>(sql`
            select id from public.brands where name = ${name}`);
          if (found.rows[0] !== undefined) return found.rows[0];
          const made = await db.execute<{ id: string }>(sql`
            insert into public.brands (name) values (${name}) returning id`);
          return { id: made.rows[0]?.id ?? "" };
        },
      ),
    );
  };
  const die = (at: Death["at"], method: string): void => {
    if (live?.at !== at || live.method !== method) return;
    live = null;
    throw new Error(`the host died ${at} ${method}`);
  };
  const wire = <T>(value: T): T =>
    value === undefined ? value : JSON.parse(JSON.stringify(value));
  const actors =
    (ctx: Ctx) =>
    ({ actorType }: { readonly actorType: string }, id: string) =>
      new Proxy(
        {},
        {
          get: (_target, method: string) => async (arg: unknown) => {
            die("before", method);
            calls.push(method);
            const actor = await instance(actorType, id);
            const run = Reflect.get(actor, method) as (
              ...args: unknown[]
            ) => Promise<unknown>;
            const result = wire(
              await run.call(actor, forwardCtx(ctx), wire(arg)),
            );
            die("after", method);
            return result;
          },
        },
      );
  return { deps: { db, actors } as unknown as BatchDeps, calls };
};

const runOf = <P extends DraftsPayload>(
  actorUserId: string,
  payload: P,
  saved: Map<number, BatchJson> = new Map(),
): BatchRun<P> => ({
  // As the job runs a first page: with the person's own.
  ctx: userCtx(actorUserId, "batch"),
  batchId: randomUUID(),
  actorUserId,
  payload,
  saveBefore: async (entries) => {
    for (const { seq, before } of entries) {
      if (!saved.has(seq)) saved.set(seq, before);
    }
  },
});

const confirmAll = (
  expectedDrinks: number,
  expectedBottles: number,
  rest: Partial<BatchPayloadOf<"CONFIRM_DRAFTS">> = {},
): BatchPayloadOf<"CONFIRM_DRAFTS"> => ({
  action: "CONFIRM_DRAFTS",
  only: null,
  except: null,
  expectedDrinks,
  expectedBottles,
  ...rest,
});

const open = async (
  deps: BatchDeps,
  run: BatchRun<DraftsPayload>,
  call: BatchCall = { page: 0 },
): Promise<StoredBatchEntry[]> =>
  (await openDraftCall(deps, run, call)).map((entry, seq) => ({
    ...entry,
    seq,
    status: "PENDING",
    code: null,
    before: null,
    afterStamp: null,
    created: null,
  }));

/** The entries as the job would hold them once `results` are stored. */
const stored = (
  entries: readonly StoredBatchEntry[],
  results: readonly BatchEntryResult[],
  saved: ReadonlyMap<number, BatchJson> = new Map(),
): StoredBatchEntry[] =>
  entries.map((entry) => {
    const { bottleIds, bottles, created, afterStamp, ...result } =
      results.find(({ seq }) => seq === entry.seq) ?? {};
    return {
      ...entry,
      ...(result as object),
      bottles: bottles ?? entry.bottles,
      bottleIds: bottleIds ?? entry.bottleIds,
      created: created ?? entry.created,
      afterStamp: afterStamp ?? entry.afterStamp,
      before: saved.get(entry.seq) ?? entry.before,
    };
  });

const seedCellar = async (db: DbOrTx, userId: string): Promise<string> => {
  const { rows } = await db.execute<{ id: string }>(sql`
    insert into public.cellars (name, created_by_id, privacy)
    values ('Cellar', ${userId}, 'PRIVATE') returning id
  `);
  return rows[0]?.id ?? "";
};

type DraftRow = typeof itemOnboardings.$inferInsert;
const seedDraft = async (
  db: DbOrTx,
  userId: string,
  overrides: Partial<DraftRow> = {},
): Promise<string> => {
  const id = randomUUID();
  await db.insert(itemOnboardings).values({
    id,
    userId,
    itemType: "WINE",
    status: "NEEDS_DETAILS",
    source: "import",
    vintageAnswer: "VINTAGE",
    draftFields: {
      name: `Draft ${id}`,
      brandName: `Maker ${id}`,
      attributes: { vintage: "2019-01-01", style: "RED" },
    },
    displayName: `Draft ${id}`,
    ...overrides,
  });
  return id;
};

const draftRow = async (db: DbOrTx, id: string) => {
  const [row] = await db
    .select()
    .from(itemOnboardings)
    .where(eq(itemOnboardings.id, id));
  if (row === undefined) throw new Error("no draft");
  return row;
};
/** What a draft is, less what every write or undone finish moves. */
const asItWas = async (db: DbOrTx, id: string) => {
  const { updatedAt, reopenCount, defaults, batchId, ...row } = await draftRow(
    db,
    id,
  );
  return row;
};
const winesOf = (db: DbOrTx, userId: string) =>
  db.select().from(wines).where(eq(wines.createdById, userId));
const bottlesIn = (db: DbOrTx, cellarId: string) =>
  db.select().from(cellarItems).where(eq(cellarItems.cellarId, cellarId));

/** A whole batch in one page, stored. */
const batchOf = async (
  db: DbOrTx,
  userId: string,
  drinks: number,
  bottles: number,
) => {
  const { deps } = depsOf(db);
  const run = runOf(userId, confirmAll(drinks, bottles));
  const entries = await open(deps, run);
  const results = await runDraftPage(deps, run, entries);
  return { deps, run, results, entries: stored(entries, results) };
};
/** The job over the same actors, each call to a new instance, as if restarted. */
const jobWorld = (db: DbOrTx) => {
  let deps = depsOf(db).deps;
  const job = (batchId: string): Promise<BottleBatchJobActor> =>
    activate(
      new BottleBatchJobActor(client, new ActorId(batchId), db, ((ctx: Ctx) =>
        deps.actors(ctx)) as BatchDeps["actors"]),
    );
  /** Delivers one waiting page as the outbox does. False: none was waiting. */
  const deliver = async (batchId: string): Promise<boolean> => {
    const [row] = await db
      .select({ id: outbox.id, payload: outbox.payload })
      .from(outbox)
      .where(
        and(
          eq(outbox.targetId, batchId),
          eq(outbox.method, "runBatch"),
          eq(outbox.status, "pending"),
        ),
      )
      .orderBy(outbox.seq)
      .limit(1);
    if (row === undefined) return false;
    await (
      await job(batchId)
    ).runBatch(testDelivery(row.id), row.payload as { readonly batch: number });
    await db
      .update(outbox)
      .set({ status: "delivered" })
      .where(eq(outbox.id, row.id));
    return true;
  };
  return {
    job,
    deliver,
    deliverAll: async (batchId: string): Promise<void> => {
      while (await deliver(batchId));
    },
    /** The next call of that method dies. */
    die: (death: Death): void => {
      deps = depsOf(db, death).deps;
    },
  };
};
type JobWorld = ReturnType<typeof jobWorld>;

/** Starts a batch, or undoes one, and sees it through. */
const through = async (
  w: JobWorld,
  ctx: Ctx,
  batchId: string,
  input?: BottleBatchInput,
) => {
  const job = await w.job(batchId);
  await (input === undefined ? job.undo(ctx) : job.start(ctx, input));
  await w.deliverAll(batchId);
  return (await w.job(batchId)).get(ctx);
};

const newestFirst = <T>(entries: readonly T[]): T[] => [...entries].reverse();

/* -------------------------------------------------------------------------- */

describe("undone after a later batch over their bottles was (R-332)", () => {
  /** Two drinks: one of three bottles, one of one. */
  const ACTIONS = {
    CONFIRM_DRAFTS: async (db: DbOrTx, me: string, cellarId: string) => {
      await seedDraft(db, me, { cellarId, quantity: 3 });
      await seedDraft(db, me, { cellarId, quantity: 1 });
      return { payload: confirmAll(2, 4), call: { page: 0 } };
    },
    IMPORT: async (db: DbOrTx, me: string, cellarId: string) => ({
      payload: importInto(cellarId),
      call: {
        page: 0,
        rows: [
          { ...READY, quantity: 3 },
          {
            rowIndex: 1,
            itemType: "BEER",
            itemId: await seedBeer(db, me),
            name: "B",
            quantity: 1,
          },
        ],
      },
    }),
  } satisfies Record<
    string,
    (db: DbOrTx, me: string, cellarId: string) => Promise<BottleBatchInput>
  >;

  const scene = async (db: DbOrTx, action: keyof typeof ACTIONS) => {
    const me = await seedUser(db);
    const ctx = userCtx(me, "r");
    const cellarId = await seedCellar(db, me);
    const w = jobWorld(db);
    const first = randomUUID();
    const input = await ACTIONS[action](db, me, cellarId);
    expect(await through(w, ctx, first, input)).toMatchObject({
      bottlesDone: 4,
    });
    const ids = (await bottlesIn(db, cellarId)).map(({ id }) => id);
    const finish = async () => {
      const later = randomUUID();
      const payload = { action: "FINISH" } as const;
      await through(w, ctx, later, { payload, call: { page: 0, ids } });
      return later;
    };
    return { me, ctx, cellarId, w, first, ids, finish };
  };

  it.each(["CONFIRM_DRAFTS", "IMPORT"] as const)("%s", (action) =>
    withDb(async (db) => {
      const { me, ctx, cellarId, w, first, finish } = await scene(db, action);
      const later = await finish();
      const early = await through(w, ctx, first);
      expect(early).toMatchObject({
        status: "UNDONE",
        bottlesUndone: 0,
        bottlesStayed: 4,
        undoableUntil: null,
      });
      expect(await through(w, ctx, later)).toMatchObject({ bottlesUndone: 4 });
      expect(
        (await (await w.job(first)).get(ctx)).undoableUntil,
      ).not.toBeNull();
      expect(await through(w, ctx, first)).toMatchObject({
        bottlesUndone: 4,
        bottlesStayed: 0,
        undoableUntil: null,
      });
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await winesOf(db, me)).toEqual([]);
    }),
  );

  it.each(["CONFIRM_DRAFTS", "IMPORT"] as const)(
    "%s goes bottle by bottle, and a later Undo takes only what came back (R-460)",
    (action) =>
      withDb(async (db) => {
        const { me, ctx, cellarId, w, first } = await scene(db, action);
        const bottles = await bottlesIn(db, cellarId);
        const three = bottles.filter(
          ({ wineId, beerId }) =>
            bottles.filter(
              (each) => each.wineId === wineId && each.beerId === beerId,
            ).length === 3,
        );
        const [opened, finished] = three.map(({ id }) => id);
        await (
          await activate(createActor(CellarActor, cellarId, db))
        ).openItem(ctx, opened ?? "");
        const later = randomUUID();
        await through(w, ctx, later, {
          payload: { action: "FINISH" },
          call: { page: 0, ids: [finished ?? ""] },
        });
        const left = async () =>
          (await bottlesIn(db, cellarId)).map(({ id }) => id).sort();

        const undone = {
          status: "UNDONE",
          bottlesTotal: 4,
          bottlesUndone: 2,
          bottlesStayed: 2,
          drinksTotal: 2,
          draftsStayed: 0,
          undoableUntil: null,
        };
        expect(await through(w, ctx, first)).toMatchObject(undone);
        expect(await left()).toEqual([opened, finished].sort());
        // Again: nothing more.
        expect(await through(w, ctx, first)).toMatchObject(undone);
        expect(await left()).toEqual([opened, finished].sort());

        // Its later batch undone, the finished one is this one's again.
        await through(w, ctx, later);
        expect(await through(w, ctx, first)).toMatchObject({
          ...undone,
          bottlesUndone: 3,
          bottlesStayed: 1,
        });
        expect(await left()).toEqual([opened]);
        expect(await winesOf(db, me)).toHaveLength(1);
      }),
  );

  it("counts the same when a page of it died before it was stored (R-460)", () =>
    withDb(async (db) => {
      const { ctx, cellarId, w, first } = await scene(db, "IMPORT");
      const [opened] = (await bottlesIn(db, cellarId)).filter(
        ({ wineId }) => wineId !== null,
      );
      await (
        await activate(createActor(CellarActor, cellarId, db))
      ).openItem(ctx, opened?.id ?? "");
      w.die({ at: "after", method: "undoMany" });
      expect(await through(w, ctx, first)).toMatchObject({
        status: "UNDONE",
        bottlesTotal: 4,
        bottlesUndone: 3,
        bottlesStayed: 1,
      });
      expect(await bottlesIn(db, cellarId)).toHaveLength(1);
    }));

  it("takes the bottles of a draft that was opened again by hand (R-460)", () =>
    withDb(async (db) => {
      const { ctx, cellarId, w, first } = await scene(db, "IMPORT");
      const [draft] = await db
        .select()
        .from(itemOnboardings)
        .where(eq(itemOnboardings.batchId, first));
      await (
        await activate(createActor(ItemOnboardingActor, draft?.id ?? "", db))
      ).reopenDraft(ctx);
      expect(await through(w, ctx, first)).toMatchObject({
        bottlesTotal: 4,
        bottlesUndone: 4,
        bottlesStayed: 0,
        draftsStayed: 1,
      });
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect((await draftRow(db, draft?.id ?? "")).status).toBe(
        "NEEDS_DETAILS",
      );
    }));

  it.each(["CONFIRM_DRAFTS", "IMPORT"] as const)(
    "%s keeps a drink with a bottle that was logged or edited before the later one",
    (action) =>
      withDb(async (db) => {
        const { me, ctx, cellarId, w, first, ids, finish } = await scene(
          db,
          action,
        );
        const bottles = await bottlesIn(db, cellarId);
        // One of the three is logged, which leaves its own row alone.
        const [logged] = bottles.filter(
          ({ wineId, beerId }) =>
            bottles.filter(
              (each) => each.wineId === wineId && each.beerId === beerId,
            ).length === 3,
        );
        const lone = bottles.find(
          ({ wineId, beerId }) =>
            wineId !== logged?.wineId || beerId !== logged?.beerId,
        );
        await db.execute(sql`
          insert into public.check_ins (user_id, created_by_id, group_id, wine_id, cellar_item_id, updated_at)
          select ${me}, ${me}, gen_random_uuid(), wine_id, id, clock_timestamp()
          from public.cellar_items where id = ${logged?.id}`);
        await (
          await activate(createActor(CellarActor, cellarId, db))
        ).updateItem(ctx, lone?.id ?? "", { location: null });
        await through(w, ctx, await finish());
        const kept = await through(w, ctx, first);
        expect(kept).toMatchObject({
          status: "UNDONE",
          bottlesUndone: 2,
          bottlesStayed: 2,
          undoableUntil: null,
        });
        expect(ids).toHaveLength(4);
        expect((await bottlesIn(db, cellarId)).map(({ id }) => id)).toEqual(
          expect.arrayContaining([logged?.id, lone?.id]),
        );
        expect(await bottlesIn(db, cellarId)).toHaveLength(2);
      }),
  );
});

describe("drafts set twice, both taken back (R-341)", () => {
  const set = (w: JobWorld, ctx: Ctx, ids: string[], vintage: number) => {
    const batchId = randomUUID();
    return through(w, ctx, batchId, {
      payload: { action: "SET_DRAFTS", pick: { year: { vintage } } },
      call: { page: 0, ids },
    }).then(() => batchId);
  };
  const yearOf = async (db: DbOrTx, id: string) =>
    (
      (await draftRow(db, id)).draftFields as {
        attributes: { vintage?: string };
      }
    ).attributes.vintage?.slice(0, 4);
  const undoableUntil = async (w: JobWorld, ctx: Ctx, batchId: string) =>
    (await (await w.job(batchId)).get(ctx)).undoableUntil;

  it("goes back a step at a time, the newest first", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const id = await seedDraft(db, me);
      const before = await asItWas(db, id);
      const w = jobWorld(db);
      const a = await set(w, ctx, [id], 2015);
      const b = await set(w, ctx, [id], 2016);
      const c = await set(w, ctx, [id], 2017);
      for (const [batchId, year] of [
        [c, "2016"],
        [b, "2015"],
        [a, "2019"],
      ] as const) {
        expect(await through(w, ctx, batchId)).toMatchObject({
          drinksDone: 0,
          undoableUntil: null,
        });
        expect(await yearOf(db, id)).toBe(year);
      }
      expect(await asItWas(db, id)).toEqual(before);
    });
  });

  it("takes the first back once the second is, though it was asked first", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const id = await seedDraft(db, me);
      const w = jobWorld(db);
      const a = await set(w, ctx, [id], 2015);
      const b = await set(w, ctx, [id], 2016);
      expect(await through(w, ctx, a)).toMatchObject({ undoableUntil: null });
      expect(await yearOf(db, id)).toBe("2016");
      await through(w, ctx, b);
      expect(await undoableUntil(w, ctx, a)).not.toBeNull();
      await through(w, ctx, a);
      expect(await yearOf(db, id)).toBe("2019");
      expect(await undoableUntil(w, ctx, a)).toBeNull();
    });
  });

  it("keeps what the person wrote in between", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const id = await seedDraft(db, me);
      const w = jobWorld(db);
      const a = await set(w, ctx, [id], 2015);
      // Every write of theirs takes the mark off.
      await db
        .update(itemOnboardings)
        .set({ batchId: null, displayMaker: "Mine" })
        .where(eq(itemOnboardings.id, id));
      const b = await set(w, ctx, [id], 2016);
      await through(w, ctx, b);
      await through(w, ctx, a);
      expect(await yearOf(db, id)).toBe("2015");
      expect(await undoableUntil(w, ctx, a)).toBeNull();
      expect((await draftRow(db, id)).displayMaker).toBe("Mine");
    });
  });

  it("takes back an import whose draft was set since, and unset", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const cellarId = await seedCellar(db, me);
      const w = jobWorld(db);
      const batchId = randomUUID();
      await through(w, ctx, batchId, {
        payload: importInto(cellarId),
        call: { page: 0, rows: [{ ...READY, vintage: null }] },
      });
      const id = importDraftId(me, cellarId, batchId, READY.rowIndex);
      const b = await set(w, ctx, [id], 2016);
      await through(w, ctx, batchId);
      expect((await draftRow(db, id)).status).toBe("NEEDS_DETAILS");
      await through(w, ctx, b);
      await through(w, ctx, batchId);
      expect((await draftRow(db, id)).status).toBe("DISCARDED");
    });
  });
});

describe("CONFIRM_DRAFTS, opened", () => {
  it("takes the ready drafts, less those left out", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const a = await seedDraft(db, me, { cellarId, quantity: 6 });
      const none = await seedDraft(db, me, { noCellar: true, quantity: 3 });
      const left = await seedDraft(db, me, { cellarId });
      await seedDraft(db, me, { cellarId, vintageAnswer: "UNANSWERED" });
      await seedDraft(db, me);
      await seedDraft(db, stranger, { noCellar: true });
      const { deps } = depsOf(db);
      const entries = await open(
        deps,
        runOf(me, confirmAll(2, 6, { except: [left] })),
      );
      expect(
        entries.map(({ subjectId, bottles, toCellarId }) => [
          subjectId,
          bottles,
          toCellarId,
        ]),
      ).toEqual(
        expect.arrayContaining([
          [a, 6, cellarId],
          [none, 0, null],
        ]),
      );
      const [only] = await open(
        deps,
        runOf(me, confirmAll(1, 1, { only: [left] })),
      );
      expect(only?.subjectId).toBe(left);
    });
  });

  it("refuses another total as READY_CHANGED, a stranger's draft included", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      await seedDraft(db, me, { cellarId, quantity: 2 });
      const theirs = await seedDraft(db, stranger, { noCellar: true });
      const { deps } = depsOf(db);
      const changed = { code: "CONFLICT", reason: "READY_CHANGED" };
      for (const payload of [
        confirmAll(2, 2),
        confirmAll(1, 3),
        confirmAll(1, 0, { only: [theirs] }),
      ]) {
        await expect(open(deps, runOf(me, payload))).rejects.toMatchObject(
          changed,
        );
      }
    });
  });

  it("pages ten drinks, and no more than a page of bottles", () => {
    const entry = (bottles: number): StoredBatchEntry => ({
      seq: 0,
      kind: "DRAFT",
      subjectId: randomUUID(),
      fromCellarId: null,
      toCellarId: null,
      bottles,
      bottleIds: [],
      input: null,
      status: "PENDING",
      code: null,
      before: null,
      afterStamp: null,
      created: null,
    });
    expect(draftPageSize(Array.from({ length: 30 }, () => entry(1)))).toBe(10);
    expect(draftPageSize([entry(60), entry(40), entry(1)])).toBe(2);
    expect(draftPageSize([entry(99), entry(99)])).toBe(1);
    expect(
      draftPageSize(
        Array.from({ length: 100 }, () => ({
          ...entry(0),
          input: "SET_DRAFTS",
        })),
      ),
    ).toBe(100);
  });
});

describe("CONFIRM_DRAFTS, run", () => {
  it("makes the drink, its brand and its bottles, and holds back the models", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, { cellarId, quantity: 3 });
      const { results } = await batchOf(db, me, 1, 3);
      const [wine] = await winesOf(db, me);
      expect(wine).toMatchObject({
        name: `Draft ${id}`,
        itemOnboardingId: id,
        style: "RED",
      });
      expect(results).toEqual([
        {
          seq: 0,
          status: "DONE",
          code: null,
          toCellarId: cellarId,
          bottles: 3,
          bottleIds: expect.any(Array),
          afterStamp: expect.any(String),
          created: { type: "WINE", id: wine?.id },
        },
      ]);
      const bottles = await bottlesIn(db, cellarId);
      expect(bottles.map((bottle) => bottle.id).sort()).toEqual(
        [...(results[0]?.bottleIds ?? [])].sort(),
      );
      expect((await draftRow(db, id)).status).toBe("CONFIRMED");
      const brands = await db.execute<{ id: string }>(sql`
        select id from public.item_brands where wine_id = ${wine?.id} and is_primary`);
      expect(brands.rows).toHaveLength(1);
      // B8: two follow-ups, the brand's own among them, both held back.
      const queued = await db
        .select({
          method: outbox.method,
          held: sql<boolean>`${outbox.runAfter} >= now() + ${BATCH_FOLLOW_UP_DELAY_MS / 1000 - 1} * interval '1 second'`,
        })
        .from(outbox)
        .where(
          eq(
            outbox.targetId,
            itemActorId({ type: "WINE", id: wine?.id ?? "" }),
          ),
        );
      expect(queued.sort((a, b) => (a.method < b.method ? -1 : 1))).toEqual([
        { method: "compute", held: true },
        { method: "regenerateVector", held: true },
      ]);
    });
  });

  it("runs in the person's own turn too (LB19)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      await seedDraft(db, me, { cellarId });
      const { deps } = depsOf(db);
      const run = {
        ...runOf(me, confirmAll(1, 1)),
        ctx: userCtx(me, "batch"),
      };
      const entries = await open(deps, run);
      const results = await runDraftPage(deps, run, entries);
      expect(results[0]?.status).toBe("DONE");
      const undone = await undoDraftPage(deps, run, stored(entries, results));
      expect(undone[0]?.status).toBe("UNDONE");
      expect(await winesOf(db, me)).toEqual([]);
    });
  });

  it("puts a draft in no cellar in the catalog alone (D7)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, { noCellar: true, quantity: 4 });
      const { results } = await batchOf(db, me, 1, 0);
      expect(results[0]).toMatchObject({
        status: "DONE",
        bottles: 0,
        bottleIds: [],
        toCellarId: null,
      });
      expect(await winesOf(db, me)).toHaveLength(1);
      expect((await draftRow(db, id)).noCellar).toBe(true);
    });
  });

  it("takes No vintage as the wine's answer", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      await seedDraft(db, me, {
        noCellar: true,
        vintageAnswer: "NON_VINTAGE",
        draftFields: { name: `NV ${me}`, attributes: { style: "RED" } },
      });
      const { results } = await batchOf(db, me, 1, 0);
      expect(results[0]?.status).toBe("DONE");
      expect((await winesOf(db, me))[0]?.vintage).toBeNull();
    });
  });

  it("makes one drink of two drafts of it (D9), and undoes both", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const same = {
        cellarId,
        quantity: 2,
        draftFields: {
          name: `Twice ${me}`,
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
      };
      const a = await seedDraft(db, me, same);
      const b = await seedDraft(db, me, same);
      const { deps, run, results, entries } = await batchOf(db, me, 2, 4);
      const made = await winesOf(db, me);
      expect(made).toHaveLength(1);
      expect(results.map(({ created }) => created?.id ?? null)).toEqual([
        made[0]?.id,
        null,
      ]);
      expect(
        (await bottlesIn(db, cellarId)).map((bottle) => bottle.wineId),
      ).toEqual(Array(4).fill(made[0]?.id));
      expect(
        [(await draftRow(db, a)).status, (await draftRow(db, b)).status].sort(),
      ).toEqual(["CONFIRMED", "MATCHED"]);

      // A repeat of the page answers as it did.
      const again = await runDraftPage(deps, run, entries);
      expect(again.map(({ bottleIds }) => bottleIds)).toEqual(
        results.map(({ bottleIds }) => bottleIds),
      );
      expect(await winesOf(db, me)).toHaveLength(1);

      const undone = await undoDraftPage(deps, run, newestFirst(entries));
      expect(undone.map(({ status }) => status)).toEqual(["UNDONE", "UNDONE"]);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      for (const id of [a, b]) {
        expect((await draftRow(db, id)).status).toBe("NEEDS_DETAILS");
      }
    });
  });

  it("keeps two makers' drinks of one name apart, and one answered None of these (LB20)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const other = await seedUser(db);
      const drink = (brandName: string, rest: Partial<DraftRow> = {}) => ({
        noCellar: true,
        draftFields: {
          name: `Riserva ${me}`,
          brandName: `${brandName} ${me}`,
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
        ...rest,
      });
      await seedDraft(db, other, drink("A"));
      await batchOf(db, other, 1, 0);
      // A's again, but the person has said it is none of the catalog's; twice,
      // so the second finds the first's. And one of B's.
      const none = drink("A", { defaults: { catalogCandidates: [] } });
      await seedDraft(db, me, none);
      await seedDraft(db, me, none);
      await seedDraft(db, me, drink("B"));
      const { deps } = depsOf(db);
      const run = runOf(me, confirmAll(3, 0));
      const entries = await open(deps, run);
      // A page each, as when the job goes on after a restart.
      const results = [];
      for (const entry of entries) {
        results.push(...(await runDraftPage(deps, run, [entry])));
      }
      expect(results.map(({ status }) => status)).toEqual(
        Array(3).fill("DONE"),
      );
      expect(results.filter(({ created }) => created !== null)).toHaveLength(2);
      expect(await winesOf(db, me)).toHaveLength(2);
      const undone = await undoDraftPage(
        deps,
        run,
        newestFirst(stored(entries, results)),
      );
      expect(undone.map(({ status }) => status)).toEqual(
        Array(3).fill("UNDONE"),
      );
      expect(await winesOf(db, me)).toEqual([]);
    });
  });

  describe("a drink the person said it is not (R-468)", () => {
    const fieldsFor = (me: string) => ({
      name: `Turned down ${me}`,
      attributes: { vintage: "2019-01-01", style: "RED" },
    });
    /** Someone's drink with no maker, and `me`'s draft typed under its name. */
    const typedOver = async (db: DbOrTx) => {
      const me = await seedUser(db);
      const other = await seedUser(db);
      const draftFields = fieldsFor(me);
      await seedDraft(db, other, { noCellar: true, draftFields });
      await batchOf(db, other, 1, 0);
      const id = await seedDraft(db, me, { noCellar: true, draftFields });
      const { deps } = depsOf(db);
      const actor = deps.actors(userCtx(me, "r"))(
        ItemOnboardingActorDescriptor,
        id,
      );
      return { me, id, actor, fields: draftFields };
    };
    const answers = { confirmedFields: ["name"], vintageAnswer: "VINTAGE" };

    it("is not what a save's Add goes on, nor a later save's", async () => {
      await withDb(async (db) => {
        const { me, id, actor, fields } = await typedOver(db);
        const said = { ...fields, noneOfThese: true };
        await actor.saveDraft({ ...answers, fields: said } as never);
        // To finish saves it again and knows nothing of that.
        await actor.saveDraft({ ...answers, fields } as never);
        expect((await draftRow(db, id)).draftFields).not.toHaveProperty(
          "noneOfThese",
        );
        const { results } = await batchOf(db, me, 1, 0);
        expect(results[0]?.created).toMatchObject({ type: "WINE" });
        expect(await winesOf(db, me)).toHaveLength(1);
      });
    });

    it("is not what a check-in goes on", async () => {
      await withDb(async (db) => {
        const { me, actor, fields } = await typedOver(db);
        const claim = await actor.claimForBatch({
          batchId: randomUUID(),
          actorUserId: me,
          checkIn: {
            itemType: null,
            ...answers,
            fields: { ...fields, noneOfThese: true },
          } as never,
        });
        expect(claim).toMatchObject({ claimed: { exists: false } });
      });
    });
  });

  it("makes one drink of two drafts whose makers are spelled differently (LB22)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      for (const maker of ["Château", "Ch."]) {
        await seedDraft(db, me, {
          noCellar: true,
          draftFields: {
            name: `Riserva ${me}`,
            brandName: `${maker} ${me}`,
            attributes: { vintage: "2019-01-01", style: "RED" },
          },
        });
      }
      const { results } = await batchOf(db, me, 2, 0);
      expect(results.map(({ status }) => status)).toEqual(["DONE", "DONE"]);
      expect(results.filter(({ created }) => created !== null)).toHaveLength(1);
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });

  it("finds a drink someone else has added by now", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const other = await seedUser(db);
      const name = `Known ${me}`;
      const fields = {
        noCellar: true,
        draftFields: {
          name,
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
      };
      await seedDraft(db, other, fields);
      await batchOf(db, other, 1, 0);
      await seedDraft(db, me, fields);
      const { deps, run, results, entries } = await batchOf(db, me, 1, 0);
      expect(results[0]).toMatchObject({ status: "DONE", created: null });
      expect(await winesOf(db, me)).toEqual([]);
      await undoDraftPage(deps, run, entries);
      expect(await winesOf(db, other)).toHaveLength(1);
    });
  });

  describe("the code of a draft whose drink the catalog has (R-426, LB28)", () => {
    const code = "00036000291452";
    /** The page again, as its outbox row runs it. */
    const asSystem = (
      run: BatchRun<DraftsPayload>,
    ): BatchRun<DraftsPayload> => ({
      ...run,
      ctx: systemCtx("outbox"),
    });
    /** The drink, made by `maker`, then a draft of it with a scanned code. */
    const scannedAgain = async (
      db: DbOrTx,
      { mine, had = null }: { mine: boolean; had?: string | null },
    ) => {
      const me = await seedUser(db);
      const maker = mine ? me : await seedUser(db);
      const fields = {
        noCellar: true,
        draftFields: {
          name: `Scanned ${me}`,
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
      };
      await db.execute(sql`
        insert into public.barcodes (code) values (${code}), ('OTHER')
        on conflict do nothing`);
      await seedDraft(db, maker, fields);
      await batchOf(db, maker, 1, 0);
      await db
        .update(wines)
        .set({ barcodeCode: had })
        .where(eq(wines.createdById, maker));
      const draftId = await seedDraft(db, me, {
        ...fields,
        barcode: "036000291452",
        barcodeType: "UPC_A",
      });
      /** Once the outbox has brought the links. */
      const codeNow = async () => {
        const { deps } = depsOf(db);
        const isLink = and(
          eq(outbox.method, "setBarcode"),
          eq(outbox.status, "pending"),
        );
        for (const { targetId, payload } of await db
          .select()
          .from(outbox)
          .where(isLink)) {
          await deps
            .actors(systemCtx("outbox"))(ItemActorDescriptor, targetId as never)
            .setBarcode(payload as never);
        }
        await db.update(outbox).set({ status: "delivered" }).where(isLink);
        return (await winesOf(db, maker)).map(({ barcodeCode }) => barcodeCode);
      };
      return { me, draftId, codeNow };
    };

    it("goes on the person's own drink, and off it with Undo", async () => {
      await withDb(async (db) => {
        const { me, draftId, codeNow } = await scannedAgain(db, { mine: true });
        const was = await asItWas(db, draftId);
        const { deps, run, entries, results } = await batchOf(db, me, 1, 0);
        expect(results[0]).toMatchObject({ status: "DONE", created: null });
        expect(await codeNow()).toEqual([code]);
        await expect(undoDraftPage(deps, run, entries)).rejects.toThrow(
          "the outbox",
        );
        expect(await undoDraftPage(deps, asSystem(run), entries)).toMatchObject(
          [{ status: "UNDONE" }],
        );
        expect(await codeNow()).toEqual([null]);
        expect(await asItWas(db, draftId)).toEqual(was);
        expect((await draftRow(db, draftId)).defaults ?? {}).toEqual({});
      });
    });

    it.each([
      { at: "after", method: "claimForBatch" },
      { at: "after", method: "linkItem" },
    ] satisfies Death[])(
      "is there once a page that died $at $method ran again",
      async (death) => {
        await withDb(async (db) => {
          const { me, codeNow } = await scannedAgain(db, { mine: true });
          const { deps } = depsOf(db, death);
          const run = runOf(me, confirmAll(1, 0));
          const entries = await open(deps, run);
          await expect(runDraftPage(deps, run, entries)).rejects.toThrow(
            "died",
          );
          const results = await runDraftPage(deps, run, entries);
          expect(await codeNow()).toEqual([code]);
          await undoDraftPage(deps, asSystem(run), stored(entries, results));
          expect(await codeNow()).toEqual([null]);
        });
      },
    );

    it("goes on and off through the job itself, started by the person", async () => {
      await withDb(async (db) => {
        const { me, codeNow } = await scannedAgain(db, { mine: true });
        const w = jobWorld(db);
        const [ctx, batchId] = [userCtx(me, "r"), randomUUID()];
        const made = await through(w, ctx, batchId, {
          payload: confirmAll(1, 0),
          call: { page: 0 },
        });
        expect(made).toMatchObject({ status: "COMPLETED", drinksDone: 1 });
        expect(await codeNow()).toEqual([code]);
        expect(await through(w, ctx, batchId)).toMatchObject({
          status: "UNDONE",
        });
        expect(await codeNow()).toEqual([null]);
      });
    });

    it("whose code can't be written goes in all the same", async () => {
      await withDb(async (db) => {
        const { me, codeNow } = await scannedAgain(db, { mine: true });
        const { deps } = depsOf(db);
        const refusing = {
          ...deps,
          actors: ((ctx: Ctx) =>
            (...of: [{ actorType: string }, string]) => {
              const actor = (
                deps.actors(ctx) as never as (...a: unknown[]) => object
              )(...of);
              return of[0].actorType === "BarcodeActor"
                ? new Proxy(actor, {
                    get: (target, key) =>
                      key === "linkItem"
                        ? () => Promise.reject(new ConflictError("no such row"))
                        : Reflect.get(target, key),
                  })
                : actor;
            }) as never,
        };
        const run = runOf(me, confirmAll(1, 0));
        const entries = await open(deps, run);
        const results = await runDraftPage(refusing, run, entries);
        expect(results[0]).toMatchObject({ status: "DONE", created: null });
        expect(await codeNow()).toEqual([null]);
        const undone = await undoDraftPage(
          deps,
          asSystem(run),
          stored(entries, results),
        );
        expect(undone).toMatchObject([{ status: "UNDONE" }]);
      });
    });

    it.each([
      { mine: false, had: null },
      { mine: true, had: "OTHER" },
      { mine: true, had: code },
    ])("leaves a drink as it is: $mine, $had", async (drink) => {
      await withDb(async (db) => {
        const { me, codeNow } = await scannedAgain(db, drink);
        const { deps, run, entries, results } = await batchOf(db, me, 1, 0);
        expect(results[0]).toMatchObject({ status: "DONE", created: null });
        expect(await codeNow()).toEqual([drink.had]);
        await undoDraftPage(deps, run, entries);
        expect(await codeNow()).toEqual([drink.had]);
      });
    });
  });

  it.each([
    { at: "after", method: "claimForBatch" },
    { at: "before", method: "create" },
    { at: "after", method: "create" },
    { at: "after", method: "linkBrand" },
    { at: "before", method: "addMany" },
    { at: "after", method: "addMany" },
  ] satisfies Death[])(
    "finishes a page that died $at $method, with the same ids",
    async (death) => {
      await withDb(async (db) => {
        const me = await seedUser(db);
        const cellarId = await seedCellar(db, me);
        await seedDraft(db, me, { cellarId, quantity: 2 });
        const { deps } = depsOf(db, death);
        const run = runOf(me, confirmAll(1, 2));
        const entries = await open(deps, run);
        await expect(runDraftPage(deps, run, entries)).rejects.toThrow("died");
        const results = await runDraftPage(deps, run, entries);
        const again = await runDraftPage(deps, run, entries);
        expect(again).toEqual(results);
        const [wine, ...more] = await winesOf(db, me);
        expect(more).toEqual([]);
        expect(results[0]).toMatchObject({
          status: "DONE",
          created: { id: wine?.id },
        });
        expect(await bottlesIn(db, cellarId)).toHaveLength(2);
      });
    },
  );

  it("answers for the drafts before the one it died on", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      await seedDraft(db, me, { cellarId });
      await seedDraft(db, me, { cellarId });
      const first = depsOf(db);
      const run = runOf(me, confirmAll(2, 2));
      const entries = await open(first.deps, run);
      await runDraftPage(first.deps, run, entries.slice(0, 1));
      const { deps, calls } = depsOf(db);
      let adds = 0;
      const flaky = {
        ...deps,
        actors: ((ctx: Ctx) =>
          (descriptor: { actorType: string }, id: string) => {
            if (descriptor.actorType === "CellarActor" && ++adds === 2) {
              throw new Error("the host died");
            }
            return (deps.actors(ctx) as never as (...a: unknown[]) => object)(
              descriptor,
              id,
            );
          }) as never,
      };
      expect(
        (await runDraftPage(flaky, run, entries)).map(({ seq }) => seq),
      ).toEqual([0]);
      expect(calls).toContain("addMany");
    });
  });

  it("leaves no drink where the bottles can't go in, and the draft as it was", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const owner = await seedUser(db);
      const cellarId = await seedCellar(db, owner);
      await db.execute(sql`
        insert into public.cellar_owners (user_id, cellar_id)
        values (${me}, ${cellarId})`);
      const id = await seedDraft(db, me, { cellarId, quantity: 2 });
      const before = await asItWas(db, id);
      const { deps } = depsOf(db, { at: "before", method: "addMany" });
      const run = runOf(me, confirmAll(1, 2));
      const entries = await open(deps, run);
      await expect(runDraftPage(deps, run, entries)).rejects.toThrow("died");
      // Removed as a co-owner while the page was down.
      await db.execute(sql`
        delete from public.cellar_owners where cellar_id = ${cellarId}`);
      expect(await runDraftPage(deps, run, entries)).toEqual([
        { seq: 0, status: "FAILED", code: "NOT_FOUND" },
      ]);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await asItWas(db, id)).toEqual(before);
      // Tried again, it is refused at the claim: it needs a cellar now.
      expect(await runDraftPage(deps, run, entries)).toEqual([
        { seq: 0, status: "FAILED", code: "NOT_READY" },
      ]);
      // And once it has one, it goes in under ids of its own.
      const mine = await seedCellar(db, me);
      await db
        .update(itemOnboardings)
        .set({ cellarId: mine })
        .where(eq(itemOnboardings.id, id));
      expect((await runDraftPage(deps, run, entries))[0]?.status).toBe("DONE");
      expect(await bottlesIn(db, mine)).toHaveLength(2);
    });
  });

  it("refuses one draft and puts in the rest", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        ids.push(await seedDraft(db, me, { cellarId }));
      }
      const { deps } = depsOf(db);
      const run = runOf(me, confirmAll(4, 4));
      const entries = await open(deps, run);
      const seqOf = (id: string | undefined) =>
        entries.find(({ subjectId }) => subjectId === id)?.seq;
      const set = (id: string | undefined, values: Partial<DraftRow>) =>
        db
          .update(itemOnboardings)
          .set(values)
          .where(eq(itemOnboardings.id, id ?? ""));
      // R-404: gone since is no failure.
      await set(ids[0], { status: "DISCARDED" });
      await set(ids[1], { vintageAnswer: "UNANSWERED" });
      await set(ids[2], {
        draftFields: {
          name: "Odd",
          attributes: { vintage: "2019-01-01", style: "NOT_A_STYLE" },
        },
      });
      const results = await runDraftPage(deps, run, entries);
      const codeOf = (id: string | undefined) =>
        results.find(({ seq }) => seq === seqOf(id))?.code;
      expect(ids.map(codeOf)).toEqual([
        "NOT_FOUND",
        "NOT_READY",
        "NOT_READY",
        null,
      ]);
      expect(results.find(({ seq }) => seq === seqOf(ids[0]))?.status).toBe(
        "SKIPPED",
      );
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });
});

describe("two devices press Add at once (R-404)", () => {
  it("has nothing to do for a draft the other one put in, and fails none", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      for (let i = 0; i < 4; i += 1) await seedDraft(db, me, { cellarId });
      const { deps } = depsOf(db);
      const phone = runOf(me, confirmAll(4, 4));
      const desk = runOf(me, confirmAll(4, 4));
      const onPhone = await open(deps, phone);
      const onDesk = await open(deps, desk);
      const some = await runDraftPage(deps, phone, onPhone.slice(0, 2));
      const all = await runDraftPage(deps, desk, onDesk);
      const rest = await runDraftPage(deps, phone, onPhone.slice(2));
      const said = (results: readonly BatchEntryResult[]) =>
        results.map(({ status, code }) => `${status}/${code}`).sort();
      expect(said([...some, ...rest])).toEqual([
        "DONE/null",
        "DONE/null",
        "SKIPPED/ALREADY_THERE",
        "SKIPPED/ALREADY_THERE",
      ]);
      expect(said(all)).toEqual(said([...some, ...rest]));
      expect(await bottlesIn(db, cellarId)).toHaveLength(4);
    });
  });
});

describe("the label photo of a draft added in bulk (R-333)", () => {
  const seedLabel = async (
    db: DbOrTx,
    userId: string,
    verified = true,
  ): Promise<string> => {
    const id = randomUUID();
    await db.execute(sql`
      insert into public.files (id, bucket, key, uploaded_by, verified_at)
      values (${id}, 'b', ${id}, ${userId},
              ${verified ? sql`now()` : sql`null::timestamptz`})`);
    return id;
  };
  const photosOf = (db: DbOrTx, fileId: string) =>
    db.select().from(itemImage).where(eq(itemImage.fileId, fileId));

  it("goes on the drink and its bottles, once, and out again with Undo", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const label = await seedLabel(db, me);
      const id = await seedDraft(db, me, {
        cellarId,
        quantity: 2,
        frontLabelImageId: label,
      });
      // The page dies once the photo is on, and is run again.
      const { deps } = depsOf(db, { at: "before", method: "addMany" });
      const run = runOf(me, confirmAll(1, 2));
      const entries = await open(deps, run);
      await expect(runDraftPage(deps, run, entries)).rejects.toThrow();
      const results = await runDraftPage(deps, run, entries);
      const [wine] = await winesOf(db, me);
      const photos = await photosOf(db, label);
      expect(photos).toMatchObject([
        { wineId: wine?.id, userId: me, isPublic: true },
      ]);
      expect(
        (await bottlesIn(db, cellarId)).map((b) => b.displayImageId),
      ).toEqual([photos[0]?.id, photos[0]?.id]);
      // B8: the photo's own models wait as the drink's do.
      const { rows } = await db.execute<{ method: string }>(sql`
        select method from public.outbox
        where target_id = ${itemActorId({ type: "WINE", id: wine?.id ?? "" })}
          and run_after <= now()`);
      expect(rows).toEqual([]);

      const done = stored(entries, results);
      for (let i = 0; i < 2; i += 1) {
        expect(await undoDraftPage(deps, run, done)).toMatchObject([
          { status: "UNDONE" },
        ]);
      }
      expect(await winesOf(db, me)).toEqual([]);
      expect(await photosOf(db, label)).toEqual([]);
      expect((await draftRow(db, id)).frontLabelImageId).toBe(label);
    });
  });

  /** A second draft of a drink the catalog has: matched, not made. */
  const matched = async (db: DbOrTx) => {
    const me = await seedUser(db);
    const cellarId = await seedCellar(db, me);
    const fields = {
      name: `Same ${me}`,
      attributes: { vintage: "2019-01-01", style: "RED" },
    };
    await seedDraft(db, me, { cellarId, draftFields: fields });
    await batchOf(db, me, 1, 1);
    const label = await seedLabel(db, me);
    await seedDraft(db, me, {
      cellarId,
      draftFields: fields,
      frontLabelImageId: label,
    });
    return { me, cellarId, label };
  };

  it("goes on whichever drink one draft by name turns out to be (R-402)", async () => {
    await withDb(async (db) => {
      const { me, label } = await matched(db);
      const [draft] = await db
        .select()
        .from(itemOnboardings)
        .where(eq(itemOnboardings.frontLabelImageId, label));
      const draftId = draft?.id ?? "";
      const [had] = await winesOf(db, me);
      const ctx = userCtx(me, "one");
      const batchId = draftFinishBatchId(draftId, 0);
      const w = jobWorld(db);
      const said = await through(w, ctx, batchId, {
        payload: confirmAll(1, 1, { only: [draftId] }),
        call: { page: 0 },
      });
      expect(said).toMatchObject({ drinksDone: 1, bottlesDone: 1 });
      expect(await (await w.job(batchId)).drinkOf(ctx, { draftId })).toEqual({
        type: "WINE",
        id: had?.id,
      });
      expect(await photosOf(db, label)).toMatchObject([{ wineId: had?.id }]);
    });
  });

  it("goes on a drink the catalog had, and out again", async () => {
    await withDb(async (db) => {
      const { me, label } = await matched(db);
      const { deps, run, entries, results } = await batchOf(db, me, 1, 1);
      expect(results).toMatchObject([{ status: "DONE", created: null }]);
      expect(await photosOf(db, label)).toHaveLength(1);
      await undoDraftPage(deps, run, entries);
      expect(await photosOf(db, label)).toEqual([]);
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });

  it("stays where another bottle shows it", async () => {
    await withDb(async (db) => {
      const { me, label, cellarId } = await matched(db);
      const { deps, run, entries } = await batchOf(db, me, 1, 1);
      const [photo] = await photosOf(db, label);
      const mine = entries[0]?.bottleIds ?? [];
      const other = (await bottlesIn(db, cellarId)).find(
        ({ id }) => !mine.includes(id),
      );
      await db
        .update(cellarItems)
        .set({ displayImageId: photo?.id ?? null })
        .where(eq(cellarItems.id, other?.id ?? ""));
      expect(await undoDraftPage(deps, run, entries)).toMatchObject([
        { status: "UNDONE" },
      ]);
      expect(await photosOf(db, label)).toHaveLength(1);
    });
  });

  it("is not added a second time to a drink that has it", async () => {
    await withDb(async (db) => {
      const { me, label, cellarId } = await matched(db);
      const [wine] = await winesOf(db, me);
      const own = randomUUID();
      await db.insert(itemImage).values({
        id: own,
        userId: me,
        fileId: label,
        isPublic: true,
        wineId: wine?.id ?? "",
      });
      const { deps, run, entries } = await batchOf(db, me, 1, 1);
      expect(await photosOf(db, label)).toHaveLength(1);
      const mine = entries[0]?.bottleIds ?? [];
      expect(
        (await bottlesIn(db, cellarId)).find(({ id }) => mine.includes(id)),
      ).toMatchObject({ displayImageId: own });
      await undoDraftPage(deps, run, entries);
      expect(await photosOf(db, label)).toHaveLength(1);
    });
  });

  it("keeps the drink somebody else gave a photo of theirs", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const friend = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const label = await seedLabel(db, me);
      await seedDraft(db, me, { cellarId, frontLabelImageId: label });
      const { deps, run, entries } = await batchOf(db, me, 1, 1);
      const [wine] = await winesOf(db, me);
      await db.insert(itemImage).values({
        userId: friend,
        fileId: await seedLabel(db, friend),
        isPublic: true,
        wineId: wine?.id ?? "",
      });
      expect(await undoDraftPage(deps, run, entries)).toMatchObject([
        { status: "UNDONE" },
      ]);
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });

  it("never stops the bottle where it can't be attached", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      await seedDraft(db, me, {
        cellarId,
        frontLabelImageId: await seedLabel(db, me, false),
      });
      const { results } = await batchOf(db, me, 1, 1);
      expect(results).toMatchObject([{ status: "DONE", bottles: 1 }]);
      expect(await bottlesIn(db, cellarId)).toMatchObject([
        { displayImageId: null },
      ]);
    });
  });

  it("is on the bottles of a changed number too", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const label = await seedLabel(db, me);
      await seedDraft(db, me, { cellarId, frontLabelImageId: label });
      const w = jobWorld(db);
      const job = await w.job(randomUUID());
      const ctx = userCtx(me, "r");
      await job.start(ctx, { payload: confirmAll(1, 1), call: { page: 0 } });
      await job.setBottleCount(ctx, { quantity: 3 });
      const [photo] = await photosOf(db, label);
      expect(
        (await bottlesIn(db, cellarId)).map((b) => b.displayImageId),
      ).toEqual([photo?.id, photo?.id, photo?.id]);
    });
  });

  it("goes on the drink of a check-in", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const label = await seedLabel(db, me);
      const draftId = await seedDraft(db, me, { frontLabelImageId: label });
      const w = jobWorld(db);
      const ctx = userCtx(me, "r");
      const batchId = randomUUID();
      await through(w, ctx, batchId, {
        payload: {
          action: "CHECK_IN_NEW",
          draftId,
          itemType: null,
          fields: null,
          confirmedFields: null,
          vintageAnswer: null,
          checkInId: randomUUID(),
          log: { score: 4 },
        },
        call: { page: 0 },
      });
      expect(await photosOf(db, label)).toHaveLength(1);
      await through(w, ctx, batchId);
      expect(await photosOf(db, label)).toEqual([]);
      expect(await winesOf(db, me)).toEqual([]);
    });
  });
});

describe("CONFIRM_DRAFTS, undone", () => {
  it("puts everything back, and says the same to a repeat", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, { cellarId, quantity: 2 });
      const before = await asItWas(db, id);
      const { deps, run, entries } = await batchOf(db, me, 1, 2);
      for (let i = 0; i < 2; i += 1) {
        expect((await undoDraftPage(deps, run, entries))[0]).toMatchObject({
          status: "UNDONE",
          code: null,
        });
        expect(await asItWas(db, id)).toEqual(before);
        expect(await winesOf(db, me)).toEqual([]);
        expect(await bottlesIn(db, cellarId)).toEqual([]);
      }
      // It goes in again, as itself.
      const second = await batchOf(db, me, 1, 2);
      expect(second.results[0]?.status).toBe("DONE");
      expect(second.results[0]?.bottleIds).not.toEqual(entries[0]?.bottleIds);
    });
  });

  it.each([
    { at: "after", method: "undoMany" },
    { at: "before", method: "takeBackCreated" },
    { at: "after", method: "takeBackCreated" },
    { at: "after", method: "reopenFromBatch" },
  ] satisfies Death[])("finishes one that died $at $method", async (death) => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, { cellarId, quantity: 2 });
      const { run, entries } = await batchOf(db, me, 1, 2);
      const { deps } = depsOf(db, death);
      await expect(undoDraftPage(deps, run, entries)).rejects.toThrow("died");
      expect((await undoDraftPage(deps, run, entries))[0]?.status).toBe(
        "UNDONE",
      );
      expect(await winesOf(db, me)).toEqual([]);
      expect((await draftRow(db, id)).status).toBe("NEEDS_DETAILS");
    });
  });

  it("keeps only the bottles that were touched, and their drink (R-460)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const touched = await seedDraft(db, me, { cellarId, quantity: 3 });
      const drunk = await seedDraft(db, me, { cellarId, quantity: 2 });
      const gone = await seedDraft(db, me, { cellarId, quantity: 2 });
      const free = await seedDraft(db, me, { cellarId, quantity: 1 });
      const { deps, run, entries } = await batchOf(db, me, 4, 8);
      const bottleOf = (id: string) =>
        entries.find(({ subjectId }) => subjectId === id)?.bottleIds[0] ?? "";
      await db
        .update(cellarItems)
        .set({ percentageRemaining: 50, batchId: null })
        .where(eq(cellarItems.id, bottleOf(touched)));
      await db.execute(sql`
        insert into public.check_ins (user_id, created_by_id, group_id, wine_id, cellar_item_id, updated_at)
        select ${me}, ${me}, gen_random_uuid(), wine_id, id, clock_timestamp()
        from public.cellar_items where id = ${bottleOf(drunk)}`);
      await db.delete(cellarItems).where(eq(cellarItems.id, bottleOf(gone)));

      const undone = await undoDraftPage(deps, run, newestFirst(entries));
      const outcome = (id: string) => {
        const seq = entries.find(({ subjectId }) => subjectId === id)?.seq;
        const result = undone.find((each) => each.seq === seq);
        return [result?.status, result?.code, result?.bottleIds];
      };
      const kept = (id: string) => ["STAYED", "CHANGED", [bottleOf(id)]];
      expect(outcome(touched)).toEqual(kept(touched));
      expect(outcome(drunk)).toEqual(kept(drunk));
      expect(outcome(gone)).toEqual(["UNDONE", null, undefined]);
      expect(outcome(free)).toEqual(["UNDONE", null, undefined]);
      expect(
        (await bottlesIn(db, cellarId)).map(({ id }) => id).sort(),
      ).toEqual([bottleOf(touched), bottleOf(drunk)].sort());
      expect(await winesOf(db, me)).toHaveLength(2);
      for (const id of [touched, drunk]) {
        expect((await draftRow(db, id)).status).toBe("CONFIRMED");
      }
      for (const id of [gone, free]) {
        expect((await draftRow(db, id)).status).toBe("NEEDS_DETAILS");
      }
    });
  });

  it("leaves a draft its owner has finished again or deleted since", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, { noCellar: true });
      const { deps, run, entries } = await batchOf(db, me, 1, 0);
      const byHand = async () =>
        activate(createActor(ItemOnboardingActor, id, db));
      await (await byHand()).reopenDraft(userCtx(me, "r"));
      await (await byHand()).discardDraft(userCtx(me, "r"));
      expect((await undoDraftPage(deps, run, entries))[0]).toMatchObject({
        status: "STAYED",
        code: "CHANGED",
      });
      expect((await draftRow(db, id)).status).toBe("DISCARDED");
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });
});

/* -------------------------------------------------------------------------- */

describe("SET_DRAFTS", () => {
  const setRun = (
    userId: string,
    pick: BatchPayloadOf<"SET_DRAFTS">["pick"],
    saved = new Map<number, BatchJson>(),
  ) => runOf(userId, { action: "SET_DRAFTS" as const, pick }, saved);

  const roundTrip = async (
    db: DbOrTx,
    userId: string,
    id: string,
    pick: BatchPayloadOf<"SET_DRAFTS">["pick"],
    check: (row: typeof itemOnboardings.$inferSelect) => void,
  ): Promise<void> => {
    const before = { ...(await asItWas(db, id)) };
    const { defaults } = await draftRow(db, id);
    const saved = new Map<number, BatchJson>();
    const { deps } = depsOf(db);
    const run = setRun(userId, pick, saved);
    const entries = await open(deps, run, { page: 0, ids: [id] });
    const results = await runDraftPage(deps, run, entries);
    expect(results[0]).toMatchObject({ status: "DONE", code: null });
    check(await draftRow(db, id));
    const done = stored(entries, results, saved);
    // A repeat changes nothing and answers the same.
    expect(await runDraftPage(deps, run, done)).toEqual(results);
    for (let i = 0; i < 2; i += 1) {
      expect((await undoDraftPage(deps, run, done))[0]?.status).toBe("UNDONE");
      expect(await asItWas(db, id)).toEqual(before);
      expect((await draftRow(db, id)).defaults).toEqual(defaults);
    }
  };

  it("sets a year, or none, and takes it back", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, {
        vintageAnswer: "UNANSWERED",
        confirmedFields: ["name"],
        draftFields: { name: "No year", attributes: { style: "RED" } },
      });
      await roundTrip(db, me, id, { year: { vintage: 2015 } }, (row) => {
        expect(row).toMatchObject({
          vintageAnswer: "VINTAGE",
          confirmedFields: ["name", "vintage"],
          draftFields: {
            name: "No year",
            attributes: { style: "RED", vintage: "2015-01-01" },
          },
        });
      });
      await roundTrip(db, me, id, { year: { nonVintage: true } }, (row) => {
        expect(row.vintageAnswer).toBe("NON_VINTAGE");
      });
    });
  });

  it("sets a kind and its style, dropping what the kind can't hold", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, {
        defaults: { unknownKind: true },
        draftFields: {
          name: "What is it",
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
      });
      await roundTrip(
        db,
        me,
        id,
        { kind: { itemType: "SPIRIT", style: "WHISKEY" } },
        (row) => {
          expect(row.itemType).toBe("SPIRIT");
          expect(row.defaults).toMatchObject({ chosenItemType: "SPIRIT" });
          expect(row.draftFields).toMatchObject({
            attributes: { spiritType: "WHISKEY" },
          });
        },
      );
    });
  });

  it("gives a kind only to a draft that has none (F3)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const words = { name: "What is it", attributes: {} };
      const wine = await seedDraft(db, me, { draftFields: words });
      const row = await seedDraft(db, me, {
        draftFields: words,
        defaults: { unknownKind: true },
      });
      const photo = await seedDraft(db, me, {
        source: "capture",
        draftFields: words,
        defaults: { name: "What is it" },
      });
      const answered = await seedDraft(db, me, {
        draftFields: words,
        defaults: { unknownKind: true, chosenItemType: "WINE" },
      });
      const ids = [wine, row, photo, answered];
      const before = await Promise.all(ids.map((id) => asItWas(db, id)));
      const w = jobWorld(db);
      const batchId = randomUUID();
      const job = await w.job(batchId);
      const beer = { kind: { itemType: "BEER" as const, style: null } };
      const dto = await job.start(userCtx(me, "r"), {
        payload: { action: "SET_DRAFTS", pick: beer },
        call: { page: 0, ids },
      });
      expect(dto).toMatchObject({
        status: "COMPLETED",
        drinksTotal: 4,
        drinksDone: 2,
      });
      const kinds = await Promise.all(
        ids.map(async (id) => (await draftRow(db, id)).itemType),
      );
      expect(kinds).toEqual(["WINE", "BEER", "BEER", "WINE"]);
      expect(await asItWas(db, wine)).toEqual(before[0]);
      const skipped = await job.entries(userCtx(me, "r"), {
        page: { first: 10, after: null },
        status: ["SKIPPED"],
      });
      expect(
        skipped.entries.map(({ node: { draftId, code } }) => [draftId, code]),
      ).toEqual([
        [wine, "ALREADY_THERE"],
        [answered, "ALREADY_THERE"],
      ]);
      await job.undo(userCtx(me, "r"));
      await w.deliverAll(batchId);
      expect(await Promise.all(ids.map((id) => asItWas(db, id)))).toEqual(
        before,
      );
      expect(await job.get(userCtx(me, "r"))).toMatchObject({
        status: "UNDONE",
      });
    });
  });

  it("gives a wine with no style the style picked with its own kind", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, {
        draftFields: { name: "Real wine", attributes: {} },
      });
      const pick = { kind: { itemType: "WINE" as const, style: "RED" } };
      await roundTrip(db, me, id, pick, (row) => {
        expect(row.itemType).toBe("WINE");
        expect(row.draftFields).toMatchObject({ attributes: { style: "RED" } });
      });
    });
  });

  it("keeps what an unsaved read says, still unconfirmed", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me, {
        source: "capture",
        status: "COMPLETED",
        draftFields: null,
        displayName: null,
        vintageAnswer: "UNANSWERED",
        defaults: { name: "Read off a label", style: "RED" },
      });
      await roundTrip(db, me, id, { year: { vintage: 2015 } }, (row) => {
        expect(row.confirmedFields).toEqual(["vintage"]);
        expect(row.draftFields).toMatchObject({
          name: "Read off a label",
          attributes: { style: "RED", vintage: "2015-01-01" },
        });
      });
    });
  });

  it("sets a cellar of the person's own, and no other", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const theirs = await seedCellar(db, stranger);
      const id = await seedDraft(db, me, { noCellar: true });
      await roundTrip(db, me, id, { cellarId }, (row) => {
        expect(row).toMatchObject({ cellarId, noCellar: null });
      });
      const { deps } = depsOf(db);
      await expect(
        open(deps, setRun(me, { cellarId: theirs }), { page: 0, ids: [id] }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("refuses a pick that says nothing, or too much", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me);
      const { deps } = depsOf(db);
      for (const pick of [
        {},
        { year: {} },
        { year: { vintage: 2015, nonVintage: true } },
        { year: { vintage: 12 } },
        { kind: { itemType: "WINE", style: "NOT_A_STYLE" } },
        { kind: { itemType: "MILK" } },
        { cellarId: randomUUID(), year: { vintage: 2015 } },
      ]) {
        await expect(
          open(deps, setRun(me, pick as never), { page: 0, ids: [id] }),
        ).rejects.toMatchObject({ code: "VALIDATION" });
      }
      await expect(
        open(deps, setRun(me, { year: { vintage: 2015 } }), {
          page: 0,
          ids: [],
        }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
    });
  });

  it("leaves other people's drafts, and those changed or filed since", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const theirs = await seedDraft(db, stranger);
      const closed = await seedDraft(db, me, { status: "MATCHED" });
      const edited = await seedDraft(db, me);
      const saved = new Map<number, BatchJson>();
      const { deps } = depsOf(db, { at: "before", method: "patchDraft" });
      const run = setRun(me, { year: { vintage: 2015 } }, saved);
      const entries = await open(deps, run, {
        page: 0,
        ids: [edited, theirs, closed],
      });
      // `before` is stored, and the page dies before the write. The person
      // then edits the draft: a repeat may not write over it.
      await expect(runDraftPage(deps, run, entries)).rejects.toThrow("died");
      await db
        .update(itemOnboardings)
        .set({ quantity: 5 })
        .where(eq(itemOnboardings.id, edited));
      const results = await runDraftPage(deps, run, stored(entries, [], saved));
      expect(results.map(({ code }) => code)).toEqual([
        "CHANGED",
        "NOT_FOUND",
        "CHANGED",
      ]);
      expect((await draftRow(db, theirs)).batchId).toBeNull();
    });
  });

  it("keeps a draft the person saved after it", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const id = await seedDraft(db, me);
      const saved = new Map<number, BatchJson>();
      const { deps } = depsOf(db);
      const run = setRun(me, { year: { vintage: 2015 } }, saved);
      const entries = await open(deps, run, { page: 0, ids: [id] });
      const results = await runDraftPage(deps, run, entries);
      const byHand = await activate(createActor(ItemOnboardingActor, id, db));
      await byHand.saveDraft(userCtx(me, "r"), { quantity: 7 });
      expect(
        (await undoDraftPage(deps, run, stored(entries, results, saved)))[0],
      ).toMatchObject({ status: "STAYED", code: "CHANGED" });
      expect(await draftRow(db, id)).toMatchObject({
        quantity: 7,
        vintageAnswer: "VINTAGE",
      });
    });
  });
});

describe("through the job itself", () => {
  const ctxOf = (id: string) => userCtx(id, "r");

  // About 110 queries a draft, one after another: half a second on an idle
  // machine, many times that on a busy one. So two pages, and time of its own.
  it("confirms page by page: stopped, gone on with, and all taken back", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const ids: string[] = [];
      for (let i = 0; i < 12; i += 1) {
        ids.push(await seedDraft(db, me, { cellarId, quantity: 2 }));
      }
      const before = await Promise.all(ids.map((id) => asItWas(db, id)));
      const w = jobWorld(db);
      const batchId = randomUUID();
      const at = async () => w.job(batchId);
      const first = await (
        await at()
      ).start(ctxOf(me), {
        payload: confirmAll(12, 24),
        call: { page: 0 },
      });
      expect(first).toMatchObject({
        status: "RUNNING",
        drinksTotal: 12,
        drinksDone: 10,
        bottlesDone: 20,
        bottlesTotal: 24,
      });
      const stopped = await (await at()).cancel(ctxOf(me));
      expect(stopped).toMatchObject({ status: "STOPPED", drinksDone: 10 });
      await w.deliverAll(batchId);
      expect(await winesOf(db, me)).toHaveLength(10);

      await (await at()).resume(ctxOf(me), { retryFailed: false });
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "COMPLETED",
        drinksDone: 12,
        bottlesDone: 24,
        cellars: [{ cellarId, bottles: 24 }],
      });
      expect(await winesOf(db, me)).toHaveLength(12);
      expect(await bottlesIn(db, cellarId)).toHaveLength(24);

      await (await at()).undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "UNDONE",
        bottlesUndone: 24,
        bottlesStayed: 0,
      });
      expect(await winesOf(db, me)).toEqual([]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await Promise.all(ids.map((id) => asItWas(db, id)))).toEqual(
        before,
      );
    });
  }, 20_000);

  it.each([
    { at: "after", method: "claimForBatch" },
    { at: "after", method: "create" },
    { at: "after", method: "addMany" },
  ] satisfies Death[])(
    "leaves a page that died $at $method to the outbox, Stop in between or not",
    async (death) => {
      await withDb(async (db) => {
        const me = await seedUser(db);
        const cellarId = await seedCellar(db, me);
        await seedDraft(db, me, { cellarId, quantity: 2 });
        const w = jobWorld(db);
        const batchId = randomUUID();
        w.die(death);
        const dto = await (
          await w.job(batchId)
        ).start(ctxOf(me), {
          payload: confirmAll(1, 2),
          call: { page: 0 },
        });
        expect(dto).toMatchObject({ status: "RUNNING", drinksDone: 0 });
        await (await w.job(batchId)).cancel(ctxOf(me));
        await (await w.job(batchId)).resume(ctxOf(me), { retryFailed: false });
        await w.deliverAll(batchId);
        expect(await (await w.job(batchId)).get(ctxOf(me))).toMatchObject({
          status: "COMPLETED",
          drinksDone: 1,
          bottlesDone: 2,
        });
        expect(await winesOf(db, me)).toHaveLength(1);
        expect(await bottlesIn(db, cellarId)).toHaveLength(2);

        w.die({ at: "after", method: "takeBackCreated" });
        await (await w.job(batchId)).undo(ctxOf(me));
        await w.deliverAll(batchId);
        expect(await (await w.job(batchId)).get(ctxOf(me))).toMatchObject({
          status: "UNDONE",
          bottlesUndone: 2,
        });
        expect(await winesOf(db, me)).toEqual([]);
      });
    },
  );

  it("takes back a page that died before a Stop, when Undo is what comes next", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, { cellarId, quantity: 2 });
      await seedDraft(db, me, { cellarId, quantity: 2 });
      const before = await asItWas(db, id);
      const w = jobWorld(db);
      const batchId = randomUUID();
      w.die({ at: "after", method: "addMany" });
      await (
        await w.job(batchId)
      ).start(ctxOf(me), {
        payload: confirmAll(2, 4),
        call: { page: 0 },
      });
      // Stop finishes that draft, and begins no other.
      expect(await (await w.job(batchId)).cancel(ctxOf(me))).toMatchObject({
        status: "STOPPED",
        drinksDone: 1,
      });
      await (await w.job(batchId)).undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await asItWas(db, id)).toEqual(before);
    });
  });

  it("makes it six on one confirmed draft, then one, then none (B16)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, { cellarId, quantity: 2 });
      const before = await asItWas(db, id);
      const w = jobWorld(db);
      const batchId = randomUUID();
      const job = await w.job(batchId);
      await job.start(ctxOf(me), {
        payload: confirmAll(1, 2),
        call: { page: 0 },
      });
      for (const quantity of [6, 1, 3]) {
        const dto = await job.setBottleCount(ctxOf(me), { quantity });
        expect(dto).toMatchObject({ bottlesDone: quantity });
        expect(await bottlesIn(db, cellarId)).toHaveLength(quantity);
      }
      await job.undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await asItWas(db, id)).toEqual(before);
    });
  });

  it("adds nothing on top of the number a person set, whatever failed first (H-183)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = ctxOf(me);
      const cellarId = await seedCellar(db, me);
      const w = jobWorld(db);
      const batchId = randomUUID();
      await through(w, ctx, batchId, {
        payload: {
          action: "ADD",
          targetCellarId: cellarId,
          item: { type: "BEER", id: await seedBeer(db, me) },
          quantity: 3,
          bottle: {},
        },
        call: { page: 0 },
      });
      // One of the three never went in, and a retry may still add it.
      const [lost] = await bottlesIn(db, cellarId);
      await db.delete(cellarItems).where(eq(cellarItems.id, lost?.id ?? ""));
      await db
        .update(batchEntries)
        .set({ status: "FAILED", code: "FAILED" })
        .where(eq(batchEntries.subjectId, lost?.id ?? ""));
      const job = await w.job(batchId);
      expect(await job.setBottleCount(ctx, { quantity: 3 })).toMatchObject({
        bottlesDone: 3,
        bottlesFailed: 0,
        bottlesTotal: 3,
      });
      await job.resume(ctx, { retryFailed: true });
      await w.deliverAll(batchId);
      expect(await bottlesIn(db, cellarId)).toHaveLength(3);
    });
  });

  it("sets many over two pages, one of which dies, and takes it back", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ids: string[] = [];
      for (let i = 0; i < 105; i += 1) ids.push(await seedDraft(db, me));
      const before = await Promise.all(ids.map((id) => asItWas(db, id)));
      const w = jobWorld(db);
      const batchId = randomUUID();
      w.die({ at: "after", method: "patchDraft" });
      const dto = await (
        await w.job(batchId)
      ).start(ctxOf(me), {
        payload: { action: "SET_DRAFTS", pick: { year: { vintage: 2015 } } },
        call: { page: 0, ids },
      });
      expect(dto).toMatchObject({ status: "RUNNING", drinksTotal: 105 });
      await w.deliver(batchId);
      expect(await (await w.job(batchId)).cancel(ctxOf(me))).toMatchObject({
        status: "STOPPED",
        drinksDone: 100,
      });
      await (await w.job(batchId)).resume(ctxOf(me), { retryFailed: false });
      await w.deliverAll(batchId);
      expect(await (await w.job(batchId)).get(ctxOf(me))).toMatchObject({
        status: "COMPLETED",
        drinksDone: 105,
      });
      w.die({ at: "after", method: "unpatchDraft" });
      await (await w.job(batchId)).undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect((await (await w.job(batchId)).get(ctxOf(me))).status).toBe(
        "UNDONE",
      );
      expect(await Promise.all(ids.map((id) => asItWas(db, id)))).toEqual(
        before,
      );
    });
  });
});

/** A row with all a wine needs. */
const READY = {
  rowIndex: 0,
  itemType: "WINE",
  name: "Barolo Cannubi",
  maker: "Marchesi",
  vintage: 2019,
  style: "RED",
  quantity: 2,
} as const satisfies ImportBottleRow;

const importInto = (targetCellarId: string): BatchPayloadOf<"IMPORT"> => ({
  action: "IMPORT",
  targetCellarId,
});

const seedBeer = async (
  db: DbOrTx,
  userId: string,
  name = `Beer ${userId}`,
) => {
  const itemOnboardingId = await seedDraft(db, userId, { status: "MATCHED" });
  const [beer] = await db
    .insert(beers)
    .values({ name, createdById: userId, itemOnboardingId })
    .returning({ id: beers.id });
  return beer?.id ?? "";
};
const draftsOf = (db: DbOrTx, userId: string, status = "NEEDS_DETAILS") =>
  db
    .select()
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.userId, userId),
        eq(itemOnboardings.status, status),
      ),
    );

describe("IMPORT", () => {
  const ctxOf = (id: string) => userCtx(id, "r");

  /** Ready, matched, and one short of each thing. */
  const mixed = (beer: string): ImportBottleRow[] => [
    READY,
    { rowIndex: 1, itemType: "BEER", itemId: beer, name: "B", quantity: 3 },
    { ...READY, rowIndex: 2, name: null },
    { ...READY, rowIndex: 3, itemType: null, style: null },
    { ...READY, rowIndex: 4, vintage: null },
    { ...READY, rowIndex: 5, vintage: null, nonVintage: true, quantity: 1 },
    { ...READY, rowIndex: 6, style: "FIZZY" },
    {
      rowIndex: 7,
      itemType: "BEER",
      itemId: randomUUID(),
      name: "B",
      quantity: 1,
    },
  ];

  it("puts the ready rows in, keeps the others as drafts, and says why not", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const beer = await seedBeer(db, me);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      const entries = await open(deps, run, { page: 0, rows: mixed(beer) });
      expect(entries.map(({ kind, subjectId }) => [kind, subjectId])).toEqual(
        Array(8).fill(["ROW", null]),
      );
      const results = await runDraftPage(deps, run, entries);
      const bySeq = new Map(results.map((each) => [each.seq, each]));
      const said = (seq: number) => bySeq.get(seq);
      const idOf = (n: number) => importDraftId(me, cellarId, run.batchId, n);
      expect(said(0)).toMatchObject({
        status: "DONE",
        subjectId: idOf(0),
        bottles: 2,
      });
      expect(said(1)).toMatchObject({ status: "DONE", bottles: 3 });
      expect(said(1)?.subjectId).toBeUndefined();
      for (const n of [2, 3, 4]) {
        expect(said(n)).toMatchObject({
          status: "DONE",
          code: null,
          subjectId: idOf(n),
          bottles: 0,
          bottleIds: [],
        });
      }
      expect(said(5)).toMatchObject({ status: "DONE", bottles: 1 });
      expect(said(6)).toMatchObject({
        status: "FAILED",
        code: "UNKNOWN_STYLE",
      });
      expect(said(7)).toMatchObject({ status: "FAILED", code: "NOT_FOUND" });

      const bottles = await bottlesIn(db, cellarId);
      expect(bottles).toHaveLength(6);
      expect(new Set(bottles.map((bottle) => bottle.sourceType))).toEqual(
        new Set(["import"]),
      );
      const made = await winesOf(db, me);
      expect(made.map(({ vintage }) => vintage).sort()).toEqual([
        "2019-01-01",
        null,
      ]);
      expect(await draftRow(db, idOf(2))).toMatchObject({
        source: "import",
        status: "NEEDS_DETAILS",
        cellarId,
        quantity: 2,
        displayName: null,
        displayMaker: "Marchesi",
      });
      expect((await draftRow(db, idOf(3))).defaults).toMatchObject({
        unknownKind: true,
      });
      expect(await draftRow(db, idOf(4))).toMatchObject({
        vintageAnswer: "UNANSWERED",
        draftFields: { attributes: { style: "RED" } },
      });

      // The page again: nothing twice, and the same answers.
      const again = await runDraftPage(deps, run, entries);
      expect(again.map(({ bottleIds, status }) => [bottleIds, status])).toEqual(
        results.map(({ bottleIds, status }) => [bottleIds, status]),
      );
      expect(await bottlesIn(db, cellarId)).toHaveLength(6);
      expect(await winesOf(db, me)).toHaveLength(2);
      expect(await draftsOf(db, me)).toHaveLength(3);
    });
  });

  it("begins at the bottles that go in, and none of a sure draft's (R-334)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const rows = [
        ...mixed(randomUUID()).slice(0, 6),
        { ...READY, rowIndex: 6, vintage: 2091 },
        { ...READY, rowIndex: 7, name: "x".repeat(201) },
        { ...READY, rowIndex: 8, askWhichOne: true },
        { ...READY, rowIndex: 9, style: null },
      ];
      const { deps } = depsOf(db);
      const entries = await open(deps, runOf(me, importInto(cellarId)), {
        page: 0,
        rows,
      });
      // The drafts made of them say the same.
      expect(entries.map(({ bottles }) => bottles)).toEqual([
        2, 3, 0, 0, 0, 1, 0, 0, 0, 0,
      ]);
      const run = runOf(me, importInto(cellarId));
      const results = await runDraftPage(
        deps,
        run,
        entries.filter(({ seq }) => seq !== 1),
      );
      expect(results.map(({ bottles }) => bottles)).toEqual([
        2, 0, 0, 0, 1, 0, 0, 0, 0,
      ]);
      expect(results.every(({ status }) => status === "DONE")).toBe(true);
    });
  });

  it("counts the drafts an Undo left, changed since (R-338)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const cellarId = await seedCellar(db, me);
      const w = jobWorld(db);
      const batchId = randomUUID();
      const made = await through(w, ctx, batchId, {
        payload: importInto(cellarId),
        call: {
          page: 0,
          rows: [
            { ...READY, vintage: null },
            { ...READY, rowIndex: 1, name: null },
            { ...READY, rowIndex: 2, itemType: null, style: null },
          ],
        },
      });
      expect(made).toMatchObject({
        bottlesTotal: 0,
        drinksTotal: 3,
        drinksDone: 3,
        draftsMade: 3,
        draftsStayed: 0,
      });
      expect(made.undoableUntil).not.toBeNull();
      const draft = await activate(
        createActor(
          ItemOnboardingActor,
          importDraftId(me, cellarId, batchId, 1),
          db,
        ),
      );
      await draft.saveDraft(ctx, { quantity: 4 });
      expect(await through(w, ctx, batchId)).toMatchObject({
        status: "UNDONE",
        draftsMade: 0,
        draftsStayed: 1,
      });
    });
  });

  it("says where the drafts are that an Undo left (R-389)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const ctx = userCtx(me, "r");
      const cellarId = await seedCellar(db, me);
      const other = await seedCellar(db, me);
      const w = jobWorld(db);
      const batchId = randomUUID();
      const row = { ...READY, vintage: null };
      await through(w, ctx, batchId, {
        payload: importInto(cellarId),
        call: {
          page: 0,
          rows: [
            { ...row, quantity: 3 },
            { ...row, rowIndex: 1, name: "Poured", quantity: 2 },
            { ...row, rowIndex: 2, name: "Batched", quantity: 4 },
            { ...row, rowIndex: 3, name: "Counted" },
            { ...row, rowIndex: 4, name: "Untouched" },
          ],
        },
      });
      const idOf = (rowIndex: number) =>
        importDraftId(me, cellarId, batchId, rowIndex);
      const draftOf = (rowIndex: number) =>
        activate(createActor(ItemOnboardingActor, idOf(rowIndex), db));
      const attributes = { vintage: "2019-01-01", style: "RED" };
      const beerId = await seedBeer(db, me);
      /** Finished by hand; its bottles, which the outbox brings, are here. */
      const finish = async (rowIndex: number, into: string, name: string) => {
        const { cellarItemIds } = await (
          await draftOf(rowIndex)
        ).confirm(ctx, { name, cellarId: into, attributes });
        await db.insert(cellarItems).values(
          cellarItemIds.map((id, n) => ({
            id,
            cellarId: into,
            createdBy: me,
            beerId,
            // One of Poured's is drunk by now.
            emptyAt: name === "Poured" && n === 0 ? new Date() : null,
          })),
        );
      };
      await finish(0, other, "Barolo Cannubi");
      await finish(1, cellarId, "Poured");
      const saved = await draftOf(2);
      await saved.saveDraft(ctx, {
        fields: { name: "Batched", attributes },
        confirmedFields: [],
        vintageAnswer: "VINTAGE",
      });
      await through(w, ctx, randomUUID(), {
        payload: confirmAll(1, 4, { only: [idOf(2)] }),
        call: { page: 0 },
      });
      await (await draftOf(3)).saveDraft(ctx, { quantity: 6 });

      expect(await through(w, ctx, batchId)).toMatchObject({
        status: "UNDONE",
        draftsStayed: 4,
        draftsToFinish: 1,
        stayedDraftCellars: [
          { cellarId, bottles: 5 },
          { cellarId: other, bottles: 3 },
        ],
      });
    });
  });

  it("holds a row with no name that waits already, by all it does have (R-394)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const ctx = userCtx(me, "r");
      const cellarId = await seedCellar(db, me);
      const theirs = await seedCellar(db, stranger);
      const row = {
        rowIndex: 0,
        itemType: "WINE",
        name: null,
        maker: "Bodega Quillmarsh",
        vintage: 2018,
        quantity: 3,
      } as const;
      const kindless = {
        rowIndex: 1,
        itemType: null,
        name: null,
        quantity: 2,
      };
      await through(jobWorld(db), ctx, randomUUID(), {
        payload: importInto(cellarId),
        call: { page: 0, rows: [row, kindless] },
      });
      const { itemType: _, ...noKind } = row;
      const asked = [
        row,
        { ...row, maker: "Bodegas Quillmarsh" },
        { ...kindless, maker: "" },
        noKind,
        { ...row, maker: "Bodega Hollow" },
        { ...row, maker: "" },
        { ...row, vintage: 2019 },
        { ...row, vintage: null },
        { ...row, itemType: "BEER" as const },
        { ...row, quantity: 1 },
      ].map((each, rowIndex) => ({ ...each, name: "", rowIndex }));
      const waiting = async (who: string, cellar: string) =>
        (
          await (
            await activate(createActor(CellarActor, cellar, db))
          ).importMatches(userCtx(who, "r"), asked)
        ).map((match) => match.draftWaiting);
      expect(await waiting(me, cellarId)).toEqual([
        ...[true, true, true, true],
        ...[false, false, false, false, false, false],
      ]);
      expect(await waiting(stranger, theirs)).toEqual(asked.map(() => false));
    });
  });

  it("keeps a drink by another maker as a draft that asks (R-336)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const name = `Reserva ${randomUUID()}`;
      const beer = await seedBeer(db, me, name);
      const plain = await seedBeer(db, me, `Plain ${name}`);
      await db.execute(sql`
        with b as (insert into public.brands (name) values (${`Norton ${me}`}) returning id)
        insert into public.item_brands (brand_id, beer_id, is_primary)
        select id, ${beer}::uuid, true from b`);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      const row = {
        itemType: "BEER",
        itemId: beer,
        name,
        quantity: 3,
      } as const;
      const entries = await open(deps, run, {
        page: 0,
        rows: [
          { ...row, rowIndex: 0, maker: "Somebody Else" },
          { ...row, rowIndex: 1, maker: `  Bodegas  NORTON  ${me}` },
          // One that says no maker says nothing against it.
          { ...row, rowIndex: 2 },
          { ...row, rowIndex: 3, itemId: plain, maker: "Somebody Else" },
        ],
      });
      expect(entries.map(({ bottles }) => bottles)).toEqual([0, 3, 3, 0]);
      const results = await runDraftPage(deps, run, entries);
      const bySeq = [...results].sort((a, b) => a.seq - b.seq);
      expect(bySeq.map(({ bottles }) => bottles)).toEqual([0, 3, 3, 0]);
      const [draft] = await db
        .select()
        .from(itemOnboardings)
        .where(
          eq(itemOnboardings.id, importDraftId(me, cellarId, run.batchId, 0)),
        );
      const dto = onboardingRowToDto(draft as NonNullable<typeof draft>);
      expect(draftNeedOf(dto)).toBe("SEVERAL_MATCHES");
      expect(dto.displayMaker).toBe("Somebody Else");
      expect(JSON.stringify(dto.defaults)).toContain(beer);
    });
  });

  it("asks Which one? of the look-alikes, and of nobody the person had not asked", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const name = `Pliny ${me}`;
      const beer = await seedBeer(db, me, name);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      const row = { itemType: "BEER", name, quantity: 1 } as const;
      const entries = await open(deps, run, {
        page: 0,
        rows: [{ ...row, rowIndex: 0, askWhichOne: true }],
      });
      expect(entries[0]?.bottles).toBe(0);
      const [asked] = await runDraftPage(deps, run, entries);
      expect(asked).toMatchObject({ status: "DONE", bottles: 0 });
      expect((await draftRow(db, asked?.subjectId ?? "")).defaults).toEqual({
        catalogCandidates: [
          { type: "BEER", id: beer, confidence: expect.any(Number) },
        ],
      });
    });
  });

  it("refuses a stranger's, a friend's and a removed co-owner's cellar", async () => {
    await withDb(async (db) => {
      const owner = await seedUser(db);
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, owner);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      const call = { page: 0, rows: [READY] };
      const refused = { code: "NOT_FOUND" };
      await expect(open(deps, run, call)).rejects.toMatchObject(refused);
      await db.execute(sql`
        insert into public.friends (user_id, friend_id)
        values (${owner}, ${me}), (${me}, ${owner})`);
      await expect(open(deps, run, call)).rejects.toMatchObject(refused);
      await expect(
        open(deps, runOf(me, importInto(randomUUID())), call),
      ).rejects.toMatchObject(refused);

      await db.execute(sql`
        insert into public.cellar_owners (cellar_id, user_id)
        values (${cellarId}, ${me})`);
      const beer = await seedBeer(db, me);
      const entries = await open(deps, run, {
        page: 0,
        rows: [
          READY,
          {
            rowIndex: 1,
            itemType: "BEER",
            itemId: beer,
            name: "B",
            quantity: 1,
          },
        ],
      });
      await db.execute(sql`
        delete from public.cellar_owners
        where cellar_id = ${cellarId} and user_id = ${me}`);
      const results = await runDraftPage(deps, run, entries);
      expect(results.map(({ code }) => code)).toEqual([
        "NOT_FOUND",
        "NOT_FOUND",
      ]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await draftsOf(db, me)).toEqual([]);
    });
  });

  it("refuses a call no file could have meant", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      for (const rows of [
        [],
        [READY, READY],
        [{ ...READY, rowIndex: -1 }],
        [{ ...READY, quantity: 0 }],
        [{ ...READY, quantity: 100 }],
        [{ ...READY, nonVintage: true }],
        [{ ...READY, name: "x".repeat(501) }],
        [{ ...READY, itemType: null, itemId: randomUUID() }],
        Array.from({ length: 101 }, (_, rowIndex) => ({ ...READY, rowIndex })),
      ]) {
        await expect(open(deps, run, { page: 0, rows })).rejects.toMatchObject({
          code: "VALIDATION",
        });
      }
    });
  });

  it("pages matched rows by their bottles, the others by ten", () => {
    const entry = (row: ImportBottleRow): StoredBatchEntry => ({
      seq: row.rowIndex,
      kind: "ROW",
      subjectId: null,
      fromCellarId: null,
      toCellarId: null,
      bottles: row.quantity,
      bottleIds: [],
      input: { itemId: null, ...row },
      status: "PENDING",
      code: null,
      before: null,
      afterStamp: null,
      created: null,
    });
    const many = (row: ImportBottleRow) =>
      Array.from({ length: 60 }, () => entry(row));
    const matched = { ...READY, itemId: randomUUID() };
    expect(draftPageSize(many({ ...READY, quantity: 1 }))).toBe(10);
    expect(draftPageSize(many({ ...matched, quantity: 1 }))).toBe(60);
    expect(draftPageSize(many(matched))).toBe(50);
    expect(draftPageSize(many({ ...matched, quantity: 99 }))).toBe(1);
  });

  it("keeps a row as the batch's own draft when its drink can't be made", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const { deps } = depsOf(db);
      const refusing = {
        ...deps,
        actors: ((ctx: Ctx) => {
          const real = deps.actors(ctx);
          return (descriptor: { actorType: string }, id: string) =>
            descriptor.actorType === "CellarActor"
              ? {
                  addMany: ({
                    bottles,
                  }: {
                    bottles: { cellarItemId: string }[];
                  }) =>
                    Promise.resolve(
                      bottles.map(({ cellarItemId }) => ({
                        cellarItemId,
                        status: "FAILED",
                        code: "NOT_FOUND",
                        afterStamp: null,
                      })),
                    ),
                }
              : real(descriptor as never, id);
        }) as unknown as BatchDeps["actors"],
      };
      const run = runOf(me, importInto(cellarId));
      const entries = await open(deps, run, { page: 0, rows: [READY] });
      const results = await runDraftPage(refusing, run, entries);
      expect(results[0]).toMatchObject({ status: "DONE", bottles: 0 });
      expect(await winesOf(db, me)).toEqual([]);
      expect(await draftsOf(db, me)).toMatchObject([{ batchId: run.batchId }]);
      const undone = await undoDraftPage(deps, run, stored(entries, results));
      expect(undone[0]?.status).toBe("UNDONE");
      expect(await draftsOf(db, me)).toEqual([]);
    });
  });

  it("stops, goes on and takes everything back, over calls and pages", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const beer = await seedBeer(db, me);
      const rows: ImportBottleRow[] = Array.from({ length: 24 }, (_, n) => ({
        ...READY,
        rowIndex: n,
        name: `Wine ${n} ${me}`,
        // Every fourth stays a draft.
        ...(n % 4 === 0 ? { vintage: null } : {}),
      }));
      rows.push({
        rowIndex: 24,
        itemType: "BEER",
        itemId: beer,
        name: "B",
        quantity: 5,
      });
      const w = jobWorld(db);
      const batchId = randomUUID();
      const at = () => w.job(batchId);
      const payload = importInto(cellarId);
      const page0 = { payload, call: { page: 0, rows: rows.slice(0, 15) } };
      await (await at()).collect(ctxOf(me), page0);
      await (await at()).collect(ctxOf(me), page0);
      // The second call overlaps the first; a row goes in once all the same.
      const first = await (
        await at()
      ).start(ctxOf(me), {
        payload,
        call: { page: 1, rows: rows.slice(10) },
      });
      expect(first).toMatchObject({ status: "RUNNING", drinksTotal: 25 });
      expect(await (await at()).cancel(ctxOf(me))).toMatchObject({
        status: "STOPPED",
      });
      expect(
        await (
          await activate(createActor(UserActor, me, db))
        ).lastBatch(ctxOf(me), {}),
      ).toBe(batchId);
      await (await at()).resume(ctxOf(me), { retryFailed: false });
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "COMPLETED",
        bottlesDone: 18 * 2 + 5,
        draftsMade: 6,
      });
      expect(await winesOf(db, me)).toHaveLength(18);
      expect(await bottlesIn(db, cellarId)).toHaveLength(41);
      expect(await draftsOf(db, me)).toHaveLength(6);

      await (await at()).undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "UNDONE",
        bottlesUndone: 41,
        bottlesStayed: 0,
      });
      expect(await winesOf(db, me)).toEqual([]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await draftsOf(db, me)).toEqual([]);
    });
  });

  it("of drafts alone stops, goes on, is my last batch, and is taken back", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const w = jobWorld(db);
      const batchId = randomUUID();
      const at = () => w.job(batchId);
      const last = async () =>
        (await activate(createActor(UserActor, me, db))).lastBatch(
          ctxOf(me),
          {},
        );
      await (
        await at()
      ).start(ctxOf(me), {
        payload: importInto(cellarId),
        call: {
          page: 0,
          rows: Array.from({ length: 12 }, (_, rowIndex) => ({
            ...READY,
            rowIndex,
            name: null,
          })),
        },
      });
      expect(await (await at()).cancel(ctxOf(me))).toMatchObject({
        status: "STOPPED",
        draftsMade: 10,
        bottlesDone: 0,
        undoableUntil: expect.any(String),
      });
      expect(await last()).toBe(batchId);
      await (await at()).resume(ctxOf(me), { retryFailed: false });
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "COMPLETED",
        draftsMade: 12,
        bottlesDone: 0,
        bottlesTotal: 0,
        undoableUntil: expect.any(String),
      });
      expect(await last()).toBe(batchId);
      const [mine] = await draftsOf(db, me);
      await (
        await activate(createActor(ItemOnboardingActor, mine?.id ?? "", db))
      ).saveDraft(ctxOf(me), { quantity: 7 });
      await (await at()).undo(ctxOf(me));
      await w.deliverAll(batchId);
      // The one worked on since is the person's now.
      expect((await draftsOf(db, me)).map(({ id }) => id)).toEqual([mine?.id]);
      expect(await last()).toBeNull();
    });
  });

  it.each([
    { at: "after", method: "openFromBatch" },
    { at: "after", method: "claimForBatch" },
    { at: "after", method: "create" },
    { at: "before", method: "addMany" },
    { at: "after", method: "addMany" },
  ] satisfies Death[])(
    "finishes a page that died $at $method, or takes it back after a Stop",
    async (death) => {
      for (const goOn of [true, false]) {
        await withDb(async (db) => {
          const me = await seedUser(db);
          const cellarId = await seedCellar(db, me);
          const w = jobWorld(db);
          const batchId = randomUUID();
          const at = () => w.job(batchId);
          w.die(death);
          await (
            await at()
          ).start(ctxOf(me), {
            payload: importInto(cellarId),
            call: {
              page: 0,
              rows: [READY, { ...READY, rowIndex: 1, name: null }],
            },
          });
          await (await at()).cancel(ctxOf(me));
          if (goOn) {
            await (await at()).resume(ctxOf(me), { retryFailed: false });
            await w.deliverAll(batchId);
            expect(await (await at()).get(ctxOf(me))).toMatchObject({
              status: "COMPLETED",
              bottlesDone: 2,
              draftsMade: 1,
            });
            expect(await winesOf(db, me)).toHaveLength(1);
            expect(await bottlesIn(db, cellarId)).toHaveLength(2);
          }
          await (await at()).undo(ctxOf(me));
          await w.deliverAll(batchId);
          expect(await winesOf(db, me)).toEqual([]);
          expect(await bottlesIn(db, cellarId)).toEqual([]);
          expect(await draftsOf(db, me)).toEqual([]);
          expect(await draftsOf(db, me, "CONFIRMED")).toEqual([]);
        });
      }
    },
  );

  it("keeps a row whose bottle was poured since, with its drink and draft", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const { deps } = depsOf(db);
      const run = runOf(me, importInto(cellarId));
      const entries = await open(deps, run, { page: 0, rows: [READY] });
      const results = await runDraftPage(deps, run, entries);
      const poured = results[0]?.bottleIds?.[0] ?? "";
      await (
        await activate(createActor(CellarActor, cellarId, db))
      ).updateItem(ctxOf(me), poured, { percentageRemaining: 40 });
      expect(
        await undoDraftPage(deps, run, stored(entries, results)),
      ).toMatchObject([{ status: "STAYED", code: "CHANGED" }]);
      expect(await bottlesIn(db, cellarId)).toHaveLength(1);
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });
});

describe("CHECK_IN_NEW", () => {
  const ctxOf = (id: string) => userCtx(id, "r");
  const checkIn = (
    draftId: string,
    rest: Partial<BatchPayloadOf<"CHECK_IN_NEW">> = {},
  ): BatchPayloadOf<"CHECK_IN_NEW"> => ({
    action: "CHECK_IN_NEW",
    draftId,
    itemType: null,
    fields: null,
    confirmedFields: null,
    vintageAnswer: null,
    checkInId: randomUUID(),
    log: { score: 4, note: "Cherries" },
    ...rest,
  });
  const logsOf = (db: DbOrTx, userId: string) =>
    db.select().from(checkIns).where(eq(checkIns.userId, userId));

  it("makes the drink and logs it, with the form's answers and no bottle", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const id = await seedDraft(db, me, {
        cellarId,
        quantity: 3,
        source: "capture",
        vintageAnswer: "UNANSWERED",
        draftFields: null,
      });
      const payload = checkIn(id, {
        itemType: "WINE",
        fields: {
          name: `Typed ${id}`,
          description: null,
          country: null,
          brandName: null,
          attributes: { style: "RED" },
        },
        vintageAnswer: "NON_VINTAGE",
      });
      const { deps } = depsOf(db);
      const run = runOf(me, payload);
      const entries = await open(deps, run);
      const results = await runDraftPage(deps, run, entries);
      const [wine] = await winesOf(db, me);
      // As the job would store them: Undo reads whose log this was.
      await db.insert(jobs).values({
        id: run.batchId,
        kind: "bottle-batch",
        status: "completed",
        payload,
        createdBy: me,
      });
      await db.insert(batchEntries).values({
        batchId: run.batchId,
        seq: 0,
        kind: "DRAFT",
        status: "DONE",
        createdItemType: "WINE",
        createdItemId: wine?.id,
      });
      expect(wine).toMatchObject({ name: `Typed ${id}`, vintage: null });
      expect(results).toMatchObject([
        { status: "DONE", bottles: 0, created: { type: "WINE", id: wine?.id } },
      ]);
      expect(await logsOf(db, me)).toMatchObject([
        {
          id: payload.checkInId,
          wineId: wine?.id,
          cellarItemId: null,
          note: "Cherries",
        },
      ]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);

      await runDraftPage(deps, run, entries);
      expect(await logsOf(db, me)).toHaveLength(1);
      expect(await winesOf(db, me)).toHaveLength(1);

      const done = stored(entries, results);
      for (let i = 0; i < 2; i += 1) {
        expect(await undoDraftPage(deps, run, done)).toMatchObject([
          { status: "UNDONE" },
        ]);
      }
      expect(await logsOf(db, me)).toEqual([]);
      expect(await winesOf(db, me)).toEqual([]);
      // Back on To finish, with what was typed.
      expect(await draftRow(db, id)).toMatchObject({
        status: "NEEDS_DETAILS",
        cellarId,
        displayName: `Typed ${id}`,
        vintageAnswer: "NON_VINTAGE",
      });
    });
  });

  it("R-582: a draft filed onto a catalog drink names it, until it is undone", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const same = {
        noCellar: true,
        draftFields: {
          name: `Known ${me}`,
          attributes: { vintage: "2019-01-01", style: "RED" },
        },
      };
      await seedDraft(db, me, same);
      await batchOf(db, me, 1, 0);
      const [known] = await winesOf(db, me);
      const id = await seedDraft(db, me, same);
      const itemIdOf = async () => {
        const draft = createActor(ItemOnboardingActor, id, db);
        return (await (await activate(draft)).get(ctxOf(me))).itemId;
      };
      expect(await itemIdOf()).toBeNull();

      const { deps } = depsOf(db);
      const run = runOf(me, checkIn(id));
      const entries = await open(deps, run);
      const results = await runDraftPage(deps, run, entries);
      expect(results).toMatchObject([{ status: "DONE", created: null }]);
      expect((await draftRow(db, id)).status).toBe("MATCHED");
      expect(await itemIdOf()).toBe(known?.id);

      await undoDraftPage(deps, run, stored(entries, results));
      expect(await itemIdOf()).toBeNull();
      // Closed by hand onto another drink, it doesn't name the old one.
      const draft = await activate(createActor(ItemOnboardingActor, id, db));
      await draft.closeAsMatched(ctxOf(me));
      expect(await itemIdOf()).toBeNull();
    });
  });

  it("refuses what it would refuse later, before anything is written", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const id = await seedDraft(db, me);
      const theirs = await seedDraft(db, stranger);
      const closed = await seedDraft(db, me, { status: "CONFIRMED" });
      const item = await seedBeer(db, me);
      const mineLogged = randomUUID();
      const theirsLogged = randomUUID();
      for (const [key, who] of [
        [mineLogged, me],
        [theirsLogged, stranger],
      ] as const) {
        await (
          await activate(createActor(CheckInActor, key, db))
        ).log(ctxOf(who), { item: { type: "BEER", id: item } });
      }
      const { deps } = depsOf(db);
      const future = new Date(Date.now() + 86_400_000).toISOString();
      const cases: [BatchPayloadOf<"CHECK_IN_NEW">, string][] = [
        [checkIn(theirs), "NOT_FOUND"],
        [checkIn(randomUUID()), "NOT_FOUND"],
        [checkIn(closed), "CONFLICT"],
        [checkIn(id, { checkInId: mineLogged }), "CONFLICT"],
        [checkIn(id, { checkInId: theirsLogged }), "NOT_FOUND"],
        [checkIn(id, { checkInId: "x" }), "VALIDATION"],
        [
          checkIn(id, { log: { item: { type: "BEER", id: item } } }),
          "VALIDATION",
        ],
        [checkIn(id, { log: { score: 9 } }), "VALIDATION"],
        [checkIn(id, { log: { drankAt: future } }), "VALIDATION"],
        [checkIn(id, { log: { companionIds: [stranger] } }), "FORBIDDEN"],
        [checkIn(id, { log: { placeId: randomUUID() } }), "NOT_FOUND"],
        [checkIn(id, { itemType: "BEER" }), "VALIDATION"],
      ];
      for (const [payload, code] of cases) {
        await expect(open(deps, runOf(me, payload))).rejects.toMatchObject({
          code,
        });
      }
      expect((await draftRow(db, id)).status).toBe("NEEDS_DETAILS");
    });
  });

  it("leaves no drink where the log is refused, and says what a draft lacks", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const friend = await seedUser(db);
      await db.execute(sql`
        insert into public.friends (user_id, friend_id)
        values (${friend}, ${me}), (${me}, ${friend})`);
      const id = await seedDraft(db, me);
      const before = await asItWas(db, id);
      const { deps } = depsOf(db);
      const run = runOf(me, checkIn(id, { log: { companionIds: [friend] } }));
      const entries = await open(deps, run);
      await db.execute(sql`delete from public.friends where user_id = ${me}
        or friend_id = ${me}`);
      expect(await runDraftPage(deps, run, entries)).toEqual([
        { seq: 0, status: "FAILED", code: "FAILED" },
      ]);
      expect(await winesOf(db, me)).toEqual([]);
      expect(await logsOf(db, me)).toEqual([]);
      expect(await asItWas(db, id)).toEqual(before);

      const short = await seedDraft(db, me, { vintageAnswer: "UNANSWERED" });
      const next = runOf(me, checkIn(short));
      expect(
        await runDraftPage(deps, next, await open(deps, next)),
      ).toMatchObject([{ status: "FAILED", code: "NOT_READY" }]);
    });
  });

  it("keeps the drink somebody else has used since, and only that", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const other = await seedUser(db);
      const id = await seedDraft(db, me);
      const { deps } = depsOf(db);
      const run = runOf(me, checkIn(id));
      const entries = await open(deps, run);
      const results = await runDraftPage(deps, run, entries);
      const [wine] = await winesOf(db, me);
      await db.execute(sql`
        insert into public.want_to_try (user_id, wine_id)
        values (${other}, ${wine?.id})`);
      expect(
        await undoDraftPage(deps, run, stored(entries, results)),
      ).toMatchObject([{ status: "UNDONE" }]);
      expect(await logsOf(db, me)).toEqual([]);
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });

  it.each([
    { at: "after", method: "claimForBatch" },
    { at: "after", method: "create" },
    { at: "before", method: "log" },
    { at: "after", method: "log" },
  ] satisfies Death[])(
    "is one check-in through the job though it died $at $method, and none after Undo",
    async (death) => {
      for (const goOn of [true, false]) {
        await withDb(async (db) => {
          const me = await seedUser(db);
          const id = await seedDraft(db, me);
          const before = await asItWas(db, id);
          const w = jobWorld(db);
          const batchId = randomUUID();
          const at = () => w.job(batchId);
          const payload = checkIn(id);
          w.die(death);
          await (await at()).start(ctxOf(me), { payload, call: { page: 0 } });
          await (await at()).cancel(ctxOf(me));
          if (goOn) {
            await (await at()).resume(ctxOf(me), { retryFailed: false });
            await w.deliverAll(batchId);
          }
          expect(await (await at()).get(ctxOf(me))).toMatchObject({
            drinksDone: 1,
            bottlesDone: 0,
            checkInId: payload.checkInId,
          });
          expect(await logsOf(db, me)).toHaveLength(1);
          expect(
            await (
              await activate(createActor(UserActor, me, db))
            ).lastBatch(ctxOf(me), {}),
          ).toBe(batchId);
          for (const method of ["remove", "takeBackCreated"]) {
            w.die({ at: "after", method });
            if (method === "remove") await (await at()).undo(ctxOf(me));
            else await w.deliverAll(batchId).catch(() => null);
          }
          await w.deliverAll(batchId);
          expect((await (await at()).get(ctxOf(me))).status).toBe("UNDONE");
          expect(await logsOf(db, me)).toEqual([]);
          expect(await winesOf(db, me)).toEqual([]);
          expect(await asItWas(db, id)).toEqual(before);
        });
      }
    },
  );
});

/* -------------------------------------------------------------------------- */

describe("a draft whose bottles came as a batch of its own (WM-1)", () => {
  const ctxOf = (id: string) => userCtx(id, "r");

  const scene = async (db: DbOrTx) => {
    const me = await seedUser(db);
    const cellarId = await seedCellar(db, me);
    const beer = await seedBeer(db, me);
    const id = await seedDraft(db, me, { cellarId, quantity: 2 });
    const w = jobWorld(db);
    const draft = () => activate(createActor(ItemOnboardingActor, id, db));
    const bulk = async () => {
      const { deps } = depsOf(db);
      const run = runOf(me, confirmAll(1, 2, { only: [id] }));
      const results = await runDraftPage(deps, run, await open(deps, run));
      return results[0]?.code ?? results[0]?.status;
    };
    return {
      me,
      cellarId,
      id,
      draft,
      add: async (batchId: string) => {
        const job = await w.job(batchId);
        return job.start(ctxOf(me), {
          payload: {
            action: "ADD",
            targetCellarId: cellarId,
            item: { type: "BEER", id: beer },
            quantity: 2,
            bottle: {},
          },
          call: { page: 0 },
        });
      },
      undo: async (batchId: string) => {
        await (await w.job(batchId)).undo(ctxOf(me));
        await w.deliverAll(batchId);
      },
      confirm: async () =>
        (await draft()).confirm(ctxOf(me), {
          name: "By hand",
          cellarId,
          attributes: { vintage: "2019-01-01", style: "RED" },
        }),
      bulk,
    };
  };

  it("is not added again by hand or in bulk, though the answer was lost", async () => {
    await withDb(async (db) => {
      const s = await scene(db);
      await s.add(draftBatchIds(s.id, 0)[1] ?? "");
      await expect(s.confirm()).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await s.bulk()).toBe("CHANGED");

      // Poured since: the bottles carry the batch no more.
      const bottles = await bottlesIn(db, s.cellarId);
      const cellar = await activate(createActor(CellarActor, s.cellarId, db));
      for (const { id } of bottles) {
        await cellar.updateItem(ctxOf(s.me), id, { percentageRemaining: 40 });
      }
      expect(
        (await bottlesIn(db, s.cellarId)).map(({ batchId }) => batchId),
      ).toEqual([null, null]);
      await expect(s.confirm()).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await s.bulk()).toBe("CHANGED");
      expect(await bottlesIn(db, s.cellarId)).toHaveLength(2);
      expect((await draftRow(db, s.id)).status).toBe("NEEDS_DETAILS");
    });
  });

  it("is still closed after its bottles went in, as Which one? does (L66)", async () => {
    await withDb(async (db) => {
      const s = await scene(db);
      await s.add(draftBatchIds(s.id, 0)[0] ?? "");
      expect((await (await s.draft()).closeAsMatched(ctxOf(s.me))).status).toBe(
        "MATCHED",
      );
      // Reopened, its next finish has ids of its own.
      await (await s.draft()).reopenDraft(ctxOf(s.me));
      expect(await s.bulk()).toBe("DONE");
    });
  });

  it("is added once the batch is undone, and whatever another draft's did", async () => {
    await withDb(async (db) => {
      const s = await scene(db);
      const batchId = draftBatchIds(s.id, 0)[0] ?? "";
      const other = await seedDraft(db, s.me);
      await s.add(batchId);
      await s.undo(batchId);
      await s.add(draftBatchIds(other, 0)[0] ?? "");
      expect((await s.confirm()).cellarItemIds).toHaveLength(2);
    });
  });
});

/* -------------------------------------------------------------------------- */

describe("the actors' own gates", () => {
  it("take the batch's person or the outbox, and check that person's rights", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const id = await seedDraft(db, me, { noCellar: true });
      const mineIn = await seedCellar(db, me);
      const draft = () => activate(createActor(ItemOnboardingActor, id, db));
      const mine = { batchId: randomUUID(), actorUserId: me };
      const theirs = { ...mine, actorUserId: stranger };
      const stamp = "2026-01-01";
      const calls = (
        actor: ItemOnboardingActor,
        ctx: Ctx,
        who: typeof mine,
      ) => [
        () => actor.claimForBatch(ctx, who),
        () =>
          actor.reopenFromBatch(ctx, {
            ...who,
            afterStamp: stamp,
            discard: false,
          }),
        () =>
          actor.patchDraft(ctx, {
            ...who,
            stamp,
            pick: { year: { vintage: 2015 } },
          }),
        () =>
          actor.unpatchDraft(ctx, { ...who, afterStamp: stamp, before: null }),
        () =>
          actor.openFromBatch(ctx, { ...who, cellarId: mineIn, row: READY }),
      ];
      // Somebody else, naming the owner.
      for (const call of calls(await draft(), userCtx(stranger, "r"), mine)) {
        await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      // Somebody else's batch, by either way in: as if there were no draft.
      for (const ctx of [systemCtx("r"), userCtx(stranger, "r")]) {
        for (const call of calls(await draft(), ctx, theirs)) {
          expect(await call()).toMatchObject({ code: "NOT_FOUND" });
        }
      }
      expect(await draftRow(db, id)).toMatchObject({
        status: "NEEDS_DETAILS",
        batchId: null,
      });
    });
  });

  it("deletes a draft the batch made, unless it was changed (discard)", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const batchId = randomUUID();
      const stampOf = async (id: string) =>
        (
          await db.execute<{ at: string }>(sql`
            select updated_at::text as at from public.item_onboardings where id = ${id}`)
        ).rows[0]?.at ?? "";
      const id = await seedDraft(db, me, { batchId });
      const input = {
        batchId,
        actorUserId: me,
        afterStamp: await stampOf(id),
        discard: true,
      };
      await db
        .update(itemOnboardings)
        .set({ quantity: 2 })
        .where(eq(itemOnboardings.id, id));
      const actor = await activate(createActor(ItemOnboardingActor, id, db));
      const ctx = systemCtx("r");
      expect(await actor.reopenFromBatch(ctx, input)).toMatchObject({
        status: "STAYED",
        code: "CHANGED",
      });
      const now = { ...input, afterStamp: await stampOf(id) };
      for (let i = 0; i < 2; i += 1) {
        expect(await actor.reopenFromBatch(ctx, now)).toMatchObject({
          status: "UNDONE",
        });
      }
      expect((await draftRow(db, id)).status).toBe("DISCARDED");
    });
  });
});

/* -------------------------------------------------------------------------- */

describe("takeBackCreated (D10)", () => {
  const seedWine = async (db: DbOrTx, userId: string): Promise<ItemRef> => {
    const itemOnboardingId = await seedDraft(db, userId, {
      status: "CONFIRMED",
    });
    const [wine] = await db
      .insert(wines)
      .values({
        name: `Wine ${itemOnboardingId}`,
        createdById: userId,
        itemOnboardingId,
        style: "RED",
      })
      .returning({ id: wines.id });
    return { type: "WINE", id: wine?.id ?? "" };
  };
  const takeBack = async (db: DbOrTx, item: ItemRef, actorUserId: string) =>
    (
      await (
        await activate(createActor(ItemActor, itemActorId(item), db))
      ).takeBackCreated(systemCtx("r"), { actorUserId })
    ).outcome;

  it("removes an unused drink with its own rows, once", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const item = await seedWine(db, me);
      await db.execute(sql`
        with b as (insert into public.brands (name) values (${`B ${me}`}) returning id)
        insert into public.item_brands (brand_id, wine_id, is_primary)
        select id, ${item.id}, true from b`);
      await db.execute(sql`
        insert into public.item_flavour_profiles (wine_id, axes, lexicon_version, model)
        values (${item.id}, '{}', 1, 'm')`);
      expect(await takeBack(db, item, me)).toBe("removed");
      expect(await takeBack(db, item, me)).toBe("gone");
      expect(await winesOf(db, me)).toEqual([]);
    });
  });

  it("keeps somebody else's, and one edited since", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const item = await seedWine(db, me);
      expect(await takeBack(db, item, stranger)).toBe("kept");
      await db
        .update(wines)
        .set({ description: "Mine to say" })
        .where(eq(wines.id, item.id));
      expect(await takeBack(db, item, me)).toBe("kept");
      const actor = await activate(
        createActor(ItemActor, itemActorId(item), db),
      );
      await expect(
        actor.takeBackCreated(userCtx(stranger, "r"), { actorUserId: me }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });

  /** One row of each kind that names a drink, the silent ones first. */
  const NAMED: Record<string, (me: string, wine: string) => SQL> = {
    "a menu scan's suggestion": (me, wine) => sql`
      with p as (insert into public.places (name, categories, location)
        values (${`P ${me}`}, '{}', 'SRID=4326;POINT(0 0)') returning id),
      m as (insert into public.place_menus (place_id, menu_data, source)
            select id, '{}', 'api' from p returning id, place_id),
      i as (insert into public.place_menu_items (place_id, place_menu_id, menu_item_name)
            select place_id, id, 'x' from m returning id)
      insert into public.item_match_suggestions (place_menu_item_id, suggested_wine_id, confidence_score)
      select id, ${wine}::uuid, 0.5 from i`,
    "a menu line": (me, wine) => sql`
      with p as (insert into public.places (name, categories, location)
        values (${`P ${me}`}, '{}', 'SRID=4326;POINT(0 0)') returning id),
      m as (insert into public.place_menus (place_id, menu_data, source)
            select id, '{}', 'api' from p returning id, place_id)
      insert into public.place_menu_items (place_id, place_menu_id, menu_item_name, wine_id)
      select place_id, id, 'x', ${wine}::uuid from m`,
    "a removed log": (me, wine) => sql`
      insert into public.check_in_trash (id, removal_id, removed_by_id, row)
      values (gen_random_uuid(), gen_random_uuid(), ${me},
              jsonb_build_object('wine_id', ${wine}::text))`,
    "a list's Undo": (me, wine) => sql`
      with l as (insert into public.tier_lists (name, created_by_id) values ('L', ${me}) returning id)
      insert into public.tier_list_history (tier_list_id, seq, kind, change)
      select id, 1, 'REMOVE', jsonb_build_object('wine_id', ${wine}::text) from l`,
    "a skip in Drink tonight": (me, wine) => sql`
      insert into public.drink_tonight_skips (user_id, item_type, item_id, until)
      values (${me}, 'WINE', ${wine}, now() + interval '1 day')`,
    "a log": (me, wine) => sql`
      insert into public.check_ins (user_id, created_by_id, group_id, wine_id)
      values (${me}, ${me}, gen_random_uuid(), ${wine})`,
    "a favourite": (me, wine) => sql`
      insert into public.item_favorites (user_id, wine_id) values (${me}, ${wine})`,
    "a wish": (me, wine) => sql`
      insert into public.want_to_try (user_id, wine_id) values (${me}, ${wine})`,
    "a review": (me, wine) => sql`
      insert into public.item_reviews (user_id, wine_id, score) values (${me}, ${wine}, 4)`,
  };
  it.each(Object.keys(NAMED))("keeps a drink with %s", async (what) => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const item = await seedWine(db, me);
      const insert = NAMED[what]?.(me, item.id);
      if (insert === undefined) throw new Error("no such case");
      await db.execute(insert);
      expect(await takeBack(db, item, me)).toBe("kept");
      expect(await winesOf(db, me)).toHaveLength(1);
    });
  });

  it("knows every table that points at a drink", async () => {
    await withDb(async (db) => {
      const { rows } = await db.execute<{ name: string }>(sql`
        select distinct conrelid::regclass::text as name from pg_constraint
        where contype = 'f' and confrelid = 'public.wines'::regclass
        order by 1`);
      // A new one here is a new way to use a drink: `isItemNamed` must ask it,
      // unless it is the drink's own (the three that are deleted with it).
      expect(rows.map(({ name }) => name.replace("public.", ""))).toEqual([
        "cellar_items",
        "check_ins",
        "item_brands",
        "item_brew_prefs",
        "item_favorites",
        "item_flavour_profiles",
        "item_image",
        "item_match_suggestions",
        "item_reviews",
        "item_vectors",
        "place_menu_items",
        "recipe_ingredients",
        "tier_list_items",
        "want_to_try",
      ]);
    });
  });

  it("lets a gone drink's follow-ups end quietly (B8)", async () => {
    await withDb(async (db) => {
      const item: ItemRef = { type: "WINE", id: randomUUID() };
      const key = itemActorId(item);
      const vector = await activate(createActor(ItemActor, key, db));
      expect(await vector.regenerateVector(systemCtx("r"))).toMatchObject({
        skipped: true,
        reason: "the item is gone",
      });
      const flavour = await activate(createActor(FlavourProfileActor, key, db));
      expect(
        await flavour.compute(systemCtx("r"), { reason: "create" }),
      ).toEqual({ status: "skipped", reason: "gone" });
    });
  });

  it("holds follow-ups back for the batch's person alone", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const id = randomUUID();
      const actor = await activate(
        createActor(ItemActor, itemActorId({ type: "BEER", id }), db),
      );
      const itemOnboardingId = await seedDraft(db, me);
      const input = {
        name: `Beer ${id}`,
        itemOnboardingId,
        createdById: me,
        followUpDelayMs: 1000,
      };
      await expect(
        actor.create(userCtx(stranger, "r"), input),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await actor.create(userCtx(me, "r"), input);
      expect(
        await db
          .select()
          .from(beers)
          .where(and(eq(beers.id, id), eq(beers.createdById, me))),
      ).toHaveLength(1);
    });
  });
});

it("names the actors it stands in for as they are named", () => {
  expect([
    ItemActorDescriptor.actorType,
    ItemOnboardingActorDescriptor.actorType,
    CheckInActorDescriptor.actorType,
  ]).toEqual(["ItemActor", "ItemOnboardingActor", "CheckInActor"]);
});
