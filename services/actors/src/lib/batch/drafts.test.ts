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
  type Ctx,
  type DraftsPayload,
  ItemActorDescriptor,
  ItemOnboardingActorDescriptor,
  type ItemRef,
  isNotBuilt,
  itemActorId,
  type StoredBatchEntry,
  systemCtx,
  userCtx,
} from "@cellar-assistant/contracts";
import {
  beers,
  cellarItems,
  itemOnboardings,
  outbox,
  wines,
} from "@cellar-assistant/db";
import { and, eq, type SQL, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import { BottleBatchJobActor } from "../../actors/bottle-batch-job-actor.ts";
import { CellarActor } from "../../actors/cellar-actor.ts";
import { FlavourProfileActor } from "../../actors/flavour-profile-actor.ts";
import { ItemActor } from "../../actors/item-actor.ts";
import { ItemOnboardingActor } from "../../actors/item-onboarding-actor.ts";
import type { DbOrTx } from "../db.ts";
import { forwardCtx } from "../delivery.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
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

/**
 * `now()` is one instant for a whole transaction, which a test is; in
 * production each actor's write has its own. So the `updated_at` triggers
 * read the clock here, and a stamp moves with every write as it does there.
 */
const withDb = (fn: (db: DbOrTx) => Promise<void>): Promise<void> =>
  withTestDb(async (db) => {
    for (const name of [
      "set_current_timestamp_updated_at",
      "trigger_set_updated_at",
    ]) {
      await db.execute(
        sql.raw(`
        create or replace function public.${name}() returns trigger
        language plpgsql as $$
        begin new.updated_at := clock_timestamp(); return new; end $$`),
      );
    }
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
    if (type === "ItemActor") return activate(createActor(ItemActor, id, db));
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
  ctx: systemCtx("batch"),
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
const newestFirst = <T>(entries: readonly T[]): T[] => [...entries].reverse();

/* -------------------------------------------------------------------------- */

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
      const ids = [];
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
        "CHANGED",
        "NOT_READY",
        "NOT_READY",
        null,
      ]);
      expect(await winesOf(db, me)).toHaveLength(1);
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

  it("keeps all of a draft's bottles for one that was touched (D11)", async () => {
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
        return [result?.status, result?.code];
      };
      expect(outcome(touched)).toEqual(["STAYED", "CHANGED"]);
      expect(outcome(drunk)).toEqual(["STAYED", "CHANGED"]);
      expect(outcome(gone)).toEqual(["STAYED", "CHANGED"]);
      expect(outcome(free)).toEqual(["UNDONE", null]);
      expect(await bottlesIn(db, cellarId)).toHaveLength(6);
      expect(await winesOf(db, me)).toHaveLength(3);
      for (const id of [touched, drunk, gone]) {
        expect((await draftRow(db, id)).status).toBe("CONFIRMED");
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

  it("confirms page by page: stopped, gone on with, and all taken back", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const cellarId = await seedCellar(db, me);
      const ids: string[] = [];
      for (let i = 0; i < 23; i += 1) {
        ids.push(await seedDraft(db, me, { cellarId, quantity: 2 }));
      }
      const before = await Promise.all(ids.map((id) => asItWas(db, id)));
      const w = jobWorld(db);
      const batchId = randomUUID();
      const at = async () => w.job(batchId);
      const first = await (
        await at()
      ).start(ctxOf(me), {
        payload: confirmAll(23, 46),
        call: { page: 0 },
      });
      expect(first).toMatchObject({
        status: "RUNNING",
        drinksTotal: 23,
        drinksDone: 10,
        bottlesDone: 20,
        bottlesTotal: 46,
      });
      const stopped = await (await at()).cancel(ctxOf(me));
      expect(stopped).toMatchObject({ status: "STOPPED", drinksDone: 10 });
      await w.deliverAll(batchId);
      expect(await winesOf(db, me)).toHaveLength(10);

      await (await at()).resume(ctxOf(me), { retryFailed: false });
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "COMPLETED",
        drinksDone: 23,
        bottlesDone: 46,
        cellars: [{ cellarId, bottles: 46 }],
      });
      expect(await winesOf(db, me)).toHaveLength(23);
      expect(await bottlesIn(db, cellarId)).toHaveLength(46);

      await (await at()).undo(ctxOf(me));
      await w.deliverAll(batchId);
      expect(await (await at()).get(ctxOf(me))).toMatchObject({
        status: "UNDONE",
        bottlesUndone: 46,
        bottlesStayed: 0,
      });
      expect(await winesOf(db, me)).toEqual([]);
      expect(await bottlesIn(db, cellarId)).toEqual([]);
      expect(await Promise.all(ids.map((id) => asItWas(db, id)))).toEqual(
        before,
      );
    });
  });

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

describe("the other two", () => {
  it("are not built yet", async () => {
    await withDb(async (db) => {
      const me = await seedUser(db);
      const { deps } = depsOf(db);
      const run = runOf(me, {
        action: "IMPORT",
        targetCellarId: randomUUID(),
      });
      const refusal = await open(deps, run).catch((error: unknown) => error);
      expect(isNotBuilt(refusal)).toBe(true);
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
  ]).toEqual(["ItemActor", "ItemOnboardingActor"]);
});
