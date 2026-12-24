/**
 * `CellarActor`'s five batch methods called directly: who may, how many at
 * once, and what they answer. What a whole batch does with them, repeats and
 * undo included, is `bottle-batch-job-actor.test.ts`.
 */
import { randomUUID } from "node:crypto";
import {
  adminCtx,
  anonymousCtx,
  type BatchBottleResult,
  type BottleBefore,
  type Ctx,
  ForbiddenError,
  type ItemRef,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { cellarItems, cellars, wines } from "@cellar-assistant/db";
import { eq, inArray, sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import { CellarActor } from "../../actors/cellar-actor.ts";
import type { DbOrTx } from "../db.ts";
import {
  activate,
  closeTestDb,
  createActor,
  seedUser,
  withTestDb,
} from "../testing.ts";

afterAll(closeTestDb);

type Scene = {
  readonly db: DbOrTx;
  readonly me: string;
  readonly wine: ItemRef;
  readonly here: string;
  readonly there: string;
  readonly cellar: CellarActor;
  /** Two bottles in `here`, and the stamp each has. */
  readonly bottles: readonly { cellarItemId: string; stamp: string }[];
};

const stamped = (db: DbOrTx, ids: readonly string[]) =>
  db
    .select({
      cellarItemId: cellarItems.id,
      stamp: sql<string>`${cellarItems.updatedAt}::text`,
    })
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...ids]))
    .orderBy(cellarItems.id);

const seedCellar = async (db: DbOrTx, createdById: string) => {
  const [row] = await db
    .insert(cellars)
    .values({ name: "Cellar", createdById, privacy: "PRIVATE" })
    .returning({ id: cellars.id });
  return row?.id ?? "";
};

