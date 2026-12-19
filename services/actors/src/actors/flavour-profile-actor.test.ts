/**
 * `FlavourProfileActor` against a real Postgres (decisions build, part F),
 * with a fake decider: no test here makes a model call.
 *
 * What part F and its rulings ask for, and where each is proven:
 *
 *  - a fake decider's answers become the stored profile, one `score`
 *    question per axis of the item's type;
 *  - an axis whose top level is below the 0.5 floor (L47, re-tuned for decision-2) is stored `null`;
 *  - a row at the current lexicon version is skipped with no model call, and
 *    the upsert cannot rewrite one even when a racing delivery wrote it first;
 *  - unconfigured (no `GOOGLE_AI_API_KEY`) writes nothing and throws nothing;
 *  - a request can never compute; a profile can only be written for the
 *    actor's own item and type;
 *  - the backfill counts what is stale, enqueues nothing on a dry run, and is
 *    idempotent and bounded (`--limit`, `--max-usd`, spaced deliveries).
 */
import { randomUUID } from "node:crypto";
import {
  adminCtx,
  anonymousCtx,
  ConflictError,
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  ForbiddenError,
  type ItemRef,
  type ItemType,
  itemActorId,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { itemFlavourProfiles, outbox } from "@cellar-assistant/db";
import { and, eq, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import type {
  DecisionAnswer,
  DecisionRequest,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import type { ImageLoader } from "../lib/ai/images.ts";
import type { DbOrTx } from "../lib/db.ts";
import { unconfiguredDecider } from "../lib/decisions.ts";
import {
  activate,
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import {
  enqueueFlavourBackfill,
  estimateProfileUsd,
  FLAVOUR_NULL_FLOOR,
  FlavourProfileActor,
  flavourQuestions,
} from "./flavour-profile-actor.ts";
import { ItemActor } from "./item-actor.ts";

const daprClient = (): DaprClient =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

const SYSTEM = systemCtx("outbox:test");

/* -------------------------------------------------------------------------- */
/* Fakes                                                                       */
/* -------------------------------------------------------------------------- */

/** A score answer whose argmax is `level` at probability `p`. */
const scored = (level: number, p: number): DecisionAnswer => {
  const rest = (1 - p) / 4;
  const probabilities = [0, 1, 2, 3, 4].map((i) => (i === level ? p : rest));
  return {
    type: "score",
    value: level,
    expected: level,
    probabilities,
    confidence: p,
  };
};

type FakeDecider = {
  readonly decider: () => MeteredDecider;
  readonly requests: DecisionRequest[];
};

/** Answers every question with `answer(axisId)`, and records each request. */
const fakeDecider = (
  answer: (axisId: string) => DecisionAnswer = () => scored(3, 0.8),
  before?: () => Promise<void>,
): FakeDecider => {
  const requests: DecisionRequest[] = [];
  const decider: MeteredDecider = () => ({
    name: "gemini-decisions",
    decide: async (request) => {
      requests.push(request);
      await before?.();
      return {
        answers: Object.fromEntries(
          Object.keys(request.questions).map((key) => [key, answer(key)]),
        ),
        inputTokens: 0,
        model: "fake-decision-1",
      };
    },
  });
  return { decider: () => decider, requests };
};

const noImages: ImageLoader = async () => [];

/** A 1×1 PNG's signature is all `detectImageMime` reads. */
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

const profileActor = (
  db: DbOrTx,
  ref: ItemRef | string,
  decider: () => MeteredDecider,
  loadImages: ImageLoader = noImages,
): Promise<FlavourProfileActor> =>
  activate(
    new FlavourProfileActor(
      daprClient(),
      new ActorId(typeof ref === "string" ? ref : itemActorId(ref)),
      db,
      decider,
      loadImages,
    ),
  );

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

/** One catalogue item inserted directly; the actor reads the row, nothing more. */
const seedItem = async (
  db: DbOrTx,
  creator: string,
  type: "BEER" | "SPIRIT" | "TEA" = "BEER",
  name = `Flavour Fixture ${randomUUID().slice(0, 8)}`,
): Promise<ItemRef> => {
  const onboarding = randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboarding}::uuid, ${creator}::uuid, ${type})`);
  const id = randomUUID();
  if (type === "SPIRIT") {
    await db.execute(sql`
      insert into public.spirit_type (value) values ('BOURBON') on conflict do nothing`);
    await db.execute(sql`
      insert into public.spirits (id, name, created_by_id, item_onboarding_id, type)
      values (${id}::uuid, ${name}, ${creator}::uuid, ${onboarding}::uuid, 'BOURBON')`);
  } else if (type === "TEA") {
    await db.execute(sql`
      insert into public.teas (id, name, created_by_id, item_onboarding_id)
      values (${id}::uuid, ${name}, ${creator}::uuid, ${onboarding}::uuid)`);
  } else {
    await db.execute(sql`
      insert into public.beers (id, name, created_by_id, item_onboarding_id)
      values (${id}::uuid, ${name}, ${creator}::uuid, ${onboarding}::uuid)`);
  }
  return { type, id };
};

const seedPublicImage = async (
  db: DbOrTx,
  creator: string,
  ref: ItemRef,
): Promise<string> => {
  const fileId = randomUUID();
  await db.execute(sql`
    insert into public.files (id, bucket, key, uploaded_by, verified_at)
    values (${fileId}::uuid, 'cellar-files', ${`item-image/${fileId}`},
            ${creator}::uuid, now())`);
  await db.execute(sql`
    insert into public.item_image (user_id, file_id, is_public, beer_id)
    values (${creator}::uuid, ${fileId}::uuid, true, ${ref.id}::uuid)`);
  return fileId;
};

const rowsFor = async (db: DbOrTx, ref: ItemRef) =>
  db
    .select()
    .from(itemFlavourProfiles)
    .where(
      ref.type === "BEER"
        ? eq(itemFlavourProfiles.beerId, ref.id)
        : ref.type === "TEA"
          ? eq(itemFlavourProfiles.teaId, ref.id)
          : eq(itemFlavourProfiles.spiritId, ref.id),
    );

const insertProfile = async (
  db: DbOrTx,
  ref: ItemRef,
  lexiconVersion: number,
  model = "older-model",
): Promise<void> => {
  await db.insert(itemFlavourProfiles).values({
    ...(ref.type === "BEER" ? { beerId: ref.id } : { spiritId: ref.id }),
    axes: {},
    lexiconVersion,
    model,
  });
};

const { skip } = await resolveTestDatabase();
afterAll(closeTestDb);

/* -------------------------------------------------------------------------- */

describe("flavourQuestions / estimateProfileUsd (pure)", () => {
  it("asks one five-level score question per axis of the type", () => {
    for (const type of ["BEER", "WINE", "SPIRIT", "COFFEE"] as ItemType[]) {
      const questions = flavourQuestions(type);
      expect(Object.keys(questions)).toEqual(
        FLAVOUR_AXES[type].map((axis) => axis.id),
      );
      for (const axis of FLAVOUR_AXES[type]) {
        const q = questions[axis.id];
        expect(q?.type).toBe("score");
        if (q?.type === "score") expect(q.levels).toEqual([...axis.levels]);
      }
    }
  });

  it("asks tea in its prompt wording (lexicon v2, L48), every other type in its display wording", () => {
    const tea = flavourQuestions("TEA");
    for (const axis of FLAVOUR_AXES.TEA) {
      expect(axis.prompt).toBeDefined();
      const q = tea[axis.id];
      expect(q?.type).toBe("score");
      expect(q?.instructions.startsWith(`${axis.prompt} of this tea,`)).toBe(
        true,
      );
      if (q?.type === "score") expect(q.levels).toEqual(axis.promptLevels);
    }
    const strength = tea.strength;
    expect(strength?.instructions).toContain(
      "Strength and body of the brewed cup",
    );
    for (const type of ["WINE", "BEER", "SPIRIT", "COFFEE", "SAKE"] as const) {
      for (const axis of FLAVOUR_AXES[type]) {
        expect(axis.prompt).toBeUndefined();
        expect(axis.promptLevels).toBeUndefined();
      }
    }
  });

  it("names the floor once, at 0.5 (L47, re-tuned for decision-2)", () => {
    expect(FLAVOUR_NULL_FLOOR).toBe(0.5);
  });

  it("costs a fraction of a cent, more with a photo", () => {
    const text = estimateProfileUsd("BEER", false);
    expect(text).toBeGreaterThan(0);
    expect(text).toBeLessThan(0.001);
    expect(estimateProfileUsd("BEER", true)).toBeGreaterThan(text);
  });
});

describe.skipIf(skip)("FlavourProfileActor (decisions build, part F)", () => {
  it("is entity-category", () => {
    expect(FlavourProfileActor.category).toBe("entity");
  });

  it("a request can never compute — refused before anything is read or asked", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const fake = fakeDecider();
      const actor = await profileActor(db, ref, fake.decider);
      await expect(
        actor.compute(userCtx(user, "r"), { reason: "create" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        actor.compute(anonymousCtx("r"), { reason: "create" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect(fake.requests).toEqual([]);
      expect(await rowsFor(db, ref)).toEqual([]);
    });
  });

  it("computes from a fake decider: one score per axis, the argmax and its p, nulls below 0.5", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user, "BEER", "Guinness Draught");
      const [first, second, ...rest] = FLAVOUR_AXES.BEER;
      const fake = fakeDecider((axis) =>
        axis === first?.id
          ? scored(4, 0.9)
          : axis === second?.id
            ? scored(1, 0.49)
            : scored(2, 0.5),
      );
      const actor = await profileActor(db, ref, fake.decider);
      const outcome = await actor.compute(SYSTEM, { reason: "create" });
      expect(outcome).toEqual({
        status: "computed",
        axes: FLAVOUR_AXES.BEER.length,
        nulls: 1,
        model: "fake-decision-1",
      });

      expect(fake.requests).toHaveLength(1);
      const [request] = fake.requests;
      expect(Object.keys(request?.questions ?? {})).toEqual(
        FLAVOUR_AXES.BEER.map((axis) => axis.id),
      );
      const text = request?.input.find((block) => block.kind === "text");
      expect(text?.kind === "text" && text.text).toContain("Guinness Draught");

      const [row] = await rowsFor(db, ref);
      expect(row?.lexiconVersion).toBe(FLAVOUR_LEXICON_VERSION);
      expect(row?.model).toBe("fake-decision-1");
      expect(row?.axes).toMatchObject({
        [first?.id ?? ""]: { level: 4, p: 0.9 },
        // 0.49 < 0.5: not known well enough.
        [second?.id ?? ""]: { level: null, p: 0.49 },
        // Exactly the floor is kept.
        [rest[0]?.id ?? ""]: { level: 2, p: 0.5 },
      });

      // The read: in lexicon order, level only.
      expect(await actor.profile(userCtx(user, "r"))).toEqual({
        lexiconVersion: FLAVOUR_LEXICON_VERSION,
        axes: FLAVOUR_AXES.BEER.map((axis) => ({
          axis: axis.id,
          level: axis.id === first?.id ? 4 : axis.id === second?.id ? null : 2,
        })),
      });
    });
  });

  it("sends tea's prompt wording and beer's v1 wording; answers still map to axis id and level index", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const tea = await seedItem(db, user, "TEA", "Dragonwell");
      const beer = await seedItem(db, user, "BEER", "Guinness Draught");
      const fake = fakeDecider((axis) =>
        axis === "grassy" ? scored(4, 0.7) : scored(1, 0.6),
      );
      await (
        await profileActor(db, tea, fake.decider)
      ).compute(SYSTEM, {
        reason: "create",
      });
      await (
        await profileActor(db, beer, fake.decider)
      ).compute(SYSTEM, {
        reason: "create",
      });
      expect(fake.requests).toHaveLength(2);
      const [teaRequest, beerRequest] = fake.requests;

      const grassy = teaRequest?.questions.grassy;
      expect(grassy?.instructions).toMatch(
        /^Fresh green, vegetal taste \(cut grass, spinach, seaweed, steamed greens\) of this tea,/,
      );
      expect(grassy?.type === "score" && grassy.levels).toEqual([
        "Not vegetal at all",
        "A hint of fresh green",
        "Somewhat vegetal",
        "Clearly grassy and vegetal",
        "Intensely grassy, like seaweed or spinach",
      ]);

      const bitterness = beerRequest?.questions.bitterness;
      expect(bitterness?.instructions).toMatch(/^Bitterness of this beer,/);
      expect(bitterness?.type === "score" && bitterness.levels).toEqual([
        "Not bitter at all",
        "A little bitter",
        "Moderately bitter",
        "Very bitter",
        "Intensely bitter",
      ]);

      const [teaRow] = await rowsFor(db, tea);
      expect(teaRow?.lexiconVersion).toBe(2);
      expect(teaRow?.axes).toMatchObject({
        grassy: { level: 4, p: 0.7 },
        strength: { level: 1, p: 0.6 },
      });
      // The read shows the axis ids; the app labels them with the short words.
      expect(
        await (
          await profileActor(db, tea, fake.decider)
        ).profile(userCtx(user, "r")),
      ).toEqual({
        lexiconVersion: 2,
        axes: FLAVOUR_AXES.TEA.map((axis) => ({
          axis: axis.id,
          level: axis.id === "grassy" ? 4 : 1,
        })),
      });
    });
  });

  it("is lexicon version 2 (L48)", () => {
    expect(FLAVOUR_LEXICON_VERSION).toBe(2);
  });

  it("skips a row already at the current lexicon version, with no model call", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      await insertProfile(db, ref, FLAVOUR_LEXICON_VERSION, "kept-model");
      const fake = fakeDecider();
      const actor = await profileActor(db, ref, fake.decider);
      expect(await actor.compute(SYSTEM, { reason: "backfill" })).toEqual({
        status: "skipped",
        reason: "current",
      });
      expect(fake.requests).toEqual([]);
      const [row] = await rowsFor(db, ref);
      expect(row?.model).toBe("kept-model");
    });
  });

  it("never rewrites a current row, even when a racing delivery wrote it during the call", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      // The other delivery lands while this one is waiting on the model.
      const fake = fakeDecider(
        () => scored(0, 0.99),
        () => insertProfile(db, ref, FLAVOUR_LEXICON_VERSION, "first-writer"),
      );
      const actor = await profileActor(db, ref, fake.decider);
      await actor.compute(SYSTEM, { reason: "create" });
      const rows = await rowsFor(db, ref);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.model).toBe("first-writer");
    });
  });

  it("recomputes a row from an older lexicon version, in place", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      // Version 1: every row written before tea's v2 wording (L48).
      await insertProfile(db, ref, 1);
      const fake = fakeDecider();
      const actor = await profileActor(db, ref, fake.decider);
      // An older profile is not shown.
      expect(await actor.profile(userCtx(user, "r"))).toBeNull();
      expect((await actor.compute(SYSTEM, { reason: "backfill" })).status).toBe(
        "computed",
      );
      const rows = await rowsFor(db, ref);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.lexiconVersion).toBe(FLAVOUR_LEXICON_VERSION);
      expect(rows[0]?.model).toBe("fake-decision-1");
    });
  });

  it("unconfigured: writes nothing and throws nothing (L5)", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const actor = await profileActor(db, ref, () =>
        unconfiguredDecider("flavour_profile_decision"),
      );
      expect(await actor.compute(SYSTEM, { reason: "create" })).toEqual({
        status: "unconfigured",
      });
      expect(await rowsFor(db, ref)).toEqual([]);
      expect(await actor.profile(userCtx(user, "r"))).toBeNull();
    });
  });

  it("any other decider failure fails the delivery, so the outbox retries", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const failing: MeteredDecider = () => ({
        name: "gemini-decisions",
        decide: async () => {
          throw new ConflictError("402 from the provider", "AI_BILLING");
        },
      });
      const actor = await profileActor(db, ref, () => failing);
      await expect(
        actor.compute(SYSTEM, { reason: "create" }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsFor(db, ref)).toEqual([]);
    });
  });

  it("a malformed answer fails the delivery and stores nothing", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const fake = fakeDecider(() => ({
        type: "noul",
        value: true,
        probability: 0.9,
        confidence: 0.9,
      }));
      const actor = await profileActor(db, ref, fake.decider);
      await expect(
        actor.compute(SYSTEM, { reason: "create" }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsFor(db, ref)).toEqual([]);
    });
  });

  it("writes only its own item's row — never another item's, never another type's", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const mine = await seedItem(db, user, "BEER");
      const other = await seedItem(db, user, "BEER");
      // Same uuid, other type: the key's type decides the column.
      const spirit = await seedItem(db, user, "SPIRIT");
      const fake = fakeDecider();
      await (
        await profileActor(db, mine, fake.decider)
      ).compute(SYSTEM, {
        reason: "create",
      });
      expect(await rowsFor(db, mine)).toHaveLength(1);
      expect(await rowsFor(db, other)).toEqual([]);
      expect(await rowsFor(db, spirit)).toEqual([]);
      const [row] = await rowsFor(db, mine);
      expect(row?.spiritId).toBeNull();
      expect(row?.beerId).toBe(mine.id);

      // A spirit key with a beer's id names no item: nothing to write.
      const crossed = await profileActor(db, `spirit:${mine.id}`, fake.decider);
      expect(await crossed.compute(SYSTEM, { reason: "create" })).toEqual({
        status: "skipped",
        reason: "gone",
      });
      expect(await rowsFor(db, { type: "SPIRIT", id: mine.id })).toEqual([]);

      // A key that is not an item at all is refused.
      for (const key of ["generic:abc", "not-a-key"]) {
        const bad = await profileActor(db, key, fake.decider);
        await expect(
          bad.compute(SYSTEM, { reason: "create" }),
        ).rejects.toBeInstanceOf(ValidationError);
      }
    });
  });

  it("an item that is gone is skipped with no model call", async () => {
    await withTestDb(async (db) => {
      const fake = fakeDecider();
      const actor = await profileActor(
        db,
        { type: "BEER", id: randomUUID() },
        fake.decider,
      );
      expect(await actor.compute(SYSTEM, { reason: "create" })).toEqual({
        status: "skipped",
        reason: "gone",
      });
      expect(fake.requests).toEqual([]);
    });
  });

  it("sends the newest public photo at low resolution; a photo that fails to load is left out", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const fileId = await seedPublicImage(db, user, ref);
      const asked: string[][] = [];
      const fake = fakeDecider();
      await (
        await profileActor(db, ref, fake.decider, async (_ctx, ids) => {
          asked.push([...ids]);
          return [PNG];
        })
      ).compute(SYSTEM, { reason: "create" });
      expect(asked).toEqual([[fileId]]);
      const image = fake.requests[0]?.input.find((b) => b.kind === "image");
      expect(image).toMatchObject({
        kind: "image",
        mimeType: "image/png",
        resolution: "low",
      });

      const other = await seedItem(db, user);
      await seedPublicImage(db, user, other);
      const second = fakeDecider();
      const outcome = await (
        await profileActor(db, other, second.decider, async () => {
          throw new Error("no such object");
        })
      ).compute(SYSTEM, { reason: "create" });
      expect(outcome.status).toBe("computed");
      expect(second.requests[0]?.input.map((block) => block.kind)).toEqual([
        "text",
      ]);
    });
  });

  it("profile: signed-in callers only; an admin may compute (the repair path)", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const ref = await seedItem(db, user);
      const actor = await profileActor(db, ref, fakeDecider().decider);
      await expect(actor.profile(anonymousCtx("r"))).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(await actor.profile(userCtx(user, "r"))).toBeNull();
      expect(
        (await actor.compute(adminCtx(user, "r"), { reason: "backfill" }))
          .status,
      ).toBe("computed");
    });
  });
});

describe.skipIf(skip)("the create trigger (F.3, L22)", () => {
  it("ItemActor.create enqueues FlavourProfileActor.compute at the item's own key, in the same transaction", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const onboarding = randomUUID();
      await db.execute(sql`
        insert into public.item_onboardings (id, user_id, item_type)
        values (${onboarding}::uuid, ${user}::uuid, 'BEER')`);
      await db.execute(sql`
        insert into public.beer_style (value) values ('ALTBIER') on conflict do nothing`);
      const ref: ItemRef = { type: "BEER", id: randomUUID() };
      const item = await activate(
        new ItemActor(daprClient(), new ActorId(itemActorId(ref)), db),
      );
      await item.create(userCtx(user, "create"), {
        name: "Trigger Beer",
        itemOnboardingId: onboarding,
        beer: { style: "ALTBIER" },
      });
      const rows = await db
        .select({ method: outbox.method, payload: outbox.payload })
        .from(outbox)
        .where(
          and(
            eq(outbox.targetActor, "FlavourProfileActor"),
            eq(outbox.targetId, itemActorId(ref)),
          ),
        );
      expect(rows).toEqual([
        { method: "compute", payload: { reason: "create" } },
      ]);
    });
  });
});

describe.skipIf(skip)("enqueueFlavourBackfill (F.4, L44)", () => {
  const pendingFor = async (db: DbOrTx, ref: ItemRef) =>
    db
      .select({ runAfter: outbox.runAfter, payload: outbox.payload })
      .from(outbox)
      .where(
        and(
          eq(outbox.targetActor, "FlavourProfileActor"),
          eq(outbox.targetId, itemActorId(ref)),
          eq(outbox.method, "compute"),
        ),
      );

  it("dry run: counts stale items and enqueues nothing", async () => {
    await withTestDb(async (db) => {
      const before = await enqueueFlavourBackfill(db, { dryRun: true });
      const user = await seedUser(db);
      const stale = await seedItem(db, user);
      const older = await seedItem(db, user);
      await insertProfile(db, older, FLAVOUR_LEXICON_VERSION - 1);
      const current = await seedItem(db, user);
      await insertProfile(db, current, FLAVOUR_LEXICON_VERSION);

      const after = await enqueueFlavourBackfill(db, { dryRun: true });
      // The new item and the older-lexicon one; never the current one.
      expect(after.stale - before.stale).toBe(2);
      expect(
        (after.staleByType.BEER ?? 0) - (before.staleByType.BEER ?? 0),
      ).toBe(2);
      expect(after.dryRun).toBe(true);
      expect(after.scheduled).toBe(after.stale);
      expect(after.estimatedUsd).toBeGreaterThan(0);
      for (const ref of [stale, older, current]) {
        expect(await pendingFor(db, ref)).toEqual([]);
      }
    });
  });

  it("enqueues each stale item once, spaced apart, and a re-run adds nothing", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const a = await seedItem(db, user);
      const b = await seedItem(db, user);
      const current = await seedItem(db, user);
      await insertProfile(db, current, FLAVOUR_LEXICON_VERSION);

      const first = await enqueueFlavourBackfill(db, { intervalMs: 60_000 });
      expect(first.dryRun).toBe(false);
      expect(first.scheduled).toBe(first.stale);
      const [rowA] = await pendingFor(db, a);
      const [rowB] = await pendingFor(db, b);
      expect(rowA?.payload).toEqual({ reason: "backfill" });
      expect(rowB).toBeDefined();
      expect(await pendingFor(db, current)).toEqual([]);
      // Spaced: no two deliveries share a `run_after`.
      expect(rowA?.runAfter?.getTime()).not.toBe(rowB?.runAfter?.getTime());

      await enqueueFlavourBackfill(db, { intervalMs: 60_000 });
      expect(await pendingFor(db, a)).toHaveLength(1);
      expect(await pendingFor(db, b)).toHaveLength(1);
    });
  });

  it("stops at --limit and before --max-usd", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      await seedItem(db, user);
      await seedItem(db, user);
      const limited = await enqueueFlavourBackfill(db, {
        dryRun: true,
        limit: 1,
      });
      expect(limited.scheduled).toBe(1);
      expect(limited.stoppedBy).toBe("limit");

      const one = estimateProfileUsd("BEER", false);
      const capped = await enqueueFlavourBackfill(db, {
        dryRun: true,
        maxUsd: one * 0.5,
      });
      expect(capped.scheduled).toBe(0);
      expect(capped.stoppedBy).toBe("max-usd");
    });
  });
});