const scene = async (db: DbOrTx): Promise<Scene> => {
  const me = await seedUser(db);
  const onboardingId = randomUUID();
  await db.execute(sql`
    insert into public.wine_style (value) values ('RED') on conflict do nothing
  `);
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${me}::uuid, 'WINE')
  `);
  const [wine] = await db
    .insert(wines)
    .values({
      name: "Wine",
      createdById: me,
      style: "RED",
      itemOnboardingId: onboardingId,
    })
    .returning({ id: wines.id });
  const wineId = wine?.id ?? "";
  const here = await seedCellar(db, me);
  const there = await seedCellar(db, me);
  const rows = await db
    .insert(cellarItems)
    .values([1, 2].map(() => ({ cellarId: here, createdBy: me, wineId })))
    .returning({ id: cellarItems.id });
  return {
    db,
    me,
    wine: { type: "WINE", id: wineId },
    here,
    there,
    cellar: await activate(createActor(CellarActor, here, db)),
    bottles: await stamped(
      db,
      rows.map(({ id }) => id),
    ),
  };
};

type Call = (
  s: Scene,
  ctx: Ctx,
  actorUserId: string,
  batchId?: string,
) => Promise<readonly BatchBottleResult[]>;

const as = (actorUserId: string, batchId: string = randomUUID()) => ({
  batchId,
  actorUserId,
});

const METHODS = {
  addMany: ({ cellar, wine }, ctx, who, batchId) =>
    cellar.addMany(ctx, {
      ...as(who, batchId),
      bottles: [{ cellarItemId: randomUUID(), item: wine }],
    }),
  moveMany: ({ cellar, bottles, there }, ctx, who, batchId) =>
    cellar.moveMany(ctx, {
      ...as(who, batchId),
      bottles,
      toCellarId: there,
      location: null,
    }),
  finishMany: ({ cellar, bottles }, ctx, who, batchId) =>
    cellar.finishMany(ctx, { ...as(who, batchId), bottles }),
  putBackMany: ({ cellar, bottles }, ctx, who, batchId) =>
    cellar.putBackMany(ctx, { ...as(who, batchId), bottles }),
  undoMany: ({ cellar, bottles }, ctx, who, batchId) =>
    cellar.undoMany(ctx, {
      ...as(who, batchId),
      bottles: bottles.map(({ cellarItemId, stamp }) => ({
        cellarItemId,
        afterStamp: stamp,
        restore: null,
      })),
    }),
} satisfies Record<string, Call>;

const EACH = Object.entries<Call>(METHODS);

const rowsOf = ({ db, here, there }: Scene) =>
  db
    .select()
    .from(cellarItems)
    .where(inArray(cellarItems.cellarId, [here, there]))
    .orderBy(cellarItems.id);

describe("who may call a batch method (LB19)", () => {
  it.each(EACH)("%s: the runner, and nobody in their name", (_, call) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const other = await seedUser(db);
      const before = await rowsOf(s);
      for (const ctx of [
        anonymousCtx("r"),
        userCtx(other, "r"),
        adminCtx(s.me, "r"),
      ]) {
        await expect(call(s, ctx, s.me)).rejects.toThrow(ForbiddenError);
      }
      await expect(call(s, userCtx(s.me, "r"), other)).rejects.toThrow(
        ForbiddenError,
      );
      expect(await rowsOf(s)).toEqual(before);
      await expect(call(s, userCtx(s.me, "r"), s.me)).resolves.toBeDefined();
    }),
  );

  it.each(EACH)(
    "%s: `system` gives a stranger, a friend or a former co-owner no more than they have",
    (_, call) =>
      withTestDb(async (db) => {
        const s = await scene(db);
        const [stranger, friend, former] = [
          await seedUser(db),
          await seedUser(db),
          await seedUser(db),
        ];
        await db.execute(sql`
          insert into public.friends (user_id, friend_id)
          values (${s.me}::uuid, ${friend}::uuid)
        `);
        await db.execute(sql`
          insert into public.cellar_owners (cellar_id, user_id)
          values (${s.here}::uuid, ${former}::uuid)
        `);
        // The actor has read them as an owner; its cache must not decide.
        const held = await activate(createActor(CellarActor, s.here, db));
        await db.execute(
          sql`delete from public.cellar_owners where user_id = ${former}::uuid`,
        );
        const before = await rowsOf(s);
        for (const who of [stranger, friend, former]) {
          for (const ctx of [systemCtx("r"), userCtx(who, "r")]) {
            const answers = await call({ ...s, cellar: held }, ctx, who);
            expect(answers.length).toBeGreaterThan(0);
            for (const { code, status } of answers) {
              expect(code).toBe("NOT_FOUND");
              expect(["FAILED", "STAYED"]).toContain(status);
            }
          }
        }
        expect(await rowsOf(s)).toEqual(before);
      }),
  );

  it.each(EACH)("%s: refuses more than a page", (_, call) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const bottles = Array.from({ length: 101 }, () => ({
        cellarItemId: randomUUID(),
        stamp: "2026-01-01 00:00:00+00",
      }));
      const run =
        call === METHODS.addMany
          ? s.cellar.addMany(systemCtx("r"), {
              ...as(s.me),
              bottles: bottles.map(({ cellarItemId }) => ({
                cellarItemId,
                item: s.wine,
              })),
            })
          : call({ ...s, bottles }, systemCtx("r"), s.me);
      await expect(run).rejects.toThrow(ValidationError);
    }),
  );
});

describe("what they check", () => {
  it("writes only a bottle whose stamp still holds, to the microsecond", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const [first, second] = s.bottles;
      const answers = await s.cellar.finishMany(systemCtx("r"), {
        ...as(s.me),
        bottles: [
          {
            cellarItemId: first?.cellarItemId ?? "",
            stamp: first?.stamp ?? "",
          },
          {
            cellarItemId: second?.cellarItemId ?? "",
            // One microsecond off: what a JS `Date` would have made of it.
            stamp:
              (
                await db.execute<{ stamp: string }>(sql`
                  select (${second?.stamp}::timestamptz + interval '1 microsecond')::text as stamp
                `)
              ).rows[0]?.stamp ?? "",
          },
        ],
      });
      expect(answers.map(({ status, code }) => [status, code])).toEqual([
        ["DONE", null],
        ["FAILED", "CHANGED"],
      ]);
    }));

  it("moves into no cellar that is not the runner's", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const theirs = await seedCellar(db, await seedUser(db));
      const before = await rowsOf(s);
      for (const there of [theirs, randomUUID()]) {
        const answers = await METHODS.moveMany(
          { ...s, there },
          systemCtx("r"),
          s.me,
          randomUUID(),
        );
        expect(answers.map(({ code }) => code)).toEqual([
          "NOT_FOUND",
          "NOT_FOUND",
        ]);
      }
      expect(await rowsOf(s)).toEqual(before);
    }));

  it("restores into no cellar that is not the runner's", () =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const batchId = randomUUID();
      const theirs = await seedCellar(db, await seedUser(db));
      await METHODS.finishMany(s, systemCtx("r"), s.me, batchId);
      const after = await stamped(
        db,
        s.bottles.map(({ cellarItemId }) => cellarItemId),
      );
      const restore: BottleBefore = {
        stamp: "",
        cellarId: theirs,
        location: null,
        percentageRemaining: 100,
        openAt: null,
        emptyAt: null,
        levelBeforeEmpty: null,
      };
      const undo = (bottles: typeof after, group: string | null) =>
        s.cellar.undoMany(systemCtx("r"), {
          ...as(s.me, batchId),
          bottles: bottles.map(({ cellarItemId, stamp }, index) => ({
            cellarItemId,
            afterStamp: stamp,
            restore: index === 0 ? restore : { ...restore, cellarId: s.here },
            group,
          })),
        });
      // One of a group stays, so all of it does (D11).
      expect(
        (await undo(after, "g")).map(({ status, code }) => [status, code]),
      ).toEqual([
        ["STAYED", "CELLAR_GONE"],
        ["STAYED", "CHANGED"],
      ]);
      expect((await undo(after, null)).map(({ status }) => status)).toEqual([
        "STAYED",
        "UNDONE",
      ]);
    }));

  it.each([
    [
      "a pour",
      (s: Scene, id: string) =>
        s.cellar.setItemPercentage(userCtx(s.me, "r"), id, 100),
    ],
    [
      "an edit",
      (s: Scene, id: string) =>
        s.cellar.updateItem(userCtx(s.me, "r"), id, { location: null }),
    ],
    [
      "an opening",
      (s: Scene, id: string) => s.cellar.openItem(userCtx(s.me, "r"), id),
    ],
    [
      "a finish",
      (s: Scene, id: string) => s.cellar.emptyItem(userCtx(s.me, "r"), id),
    ],
    [
      "a move",
      (s: Scene, id: string) =>
        s.cellar.updateItem(userCtx(s.me, "r"), id, { cellarId: s.there }),
    ],
  ])("%s by a person takes the batch's mark off", (_, touch) =>
    withTestDb(async (db) => {
      const s = await scene(db);
      const batchId = randomUUID();
      const [added] = await METHODS.addMany(s, systemCtx("r"), s.me, batchId);
      const id = added?.cellarItemId ?? "";
      const markOf = async () =>
        (
          await db
            .select({ batchId: cellarItems.batchId })
            .from(cellarItems)
            .where(eq(cellarItems.id, id))
        )[0]?.batchId;
      expect(await markOf()).toBe(batchId);
      await touch(s, id);
      expect(await markOf()).toBeNull();
    }),
  );
});
