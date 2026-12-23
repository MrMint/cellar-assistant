/**
 * `ItemOnboardingActor` against a real Postgres (B2).
 *
 * The load-bearing test here is **"`confirm` re-delivered twice creates one
 * item, one brand link, one cellar item"** (§6 B2's acceptance). It is not
 * asserted against stubs: the outbox rows `confirm` writes are read back and
 * dispatched to real in-process `ItemActor` / `CellarActor` instances sharing
 * the test's transaction — which is what the drainer does, minus the sidecar.
 *
 * The second load-bearing one is `start`: the AI provider is an injected seam
 * (`../lib/item-defaults.ts`), so the whole flow is exercised without
 * credentials, and the failure path — no provider configured — is a
 * `ConflictError` rather than a 500.
 */
import { randomUUID } from "node:crypto";
import type { Ctx } from "@cellar-assistant/contracts";
import {
  actorMethodTimeout,
  adminCtx,
  CATALOG_CANDIDATES_KEY,
  ConflictError,
  DRAFT_IMAGE_BATCH_MAX_IDS,
  DUPLICATE_CHECKED_KEY,
  draftBottleId,
  draftImageBatchActorId,
  duplicateCheckedOf,
  ForbiddenError,
  ItemOnboardingActorDescriptor,
  isSureMatch,
  NotFoundError,
  onboardingCandidatesOf,
  systemCtx,
  toFinishReasonOf,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { files, friends, outbox } from "@cellar-assistant/db";
import { asc, eq, sql } from "@cellar-assistant/db/orm";
import { isOwner } from "@cellar-assistant/policy";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it, vi } from "vitest";
import { aiDecisionTimeoutMs } from "../lib/ai/config.ts";
import type {
  DecisionRequest,
  DecisionResponse,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import type { ImageLoader } from "../lib/ai/images.ts";
import type { DbOrTx } from "../lib/db.ts";
import { derivedUuid } from "../lib/derived-uuid.ts";
import type { VerifyFile } from "../lib/file-verification.ts";
import type {
  ItemDefaultsProvider,
  ItemDefaultsRequest,
  ItemDefaultsResult,
} from "../lib/item-defaults.ts";
import { unconfiguredItemDefaults } from "../lib/item-defaults.ts";
import {
  activate,
  closeTestDb,
  createActor,
  deliveryCtx,
  refusalOf,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { CellarActor } from "./cellar-actor.ts";
import { DraftsCollectionActor } from "./drafts-collection-actor.ts";
import { ItemActor } from "./item-actor.ts";
import type {
  BarcodeEnsurer,
  BrandResolver,
  ImageSigner,
} from "./item-onboarding-actor.ts";
import {
  CANDIDATE_SPREAD,
  DUPLICATE_NONE,
  ItemOnboardingActor,
  labelReadDeadlineMs,
  pickCandidates,
  readFailureOf,
  rerankCandidates,
  sameVintage,
} from "./item-onboarding-actor.ts";

/** How many more bottles the outbox takes before it refuses one. */
let bottlesQueueable = Number.POSITIVE_INFINITY;
vi.mock("../lib/outbox.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/outbox.ts")>();
  return {
    ...real,
    enqueueOutbox: (...args: Parameters<typeof real.enqueueOutbox>) => {
      if (args[1].method === "addItem") {
        if (bottlesQueueable <= 0) return Promise.reject(new Error("refused"));
        bottlesQueueable -= 1;
      }
      return real.enqueueOutbox(...args);
    },
  };
});

const daprClient = (): DaprClient =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

const fakeDefaults: ItemDefaultsResult = {
  defaults: { name: "Château Test", vintage: "2019-01-01", style: "RED" },
  raw: '{"name":"Château Test"}',
  model: "test-vision-1",
  confidence: 0.82,
  brandName: "Château Test",
};

const provider = (result = fakeDefaults): ItemDefaultsProvider => {
  const fn: ItemDefaultsProvider & { calls: number } = Object.assign(
    async () => {
      fn.calls += 1;
      return result;
    },
    { calls: 0 },
  );
  return fn;
};

/** Like `provider`, but keeps the requests so the ids the model saw can be asserted. */
const recordingProvider = (): ItemDefaultsProvider & {
  seen: ItemDefaultsRequest[];
} => {
  const seen: ItemDefaultsRequest[] = [];
  const fn: ItemDefaultsProvider = async (_ctx, request) => {
    seen.push(request);
    return fakeDefaults;
  };
  return Object.assign(fn, { seen });
};

/**
 * `FileActor.verify` without a sidecar, modelling **both** of its checks —
 * `verified_at` and `#requireUploaderOrBypass` — exactly as
 * `recipe-photo-job-actor.test.ts` does. Reading the real `files` row rather
 * than answering a constant is the point: the fixture decides, so a test passes
 * because its seed is right and not because the fake always says yes.
 */
const dbVerifyFile =
  (db: DbOrTx): VerifyFile =>
  async (ctx, fileId) => {
    const [row] = await db
      .select({ verifiedAt: files.verifiedAt, uploadedBy: files.uploadedBy })
      .from(files)
      .where(eq(files.id, fileId));
    if (row === undefined) throw new NotFoundError(`file ${fileId} not found`);
    if (!isOwner(ctx, row.uploadedBy)) {
      throw new ForbiddenError(`file ${fileId} is not yours`);
    }
    return { id: fileId, verifiedAt: row.verifiedAt?.toISOString() ?? null };
  };

const newOnboardingActor = (
  id: string,
  db: DbOrTx,
  defaultsProvider: ItemDefaultsProvider = unconfiguredItemDefaults,
  ensureBarcode: BarcodeEnsurer = async (_ctx, code) => ({ code }),
  resolveBrand: BrandResolver = async () => {
    throw new Error("no BrandRegistryActor in this test");
  },
  verifyFile?: VerifyFile,
): ItemOnboardingActor =>
  new ItemOnboardingActor(
    daprClient(),
    new ActorId(id),
    db,
    defaultsProvider,
    ensureBarcode,
    resolveBrand,
    verifyFile ?? dbVerifyFile(db),
  );

/* -------------------------------------------------------------------------- */
/* An in-process outbox drainer                                                */
/* -------------------------------------------------------------------------- */

/**
 * Deliver every pending `outbox` row, in `seq` order, to a real actor sharing
 * this transaction — the drainer's behaviour without the sidecar hop
 * (`OutboxActor.deliver` invokes exactly `method(testDelivery("<id>"),
 * payload)`).
 *
 * A row whose target is not yet created fails and is *retried on the next
 * pass*, which is how the create → linkBrand → addItem chain converges even if
 * ordering is disturbed. `passes` bounds that.
 */
const drain = async (db: DbOrTx, passes = 3): Promise<number> => {
  let delivered = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    const rows = await db
      .select()
      .from(outbox)
      .where(eq(outbox.status, "pending"))
      .orderBy(asc(outbox.seq));
    if (rows.length === 0) break;
    for (const row of rows) {
      const ctx = deliveryCtx(row.id);
      const payload = row.payload as Record<string, unknown>;
      try {
        if (row.method === "regenerateVector") {
          // `ItemActor.create` enqueues one of these. Delivering it would
          // reach the real `EmbeddingActor` seam — a sidecar call this
          // harness has no sidecar for, and not what this file is testing.
          // `item-actor.test.ts` covers it directly.
          await db
            .update(outbox)
            .set({ status: "delivered" })
            .where(eq(outbox.id, row.id));
          continue;
        }
        if (row.targetActor === "ItemActor") {
          const actor = await activate(
            new ItemActor(daprClient(), new ActorId(row.targetId), db),
          );
          await (
            actor as unknown as Record<
              string,
              (c: unknown, p: unknown) => Promise<unknown>
            >
          )[row.method]?.(ctx, payload);
        } else if (row.targetActor === "CellarActor") {
          const actor = await activate(
            new CellarActor(daprClient(), new ActorId(row.targetId), db),
          );
          await (
            actor as unknown as Record<
              string,
              (c: unknown, p: unknown) => Promise<unknown>
            >
          )[row.method]?.(ctx, payload);
        } else {
          // `regenerateVector` targets ItemActor too; anything else in this
          // test would be a bug in the test, not the actor.
          throw new Error(`unexpected outbox target ${row.targetActor}`);
        }
        await db
          .update(outbox)
          .set({ status: "delivered" })
          .where(eq(outbox.id, row.id));
        delivered += 1;
      } catch {
        // Left pending for the next pass, exactly as backoff would.
      }
    }
  }
  return delivered;
};

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const seedReferenceValues = async (db: DbOrTx): Promise<void> => {
  await db.execute(
    sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
  );
};

const seedCellar = async (db: DbOrTx, createdById: string): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.cellars (id, name, created_by_id, privacy)
    values (${id}::uuid, 'Cellar', ${createdById}::uuid, 'PRIVATE'::permission_type)
  `);
  return id;
};

/** A label photo whose bytes landed — `verified_at` stamped, as `FileActor.verify` leaves it. */
const seedVerifiedFile = async (
  db: DbOrTx,
  uploadedBy: string,
): Promise<string> => {
  const [row] = await db
    .insert(files)
    .values({
      key: `labels/${randomUUID()}.jpg`,
      uploadedBy,
      verifiedAt: new Date(),
    })
    .returning({ id: files.id });
  if (row === undefined) throw new Error("seedVerifiedFile: no row");
  return row.id;
};

/**
 * What `createUploadTarget` leaves behind before any bytes move: a real row, a
 * real FK target, and nothing in the bucket. This is the id an attacker has.
 */
const seedUnverifiedFile = async (
  db: DbOrTx,
  uploadedBy: string,
): Promise<string> => {
  const [row] = await db
    .insert(files)
    .values({ key: `labels/${randomUUID()}.jpg`, uploadedBy })
    .returning({ id: files.id });
  if (row === undefined) throw new Error("seedUnverifiedFile: no row");
  return row.id;
};

const onboardingRows = async (db: DbOrTx, id: string) =>
  (
    await db.execute<{ id: string }>(
      sql`select id from public.item_onboardings where id = ${id}::uuid`,
    )
  ).rows;

/**
 * A `BrandRegistryActor.resolve` stand-in: find-or-create by
 * `lower(trim(name))`, which is exactly what the real registry guarantees
 * (B3). Its idempotency is the reason a redelivered `confirm` cannot make a
 * second brand.
 */
const brandRegistry =
  (db: DbOrTx): BrandResolver =>
  async (_ctx, name) => {
    const normalized = name.trim().toLowerCase();
    const found = await db.execute<{ id: string }>(
      sql`select id from public.brands where lower(trim(name)) = ${normalized} limit 1`,
    );
    const existing = found.rows[0]?.id;
    if (existing !== undefined) return { id: existing };
    const id = randomUUID();
    await db.execute(
      sql`insert into public.brands (id, name) values (${id}::uuid, ${name.trim()})`,
    );
    return { id };
  };

const countOf = async (db: DbOrTx, query: ReturnType<typeof sql>) => {
  const rows = await db.execute<{ count: string }>(query);
  return Number(rows.rows[0]?.count ?? "0");
};

/**
 * Park everything already pending in `outbox`.
 *
 * `outbox` is a real table in a database other suites — and the running compose
 * stack — commit to, so `drain` and the two "exactly these rows are pending"
 * assertions below would otherwise pick up somebody else's row and fail for a
 * reason that has nothing to do with this file. Everything here is rolled back,
 * so parking costs nothing, and it happens *inside* the test transaction, so
 * the running host never sees it. Same helper, same reason, as
 * `user-actor.test.ts`.
 */
const quiesceOutbox = async (db: DbOrTx): Promise<void> => {
  await db
    .update(outbox)
    .set({ status: "delivered" })
    .where(eq(outbox.status, "pending"));
};

/** `withTestDb`, with the queue quiesced first. */
const withOnboardingDb = <T>(fn: (db: DbOrTx) => Promise<T>): Promise<T> =>
  withTestDb(async (db) => {
    await quiesceOutbox(db);
    return fn(db);
  });

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("ItemOnboardingActor (B2)", () => {
  afterAll(closeTestDb);

  it("is an entity actor per §8.3", () => {
    expect(ItemOnboardingActor.category).toBe("entity");
  });

  /* ------------------------------------------------------------------ */
  /* start — the AI seam                                                 */
  /* ------------------------------------------------------------------ */

  describe("start (§8.5: the AI call runs in this actor's turn)", () => {
    it("creates the row and stores the model's proposal", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const ai = provider();
        const actor = await activate(newOnboardingActor(randomUUID(), db, ai));

        const dto = await actor.start(userCtx(user, "r"), {
          itemType: "WINE",
          barcode: "0000000000010",
        });
        expect(dto.status).toBe("COMPLETED");
        expect(dto.itemType).toBe("WINE");
        expect(dto.aiModel).toBe("test-vision-1");
        expect(dto.confidence).toBeCloseTo(0.82);
        expect(JSON.parse(dto.defaults ?? "{}")).toMatchObject({
          name: "Château Test",
        });
      });
    });

    it("F-77: keeps the kind the label read found, so the kind can follow the shot", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        // Another kind's label: the seam keeps no values and names the kind,
        // and its raw completion (stored as `raw_defaults`) says so too.
        const ai = provider({
          defaults: {},
          raw: '```json\n{"imageDescription":"a beer can","labelIsLegible":true,"labelItemType":"BEER"}\n```',
          model: "test-vision-1",
          confidence: 0,
          brandName: null,
          detectedItemType: "BEER",
        });
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, ai));
        const dto = await actor.start(userCtx(user, "r"), { itemType: "WINE" });
        expect(dto.itemType).toBe("WINE");
        expect(dto.detectedItemType).toBe("BEER");
        // Stored, not only returned: a fresh activation reads it back.
        const again = await activate(newOnboardingActor(id, db, ai));
        expect((await again.get(userCtx(user, "r2"))).detectedItemType).toBe(
          "BEER",
        );

        // A read that named no kind (or an older row) reads null.
        const plain = await activate(
          newOnboardingActor(randomUUID(), db, provider()),
        );
        expect(
          (await plain.start(userCtx(user, "r3"), { itemType: "WINE" }))
            .detectedItemType,
        ).toBeNull();
      });
    });

    it("is idempotent: a retry after a completed extraction does not call the model again", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const ai = provider() as ItemDefaultsProvider & { calls: number };
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, ai));

        await actor.start(userCtx(user, "r"), { itemType: "WINE" });
        expect(ai.calls).toBe(1);
        await actor.start(userCtx(user, "r"), { itemType: "WINE" });
        expect(ai.calls).toBe(1);
      });
    });

    it("answers a closed session as it stands: no model call, no reopening", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const ai = provider() as ItemDefaultsProvider & { calls: number };
        const confirmed = randomUUID();
        await (
          await activate(newOnboardingActor(confirmed, db, ai))
        ).start(userCtx(user, "r"), { itemType: "WINE" });
        await db.execute(
          sql`update public.item_onboardings set status = 'CONFIRMED' where id = ${confirmed}::uuid`,
        );
        const matched = randomUUID();
        const matchedActor = await activate(
          newOnboardingActor(matched, db, ai),
        );
        await matchedActor.start(userCtx(user, "r"), { itemType: "WINE" });
        await matchedActor.closeAsMatched(userCtx(user, "r"));
        expect(ai.calls).toBe(2);

        // X05's `?draft=` resume asks again, with no label ids at all.
        const again = await (
          await activate(newOnboardingActor(confirmed, db, ai))
        ).start(userCtx(user, "r2"), { itemType: "WINE" });
        expect(again.status).toBe("CONFIRMED");
        expect(
          (
            await (
              await activate(newOnboardingActor(matched, db, ai))
            ).start(userCtx(user, "r2"), { itemType: "WINE" })
          ).status,
        ).toBe("MATCHED");
        expect(ai.calls).toBe(2);
      });
    });

    it("H-43: start keeps the caller's own cellar and refuses another user's", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const other = await seedUser(db);
        const mine = await seedCellar(db, user);
        const theirs = await seedCellar(db, other);

        const refused = randomUUID();
        await expect(
          (await activate(newOnboardingActor(refused, db))).start(
            userCtx(user, "r"),
            { itemType: "WINE", cellarId: theirs },
          ),
        ).rejects.toThrow(NotFoundError);
        const none = await db.execute<{ id: string }>(
          sql`select id from public.item_onboardings where id = ${refused}::uuid`,
        );
        expect(none.rows).toHaveLength(0);

        // Even a read that fails keeps the cellar and the photo (H-45): the
        // draft is saved on leaving.
        const front = await seedVerifiedFile(db, user);
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db));
        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "WINE",
            cellarId: mine,
            frontLabelImageId: front,
          }),
        ).rejects.toThrow(ConflictError);
        expect(await actor.get(userCtx(user, "r"))).toMatchObject({
          cellarId: mine,
          imageId: front,
        });
      });
    });

    it("records FAILED and rethrows when the provider fails", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const id = randomUUID();
        // The default seam: no AI provider is configured in this repository.
        const actor = await activate(newOnboardingActor(id, db));
        await expect(
          actor.start(userCtx(user, "r"), { itemType: "WINE" }),
        ).rejects.toThrow(ConflictError);

        const rows = await db.execute<{
          status: string;
          defaults: unknown;
          read_failure: string | null;
        }>(
          sql`select status, defaults, read_failure from public.item_onboardings where id = ${id}::uuid`,
        );
        expect(rows.rows[0]?.status).toBe("FAILED");
        // F-79: the reader failed, not the photo; To finish says so.
        expect(rows.rows[0]?.read_failure).toBe("READER");
        // F-84 (FR-12): a refused read writes no defaults; they hold only
        // what a read produced.
        expect(rows.rows[0]?.defaults).toBeNull();
        expect((await actor.get(userCtx(user, "r"))).readFailure).toBe(
          "READER",
        );

        // F-79: saving the failed read as a draft is not a read: the reason
        // goes, so the row does not ask "What is it?" (`hasRead`).
        const saved = await actor.saveDraft(userCtx(user, "r"), {
          fields: { name: "Typed by hand" },
          confirmedFields: ["name"],
          vintageAnswer: "UNANSWERED",
        });
        expect(saved.status).toBe("NEEDS_DETAILS");
        expect(saved.defaults).toBeNull();
        expect(saved.readFailure).toBeNull();
      });
    });

    it("F-79: a failed read names the photo only when the photo was the problem", () => {
      expect(
        readFailureOf(new ConflictError("nothing on it", "NOTHING_READ")),
      ).toBe("PHOTO");
      expect(readFailureOf(new ValidationError("not an image"))).toBe("PHOTO");
      expect(
        readFailureOf(new ValidationError("a menu", "LOOKS_LIKE_MENU")),
      ).toBe("READER");
      expect(
        readFailureOf(new ConflictError("no provider", "AI_UNCONFIGURED")),
      ).toBe("READER");
      expect(readFailureOf(new Error("fetch failed"))).toBe("READER");
      expect(
        readFailureOf(new Error("the label read took longer than 30 ms")),
      ).toBe("READER");
    });

    it("F-36: a read past its deadline fails, and stays FAILED when it finishes late", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const id = randomUUID();
        // The read finishes only when the test lets it, after the deadline.
        let release = (): void => undefined;
        const released = new Promise<void>((resolve) => {
          release = resolve;
        });
        let finished: () => void = () => undefined;
        const done = new Promise<void>((resolve) => {
          finished = resolve;
        });
        const slow: ItemDefaultsProvider = async () => {
          await released;
          finished();
          return fakeDefaults;
        };
        const actor = await activate(
          new ItemOnboardingActor(
            daprClient(),
            new ActorId(id),
            db,
            slow,
            async (_ctx, code) => ({ code }),
            async () => {
              throw new Error("no BrandRegistryActor in this test");
            },
            dbVerifyFile(db),
            undefined,
            undefined,
            undefined,
            undefined,
            (method) => (method === "start" ? 30 : 0),
          ),
        );
        await expect(
          actor.start(userCtx(user, "r"), { itemType: "WINE" }),
        ).rejects.toThrow("the label read took longer than 30 ms");
        release();
        await done;
        // A turn for anything the late read would have chained after itself.
        await new Promise((resolve) => setTimeout(resolve, 50));
        const rows = await db.execute<{ status: string }>(
          sql`select status from public.item_onboardings where id = ${id}::uuid`,
        );
        expect(rows.rows).toEqual([{ status: "FAILED" }]);
      });
    });

    it("the read's deadline leaves the duplicate check its time inside start's timeout", () => {
      expect(labelReadDeadlineMs("start")).toBeLessThan(
        actorMethodTimeout(ItemOnboardingActorDescriptor, "start") -
          aiDecisionTimeoutMs(),
      );
      expect(labelReadDeadlineMs("rereadLabel")).toBeLessThan(
        actorMethodTimeout(ItemOnboardingActorDescriptor, "rereadLabel"),
      );
    });

    it("F-6: hands the router's answer to the read with a front label, and only then", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const front = await seedVerifiedFile(db, user);
        const ai = recordingProvider();
        await (
          await activate(newOnboardingActor(randomUUID(), db, ai))
        ).start(userCtx(user, "r"), {
          itemType: "WINE",
          frontLabelImageId: front,
          routedItemType: "WINE",
        });
        await (
          await activate(newOnboardingActor(randomUUID(), db, ai))
        ).start(userCtx(user, "r"), {
          itemType: "WINE",
          frontLabelImageId: front,
          routedItemType: null,
        });
        await (
          await activate(newOnboardingActor(randomUUID(), db, ai))
        ).start(userCtx(user, "r"), {
          itemType: "WINE",
          barcode: "0123456789012",
          routedItemType: "WINE",
        });
        expect(ai.seen.map((r) => r.routedItemType)).toEqual([
          "WINE",
          null,
          undefined,
        ]);
        await expect(
          (await activate(newOnboardingActor(randomUUID(), db, ai))).start(
            userCtx(user, "r"),
            {
              itemType: "WINE",
              frontLabelImageId: front,
              routedItemType: "COCKTAIL" as never,
            },
          ),
        ).rejects.toThrow(ValidationError);
      });
    });

    it("refuses an anonymous caller and a non-item type", async () => {
      await withOnboardingDb(async (db) => {
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider()),
        );
        await expect(
          actor.start(
            { viewerId: null, kind: "user", requestId: "r" },
            { itemType: "WINE" },
          ),
        ).rejects.toThrow(ForbiddenError);

        const user = await seedUser(db);
        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "COCKTAIL" as never,
          }),
        ).rejects.toThrow(ValidationError);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* "Never trust the client's done" (§4), fourth instance — E2f          */
  /* ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ */
  /* YA-1: a back label belongs to the draft it was added to             */
  /* ------------------------------------------------------------------ */

  describe("a back label for a draft that waits (YA-1 to YA-4)", () => {
    const backRead: ItemDefaultsResult = {
      ...fakeDefaults,
      defaults: { name: "Château Test", country: "FR", style: "RED" },
      raw: '{"name":"Château Test","country":"FR"}',
      model: "test-vision-2",
      confidence: 0.9,
    };
    const labels = (front: string, back: string | null = null) => ({
      itemType: "WINE" as const,
      frontLabelImageId: front,
      backLabelImageId: back,
    });
    const saved = {
      fields: { name: "Mine", attributes: { style: "RED" } },
      confirmedFields: ["name"],
      vintageAnswer: "UNANSWERED",
    } as const;

    const photographed = async (db: DbOrTx) => {
      await seedReferenceValues(db);
      const user = await seedUser(db);
      const front = await seedVerifiedFile(db, user);
      return { user, ctx: userCtx(user, "ya1"), front };
    };
    /** A front label read, set aside with 3 bottles: what To finish lists. */
    const withFront = async (db: DbOrTx) => {
      await seedReferenceValues(db);
      const user = await seedUser(db);
      const ctx = userCtx(user, "ya1");
      const cellarId = await seedCellar(db, user);
      const front = await seedVerifiedFile(db, user);
      const id = randomUUID();
      const draft = await activate(newOnboardingActor(id, db, provider()));
      await draft.start(ctx, labels(front));
      return { user, ctx, cellarId, front, id, draft };
    };
    const threeWaiting = async (db: DbOrTx) => {
      const made = await withFront(db);
      await made.draft.saveDraft(made.ctx, {
        ...saved,
        cellarId: made.cellarId,
        quantity: 3,
      });
      return made;
    };
    /** The client's second read: always a new id, both labels. */
    const addBack = async (
      db: DbOrTx,
      ctx: Ctx,
      user: string,
      front: string,
      read: ItemDefaultsProvider = provider(backRead),
      back?: string,
    ) => {
      const id = randomUUID();
      const backId = back ?? (await seedVerifiedFile(db, user));
      const actor = await activate(newOnboardingActor(id, db, read));
      return { id, backId, dto: await actor.start(ctx, labels(front, backId)) };
    };
    const waiting = async (db: DbOrTx, owner: string) => {
      const rows = await (
        await activate(createActor(DraftsCollectionActor, owner, db))
      ).toFinish(userCtx(owner, "ya1"), {});
      return rows.map(({ id, quantity, backLabelImageId }) => ({
        id,
        quantity,
        backLabelImageId,
      }));
    };

    it("is read into the draft, which keeps its count, cellar and fields, and no second session exists", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, cellarId, front, id, draft } =
          await threeWaiting(db);
        const before = await draft.get(ctx);
        const { id: asked, backId, dto } = await addBack(db, ctx, user, front);
        expect(dto).toMatchObject({
          id,
          status: "NEEDS_DETAILS",
          quantity: 3,
          cellarId,
          backLabelImageId: backId,
          confirmedFields: ["name"],
          // An open form tells a save made elsewhere by it (R-248).
          updatedAt: before.updatedAt,
        });
        expect(JSON.parse(dto.defaults ?? "null")).toMatchObject({
          country: "FR",
        });
        expect(JSON.parse(dto.draftFields ?? "null")).toMatchObject({
          name: "Mine",
        });
        expect(await onboardingRows(db, asked)).toEqual([]);
        expect(await waiting(db, user)).toEqual([
          { id, quantity: 3, backLabelImageId: backId },
        ]);
      });
    });

    it("the draft's own activation sees the back label on its next turn", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, draft } = await threeWaiting(db);
        const { backId } = await addBack(db, ctx, user, front);
        await draft.onActorMethodPre();
        expect((await draft.get(ctx)).backLabelImageId).toBe(backId);
      });
    });

    it("one draft or none through save, delete, undo, add and undo", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id, draft } = await threeWaiting(db);
        const { backId } = await addBack(db, ctx, user, front);
        const one = [{ id, quantity: 3, backLabelImageId: backId }];
        await draft.onActorMethodPre();
        await draft.saveDraft(ctx, { ...saved, quantity: 3 });
        expect(await waiting(db, user)).toEqual(one);
        await draft.discardDraft(ctx);
        expect(await waiting(db, user)).toEqual([]);
        await draft.reopenDraft(ctx);
        expect(await waiting(db, user)).toEqual(one);
        await draft.confirm(ctx, {
          name: "Mine",
          cellarId: null,
          attributes: { vintage: null, style: "RED" },
        });
        expect(await waiting(db, user)).toEqual([]);
        await draft.reopenDraft(ctx);
        expect(await waiting(db, user)).toEqual(one);
        await draft.closeAsMatched(ctx, {});
        expect(await waiting(db, user)).toEqual([]);
      });
    });

    it("a read never saved takes it too, with the new read's look-alikes", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id } = await withFront(db);
        const { dto } = await addBack(db, ctx, user, front);
        expect(dto).toMatchObject({ id, status: "COMPLETED" });
        expect(
          await countOf(
            db,
            sql`select count(*) from public.item_onboardings where user_id = ${user}::uuid`,
          ),
        ).toBe(1);
      });
    });

    it("a second back label is read into the same draft; the same one twice is not read again", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id } = await threeWaiting(db);
        const first = await addBack(db, ctx, user, front);
        const read = recordingProvider();
        const again = await addBack(db, ctx, user, front, read, first.backId);
        expect(again.dto.id).toBe(id);
        expect(read.seen).toEqual([]);
        const second = await addBack(db, ctx, user, front, read);
        expect(read.seen).toHaveLength(1);
        expect(await waiting(db, user)).toEqual([
          { id, quantity: 3, backLabelImageId: second.backId },
        ]);
      });
    });

    it("a failed read leaves the draft as it was and adds none", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, draft } = await threeWaiting(db);
        const before = await draft.get(ctx);
        await expect(
          addBack(db, ctx, user, front, async () => {
            throw new Error("the model fell over");
          }),
        ).rejects.toThrow("the model fell over");
        await draft.onActorMethodPre();
        expect(await draft.get(ctx)).toEqual(before);
        expect(await waiting(db, user)).toHaveLength(1);
      });
    });

    it("with no reader set up, the draft keeps the photo and its first read", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id } = await threeWaiting(db);
        const { dto, backId } = await addBack(
          db,
          ctx,
          user,
          front,
          unconfiguredItemDefaults,
        );
        expect(dto).toMatchObject({ id, backLabelImageId: backId });
        expect(JSON.parse(dto.defaults ?? "null")).toMatchObject({
          vintage: "2019-01-01",
        });
      });
    });

    it("an empty read of another kind stores nothing, and the read as that kind goes to the draft", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id, draft } = await threeWaiting(db);
        const before = await draft.get(ctx);
        const { dto, backId } = await addBack(
          db,
          ctx,
          user,
          front,
          provider({
            ...fakeDefaults,
            defaults: {},
            raw: "{}",
            detectedItemType: "BEER",
          }),
        );
        expect(dto).toMatchObject({ id, detectedItemType: "BEER" });
        await draft.onActorMethodPre();
        expect(await draft.get(ctx)).toEqual(before);
        const moved = await addBack(
          db,
          ctx,
          user,
          front,
          provider(backRead),
          backId,
        );
        expect(moved.dto).toMatchObject({ id, itemType: "WINE" });
        expect(await waiting(db, user)).toHaveLength(1);
      });
    });

    it("finished or deleted while the label was read, it stays so and nothing new waits", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id, draft } = await threeWaiting(db);
        const { dto } = await addBack(db, ctx, user, front, async () => {
          await draft.discardDraft(ctx);
          return backRead;
        });
        expect(dto).toMatchObject({
          id,
          status: "DISCARDED",
          backLabelImageId: null,
        });
        const late = recordingProvider();
        const after = await addBack(db, ctx, user, front, late);
        expect(after.dto).toMatchObject({ id, status: "DISCARDED" });
        expect(late.seen).toEqual([]);
        expect(await waiting(db, user)).toEqual([]);
      });
    });

    it("never reads into another person's draft, nor from their photo", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, front, draft } = await threeWaiting(db);
        const before = await draft.get(ctx);
        const stranger = await seedUser(db);
        await expect(
          addBack(db, userCtx(stranger, "ya1"), stranger, front),
        ).rejects.toBeInstanceOf(ForbiddenError);
        // Past the photo check, the draft is still the owner's alone.
        const id = randomUUID();
        const actor = await activate(
          newOnboardingActor(
            id,
            db,
            provider(backRead),
            undefined,
            undefined,
            async (_ctx, fileId) => ({
              id: fileId,
              verifiedAt: new Date().toISOString(),
            }),
          ),
        );
        const back = await seedVerifiedFile(db, stranger);
        const own = await actor.start(
          userCtx(stranger, "ya1"),
          labels(front, back),
        );
        expect(own.id).toBe(id);
        await draft.onActorMethodPre();
        expect(await draft.get(ctx)).toEqual(before);
      });
    });

    it("a cellar the caller can't write is refused before the draft is touched", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, draft } = await threeWaiting(db);
        const before = await draft.get(ctx);
        const theirs = await seedCellar(db, await seedUser(db));
        const back = await seedVerifiedFile(db, user);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider(backRead)),
        );
        await expect(
          actor.start(ctx, { ...labels(front, back), cellarId: theirs }),
        ).rejects.toBeInstanceOf(NotFoundError);
        await draft.onActorMethodPre();
        expect(await draft.get(ctx)).toEqual(before);
      });
    });

    it("drafts already doubled: the one without a back label takes it, and each opens, adds and deletes", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front, id, draft } = await threeWaiting(db);
        const twin = randomUUID();
        const back = await seedVerifiedFile(db, user);
        await db.execute(sql`
          insert into public.item_onboardings
            (id, user_id, item_type, status, front_label_image_id, back_label_image_id, quantity)
          values (${twin}::uuid, ${user}::uuid, 'WINE', 'NEEDS_DETAILS', ${front}::uuid, ${back}::uuid, 3)
        `);
        const { dto } = await addBack(db, ctx, user, front);
        expect(dto.id).toBe(id);
        const other = await activate(newOnboardingActor(twin, db));
        await draft.onActorMethodPre();
        await draft.confirm(ctx, {
          name: "Mine",
          cellarId: null,
          attributes: { vintage: null, style: "RED" },
        });
        expect((await other.get(ctx)).status).toBe("NEEDS_DETAILS");
        await other.discardDraft(ctx);
        expect(await waiting(db, user)).toEqual([]);
      });
    });

    const beerRead: ItemDefaultsResult = {
      ...backRead,
      defaults: { name: "Duvel" },
      raw: '{"name":"Duvel","labelItemType":"BEER"}',
      detectedItemType: "BEER",
    };
    /** A beer read against a wine's words: nothing, and the kind it is. */
    const isBeer: ItemDefaultsResult = {
      ...backRead,
      defaults: {},
      raw: '{"labelItemType":"BEER"}',
      detectedItemType: "BEER",
    };
    const down: ItemDefaultsProvider = async () => {
      throw new Error("the model fell over");
    };
    const shot = async (
      db: DbOrTx,
      ctx: Ctx,
      itemType: "WINE" | "BEER",
      front: string,
      read: ItemDefaultsProvider,
      back: string | null = null,
    ) => {
      const id = randomUUID();
      const actor = await activate(newOnboardingActor(id, db, read));
      const dto = await actor
        .start(ctx, { ...labels(front, back), itemType })
        .catch(() => null);
      return { id, actor, dto };
    };
    /** Rows as their sessions left them, each older than the one after it. */
    const agesApart = async (db: DbOrTx, ids: readonly string[]) => {
      for (const [index, id] of ids.entries()) {
        await db.execute(sql`
          update public.item_onboardings
          set created_at = now() - make_interval(mins => ${ids.length - index})
          where id = ${id}::uuid
        `);
      }
    };

    it("R-303: a second back label goes to the draft too, never to the empty session its kind moved from", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        const wine = await shot(db, ctx, "WINE", front, provider(isBeer));
        const beer = await shot(db, ctx, "BEER", front, provider(beerRead));
        await agesApart(db, [wine.id, beer.id]);
        await beer.actor.saveDraft(ctx, { ...saved, quantity: 3 });
        for (const _ of ["first", "second"]) {
          const back = await seedVerifiedFile(db, user);
          const read = provider(beerRead);
          const { dto } = await shot(db, ctx, "BEER", front, read, back);
          expect(dto).toMatchObject({ id: beer.id, quantity: 3 });
          expect(await waiting(db, user)).toEqual([
            { id: beer.id, quantity: 3, backLabelImageId: back },
          ]);
        }
        const actor = await activate(newOnboardingActor(wine.id, db));
        expect(await actor.get(ctx)).toMatchObject({
          status: "COMPLETED",
          backLabelImageId: null,
        });
      });
    });

    it("R-303: nor once the draft is deleted: that stays deleted", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        await shot(db, ctx, "WINE", front, provider(isBeer));
        const beer = await shot(db, ctx, "BEER", front, provider(beerRead));
        await beer.actor.discardDraft(ctx);
        const read = recordingProvider();
        const back = await seedVerifiedFile(db, user);
        const { dto } = await shot(db, ctx, "BEER", front, read, back);
        expect(dto).toMatchObject({ id: beer.id, status: "DISCARDED" });
        expect(read.seen).toEqual([]);
        expect(await waiting(db, user)).toEqual([]);
      });
    });

    it("R-303: drafts already doubled: the one set aside, of the kind asked for, takes it", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        const back = await seedVerifiedFile(db, user);
        const row = async (
          itemType: string,
          status: string,
          backId: string | null,
          quantity: number,
        ) => {
          const id = randomUUID();
          await db.execute(sql`
            insert into public.item_onboardings
              (id, user_id, item_type, status, defaults, front_label_image_id, back_label_image_id, quantity)
            values (${id}::uuid, ${user}::uuid, ${itemType}, ${status}, '{"name":"Duvel"}'::jsonb,
              ${front}::uuid, ${backId}::uuid, ${quantity})
          `);
          return id;
        };
        // Its first read, never set aside, and what the back label made of it.
        await row("BEER", "COMPLETED", null, 1);
        const wine = await row("WINE", "NEEDS_DETAILS", null, 2);
        const beer = await row("BEER", "NEEDS_DETAILS", back, 3);
        for (const [itemType, id] of [
          ["BEER", beer],
          ["WINE", wine],
        ] as const) {
          const { dto } = await shot(
            db,
            ctx,
            itemType,
            front,
            provider(itemType === "BEER" ? beerRead : backRead),
            await seedVerifiedFile(db, user),
          );
          expect(dto?.id).toBe(id);
        }
        expect(
          (await waiting(db, user)).map(({ quantity }) => quantity).sort(),
        ).toEqual([2, 3]);
      });
    });

    it("R-304: a front never read, then both labels of another kind: asked again as that kind, they are read", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        await shot(db, ctx, "WINE", front, down);
        const back = await seedVerifiedFile(db, user);
        const wine = await shot(db, ctx, "WINE", front, provider(isBeer), back);
        expect(wine.dto).toMatchObject({ detectedItemType: "BEER" });
        const beer = await shot(
          db,
          ctx,
          "BEER",
          front,
          provider(beerRead),
          back,
        );
        expect(beer.dto).toMatchObject({ id: beer.id, itemType: "BEER" });
        expect(JSON.parse(beer.dto?.defaults ?? "null")).toMatchObject({
          name: "Duvel",
        });
        await beer.actor.saveDraft(ctx, saved);
        expect((await waiting(db, user)).map(({ id }) => id)).toEqual([
          beer.id,
        ]);
      });
    });

    it("R-304: a back label a draft has, with nothing read, is read when it is asked again", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        const first = await shot(
          db,
          ctx,
          "WINE",
          front,
          provider({ ...isBeer, raw: "{}", detectedItemType: null }),
        );
        await first.actor.saveDraft(ctx, { ...saved, quantity: 3 });
        const back = await seedVerifiedFile(db, user);
        const none = unconfiguredItemDefaults;
        await shot(db, ctx, "WINE", front, none, back);
        const { dto } = await shot(
          db,
          ctx,
          "WINE",
          front,
          provider(backRead),
          back,
        );
        expect(dto).toMatchObject({ id: first.id, quantity: 3 });
        expect(JSON.parse(dto?.defaults ?? "null")).toMatchObject({
          country: "FR",
        });
      });
    });

    it("R-305: a kind moved, then its reads failed: the back label's bottle in, nothing of it waits", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        const wine = await shot(db, ctx, "WINE", front, provider(isBeer));
        const failed = [
          await shot(db, ctx, "BEER", front, down),
          await shot(db, ctx, "BEER", front, down),
        ].map(({ id }) => id);
        await agesApart(db, [wine.id, ...failed]);
        const back = await seedVerifiedFile(db, user);
        const read = provider(beerRead);
        const { id, actor, dto } = await shot(
          db,
          ctx,
          "BEER",
          front,
          read,
          back,
        );
        expect(dto?.id).toBe(id);
        expect(await waiting(db, user)).toEqual([]);
        await actor.closeAsMatched(ctx, {});
        expect(await waiting(db, user)).toEqual([]);
      });
    });

    it("R-306: the row's own trigger moves its time, and the answer carries it", async () => {
      await withOnboardingDb(async (db) => {
        const { user, ctx, front } = await photographed(db);
        const id = randomUUID();
        await db.execute(sql`
          insert into public.item_onboardings
            (id, user_id, item_type, status, defaults, front_label_image_id, created_at, updated_at)
          values (${id}::uuid, ${user}::uuid, 'WINE', 'NEEDS_DETAILS', '{"name":"Front"}'::jsonb,
            ${front}::uuid, now() - interval '1 day', now() - interval '1 day')
        `);
        const draft = await activate(newOnboardingActor(id, db));
        const before = await draft.get(ctx);
        const { dto } = await addBack(db, ctx, user, front);
        await draft.onActorMethodPre();
        const after = await draft.get(ctx);
        expect(after.updatedAt).not.toBe(before.updatedAt);
        expect(dto).toMatchObject({ id, updatedAt: after.updatedAt });
      });
    });
  });

  /**
   * E2d closed this on `MenuScanActor.create` and `ItemActor.attachImage`, E2e
   * on `RecipePhotoJobActor.start`, and all three missed `start` — where the
   * ids are not merely stored but **read by a vision model in this actor's own
   * turn**, so the extracted text comes straight back to the caller.
   *
   * Reproduced against a real Postgres before the fix: a signed-in user could
   * pass another user's `files.id` and `start` answered `COMPLETED`, with the
   * victim's id written to `item_onboardings.front_label_image_id` and handed
   * to the seam; an unverified id of the caller's own was accepted the same
   * way; and a non-uuid reached the insert and came back as a
   * `DrizzleQueryError` — no `code`, so `services/api` rendered
   * `INTERNAL_SERVER_ERROR` rather than a typed error member.
   */
  describe("label image verification (§4)", () => {
    it("refuses another user's label image — owner yes, friend no, stranger no", async () => {
      await withOnboardingDb(async (db) => {
        const uploader = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await db.insert(friends).values([
          { userId: uploader, friendId: friend },
          { userId: friend, friendId: uploader },
        ]);
        const fileId = await seedVerifiedFile(db, uploader);

        const startAs = async (viewer: string): Promise<unknown> => {
          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          return actor.start(userCtx(viewer, "r"), {
            itemType: "WINE",
            frontLabelImageId: fileId,
          });
        };

        // `FileActor.verify` is uploader-only (`#requireUploaderOrBypass`), not
        // the wider reader check — so friendship buys nothing here.
        await expect(startAs(uploader)).resolves.toMatchObject({
          status: "COMPLETED",
        });
        await expect(startAs(friend)).rejects.toThrow(ForbiddenError);
        await expect(startAs(stranger)).rejects.toThrow(ForbiddenError);
      });
    });

    it("refuses an unverified label image, and writes no row and calls no model", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const fileId = await seedUnverifiedFile(db, user);
        const ai = recordingProvider();
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, ai));

        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: fileId,
          }),
        ).rejects.toThrow(ConflictError);

        // Before the insert, not after: no onboarding row for bytes that
        // never arrived, and no model call to pay for.
        expect(await onboardingRows(db, id)).toEqual([]);
        expect(ai.seen).toEqual([]);
      });
    });

    it("refuses a malformed id with a ValidationError, before any sidecar hop", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const ai = recordingProvider();
        const id = randomUUID();
        const asked: string[] = [];
        const counting: VerifyFile = async (ctx, fileId) => {
          asked.push(fileId);
          return dbVerifyFile(db)(ctx, fileId);
        };
        const actor = await activate(
          newOnboardingActor(id, db, ai, undefined, undefined, counting),
        );

        // Was a `DrizzleQueryError` from the insert — i.e. a 500.
        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: "not-a-uuid",
          }),
        ).rejects.toThrow(ValidationError);

        // Shape first: a non-uuid must not buy a sidecar round trip either.
        expect(asked).toEqual([]);
        expect(await onboardingRows(db, id)).toEqual([]);
        expect(ai.seen).toEqual([]);
      });
    });

    it("refuses a label image id that has no row at all", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, provider()));

        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: randomUUID(),
          }),
        ).rejects.toThrow(NotFoundError);
        expect(await onboardingRows(db, id)).toEqual([]);
      });
    });

    it("checks the back label too, not only the front", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const other = await seedUser(db);
        const front = await seedVerifiedFile(db, user);
        const back = await seedVerifiedFile(db, other);
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, provider()));

        // The good id is first, so a check that stops after the front label
        // would let this through.
        await expect(
          actor.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: front,
            backLabelImageId: back,
          }),
        ).rejects.toThrow(ForbiddenError);
        expect(await onboardingRows(db, id)).toEqual([]);
      });
    });

    it("starts when both labels are verified and the caller's own", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const front = await seedVerifiedFile(db, user);
        const back = await seedVerifiedFile(db, user);
        const ai = recordingProvider();
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, ai));

        const dto = await actor.start(userCtx(user, "r"), {
          itemType: "WINE",
          frontLabelImageId: front,
          backLabelImageId: back,
        });

        expect(dto.status).toBe("COMPLETED");
        expect(dto.frontLabelImageId).toBe(front);
        expect(dto.backLabelImageId).toBe(back);
        expect(ai.seen).toEqual([
          {
            itemType: "WINE",
            frontLabelImageId: front,
            backLabelImageId: back,
            barcode: null,
            barcodeType: null,
          },
        ]);
      });
    });

    /**
     * The path the insert-site fix alone would have missed: a retry after a
     * FAILED extraction skips the insert but still feeds `input`'s ids to the
     * model, so the check has to sit outside that branch.
     */
    it("re-checks on the retry-after-FAILED path, which writes no row", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const stranger = await seedUser(db);
        const mine = await seedVerifiedFile(db, user);
        const theirs = await seedVerifiedFile(db, stranger);
        const id = randomUUID();

        // First attempt: the row exists and is FAILED (no provider configured).
        const failing = await activate(newOnboardingActor(id, db));
        await expect(
          failing.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: mine,
          }),
        ).rejects.toThrow(ConflictError);
        const failed = await db.execute<{ status: string }>(
          sql`select status from public.item_onboardings where id = ${id}::uuid`,
        );
        expect(failed.rows[0]?.status).toBe("FAILED");

        // The retry swaps in someone else's id. The insert is skipped on this
        // path, so only a check outside that branch catches it.
        const ai = recordingProvider();
        const retry = await activate(newOnboardingActor(id, db, ai));
        await expect(
          retry.start(userCtx(user, "r"), {
            itemType: "WINE",
            frontLabelImageId: theirs,
          }),
        ).rejects.toThrow(ForbiddenError);
        expect(ai.seen).toEqual([]);
      });
    });

    it("costs no verification hop when a completed onboarding is retried", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const front = await seedVerifiedFile(db, user);
        const id = randomUUID();
        const asked: string[] = [];
        const counting: VerifyFile = async (ctx, fileId) => {
          asked.push(fileId);
          return dbVerifyFile(db)(ctx, fileId);
        };
        const actor = await activate(
          newOnboardingActor(
            id,
            db,
            provider(),
            undefined,
            undefined,
            counting,
          ),
        );

        await actor.start(userCtx(user, "r"), {
          itemType: "WINE",
          frontLabelImageId: front,
        });
        expect(asked).toEqual([front]);

        // The idempotency return comes first, exactly as in `MenuScanActor`.
        await actor.start(userCtx(user, "r"), {
          itemType: "WINE",
          frontLabelImageId: front,
        });
        expect(asked).toEqual([front]);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* §2.1 "Visibility: owner only"                                       */
  /* ------------------------------------------------------------------ */

  describe("visibility (§2.1): owner only, with no friend branch", () => {
    it("get / defaults / confirm: owner yes, friend no, stranger no", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await db.execute(sql`
          insert into public.friends (user_id, friend_id)
          values (${owner}::uuid, ${friend}::uuid) on conflict do nothing
        `);
        await seedReferenceValues(db);

        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, provider()));
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });

        await expect(actor.get(userCtx(owner, "r"))).resolves.toMatchObject({
          id,
        });
        // An onboarding is the most private thing in the schema: it is a
        // photograph of your kitchen counter. Friendship is not a branch.
        //
        // Refused as `NotFoundError`, not `ForbiddenError` (E5b). There is no
        // third party who may see an onboarding without owning it, so
        // "forbidden" could only ever mean "this id names a real row, and it
        // is somebody else's" — an existence oracle, and the only thing a
        // stranger could learn from this actor at all. The message has to be
        // `requireAggregate()`'s own, or the wording restores the difference.
        const absentId = randomUUID();
        const absent = await activate(
          newOnboardingActor(absentId, db, provider()),
        );
        for (const viewer of [friend, stranger]) {
          for (const call of [
            (a: typeof actor) => a.get(userCtx(viewer, "r")),
            (a: typeof actor) => a.defaults(userCtx(viewer, "r")),
            (a: typeof actor) => a.confirm(userCtx(viewer, "r"), { name: "X" }),
          ]) {
            const refusal = async (
              a: typeof actor,
              key: string,
            ): Promise<string> =>
              await call(a).then(
                () => "resolved",
                (error: Error) =>
                  `${error.name}: ${error.message.replace(key, "<id>")}`,
              );

            await expect(call(actor)).rejects.toThrow(NotFoundError);
            expect(await refusal(actor, id)).toBe(
              await refusal(absent, absentId),
            );
          }
        }
      });
    });

    it("reprocess is system/admin only", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        const ai = provider();
        const actor = await activate(newOnboardingActor(id, db, ai));
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });

        await expect(actor.reprocess(userCtx(owner, "r"), {})).rejects.toThrow(
          ForbiddenError,
        );
        await expect(
          actor.reprocess(adminCtx(owner, "r"), {}),
        ).resolves.toMatchObject({ reprocessed: true });
      });
    });

    it("reprocess is idempotent on the key its caller derives (§8.4)", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        const ai = provider() as ItemDefaultsProvider & { calls: number };
        const actor = await activate(newOnboardingActor(id, db, ai));
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        expect(ai.calls).toBe(1);

        // `OnboardingReprocessJobActor` hands each row a key derived from its
        // own delivery; `reprocess` is reached through the typed client, which
        // strips that delivery, so the key is the only thing it can key on.
        const idempotencyKey = randomUUID();
        const first = await actor.reprocess(systemCtx("job-turn"), {
          idempotencyKey,
        });
        expect(first.reprocessed).toBe(true);
        expect(ai.calls).toBe(2);

        const second = await actor.reprocess(systemCtx("job-turn-retry"), {
          idempotencyKey,
        });
        expect(second.reprocessed).toBe(false);
        expect(ai.calls).toBe(2);

        // The delivery a caller was in is not a key: a system ctx carrying
        // one, with no explicit key, runs again.
        const third = await actor.reprocess(deliveryCtx(randomUUID()), {});
        expect(third.reprocessed).toBe(true);
        expect(ai.calls).toBe(3);

        // A malformed key is refused before any model call.
        await expect(
          actor.reprocess(systemCtx("r"), { idempotencyKey: "not-a-uuid" }),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(ai.calls).toBe(3);
      });
    });

    it("is NotFound before start has run", async () => {
      await withOnboardingDb(async (db) => {
        const user = await seedUser(db);
        const actor = await activate(newOnboardingActor(randomUUID(), db));
        await expect(actor.get(userCtx(user, "r"))).rejects.toThrow(
          NotFoundError,
        );
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* closeAsMatched — an existing item was filed instead                 */
  /* ------------------------------------------------------------------ */

  describe("closeAsMatched (quick-add / +1 bottle of an existing item)", () => {
    it("closes a read session as MATCHED, idempotently, creating nothing", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, provider()));
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });

        const closed = await actor.closeAsMatched(userCtx(owner, "r"));
        expect(closed.status).toBe("MATCHED");
        expect((await actor.closeAsMatched(userCtx(owner, "r2"))).status).toBe(
          "MATCHED",
        );
        expect((await actor.get(userCtx(owner, "r"))).status).toBe("MATCHED");
        expect(
          await db
            .select({ method: outbox.method })
            .from(outbox)
            .where(eq(outbox.status, "pending")),
        ).toEqual([]);
      });
    });

    it("never downgrades a session that confirmed an item of its own", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        await (
          await activate(newOnboardingActor(id, db, provider()))
        ).start(userCtx(owner, "r"), { itemType: "WINE" });
        await db.execute(
          sql`update public.item_onboardings set status = 'CONFIRMED' where id = ${id}::uuid`,
        );
        const actor = await activate(newOnboardingActor(id, db));
        expect((await actor.closeAsMatched(userCtx(owner, "r"))).status).toBe(
          "CONFIRMED",
        );
      });
    });

    it("a reprocess refreshes the proposal without reopening the session", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newOnboardingActor(id, db, provider()));
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        await actor.closeAsMatched(userCtx(owner, "r"));

        await expect(
          actor.reprocess(systemCtx("job-turn"), {}),
        ).resolves.toMatchObject({ reprocessed: true });
        expect((await actor.get(userCtx(owner, "r"))).status).toBe("MATCHED");
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* confirm — B2's headline acceptance                                  */
  /* ------------------------------------------------------------------ */

  describe("confirm (§1.7, §8.4)", () => {
    it("R-47: get names the item its finish made, to its owner only", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        await seedReferenceValues(db);
        const input = {
          name: "Barolo",
          cellarId: null,
          attributes: { vintage: "2019-01-01", style: "RED" },
        };
        const open = async () => {
          const id = randomUUID();
          const actor = await activate(newOnboardingActor(id, db, provider()));
          await actor.openDraft(userCtx(owner, "r"), { itemType: "WINE" });
          return { id, actor };
        };
        const itemIdOf = async (
          actor: Awaited<ReturnType<typeof open>>["actor"],
        ) => (await actor.get(userCtx(owner, "r"))).itemId;

        const { actor } = await open();
        expect(await itemIdOf(actor)).toBeNull();
        const first = await actor.confirm(userCtx(owner, "r"), input);
        // Finished, its item not written yet: not known.
        expect(await itemIdOf(actor)).toBeNull();
        await drain(db);
        expect(await itemIdOf(actor)).toBe(first.item.id);
        await expect(actor.get(userCtx(stranger, "r"))).rejects.toBeInstanceOf(
          NotFoundError,
        );

        // Reopened, it has none; finished again, never the one left behind.
        await actor.reopenDraft(userCtx(owner, "r"));
        expect(await itemIdOf(actor)).toBeNull();
        const second = await actor.confirm(userCtx(owner, "r"), input);
        expect(second.item.id).not.toBe(first.item.id);
        expect(await itemIdOf(actor)).toBeNull();
        await drain(db);
        expect(await itemIdOf(actor)).toBe(second.item.id);

        // The caller's own id, which nothing derives.
        const own = await open();
        const itemId = randomUUID();
        await own.actor.confirm(userCtx(owner, "r"), { ...input, itemId });
        await drain(db);
        expect(await itemIdOf(own.actor)).toBe(itemId);
      });
    });

    it("delivered twice creates one item, one brand and one cellar item", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const cellarId = await seedCellar(db, owner);
        const onboardingId = randomUUID();
        const code = "0000000000020";

        const actor = await activate(
          newOnboardingActor(
            onboardingId,
            db,
            provider(),
            async (_ctx, c) => ({ code: c }),
            brandRegistry(db),
          ),
        );
        await actor.start(userCtx(owner, "r"), {
          itemType: "WINE",
          barcode: code,
        });
        // `BarcodeActor.ensure`'s effect, which the seam stands in for.
        await db.execute(
          sql`insert into public.barcodes (code, type) values (${code}, 'EAN13')`,
        );

        const input = {
          name: "Château Test",
          brandName: " Château Test ",
          cellarId,
          attributes: { vintage: "2019-01-01", style: "RED" },
        };

        const first = await actor.confirm(userCtx(owner, "r"), input);
        // …and the same call again, as a client retry or a redelivery would.
        const second = await actor.confirm(userCtx(owner, "r"), input);

        // Deterministic ids: both confirmations name the same rows.
        expect(second.item).toEqual(first.item);
        expect(second.cellarItemId).toBe(first.cellarItemId);
        expect(second.brandId).toBe(first.brandId);
        expect(first.item.id).toBe(derivedUuid(onboardingId, "item"));

        await drain(db);

        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
          ),
        ).toBe(1);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.brands where lower(trim(name)) = 'château test'`,
          ),
        ).toBe(1);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.item_brands where wine_id = ${first.item.id}::uuid`,
          ),
        ).toBe(1);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.cellar_items where cellar_id = ${cellarId}::uuid`,
          ),
        ).toBe(1);
      });
    });

    it("an imported draft's year reaches the item as a date, and one stored as a bare year still does (CAPTURE-1)", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const cellarId = await seedCellar(db, owner);
        const draftId = randomUUID();
        const draft = await activate(
          newOnboardingActor(draftId, db, provider()),
        );
        const opened = await draft.openImportDraft(userCtx(owner, "r"), {
          cellarId,
          itemType: "BEER",
          name: "Grid One",
          vintage: 2019,
        });
        expect(JSON.parse(opened.draftFields ?? "")).toMatchObject({
          attributes: { vintage: "2019-01-01" },
        });
        // What the client sends from a draft opened before the fix.
        await draft.confirm(userCtx(owner, "r"), {
          name: "Grid One",
          attributes: { vintage: "2019" },
        });
        await drain(db);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.beers b
                join public.cellar_items ci on ci.beer_id = b.id
                where b.item_onboarding_id = ${draftId}::uuid
                  and b.vintage = '2019-01-01' and ci.cellar_id = ${cellarId}::uuid`,
          ),
        ).toBe(1);
      });
    });

    it("refuses what the item's columns cannot hold, and leaves the draft open (RESILIENCE-5, -28)", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        for (const [itemType, input] of [
          [
            "BEER",
            { name: "Proof", attributes: { alcoholContentPercentage: 126.4 } },
          ],
          [
            "SAKE",
            { name: "Dry", attributes: { alcoholContentPercentage: 100 } },
          ],
          ["BEER", { name: "Dated", attributes: { vintage: "soon" } }],
          ["BEER", { name: "x".repeat(201), attributes: {} }],
        ] as const) {
          const id = randomUUID();
          const actor = await activate(newOnboardingActor(id, db, provider()));
          await actor.start(userCtx(owner, "r"), { itemType });
          const before = await countOf(
            db,
            sql`select count(*) as count from public.outbox`,
          );
          await expect(
            actor.confirm(userCtx(owner, "r"), input),
          ).rejects.toBeInstanceOf(ValidationError);
          expect(
            await countOf(db, sql`select count(*) as count from public.outbox`),
          ).toBe(before);
          expect((await actor.get(userCtx(owner, "r"))).status).not.toBe(
            "CONFIRMED",
          );
        }
      });
    });

    /**
     * `item_onboardings.barcode` is the code as scanned; the item must carry
     * its canonical spelling, the only one `barcodes` holds. With the raw one,
     * an EAN-13 scan of a bottle registered from its UPC-A would name a row
     * that does not exist and the `create` delivery would fail its FK.
     */
    it("registers and links the canonical code, whatever spelling was scanned", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const onboardingId = randomUUID();
        const ensured: [string, string | null][] = [];

        const actor = await activate(
          newOnboardingActor(
            onboardingId,
            db,
            provider(),
            async (_ctx, c, type) => {
              ensured.push([c, type]);
              // `BarcodeActor.ensure`'s effect, which the seam stands in for.
              await db.execute(
                sql`insert into public.barcodes (code, type) values (${c}, ${type}) on conflict do nothing`,
              );
              return { code: c };
            },
          ),
        );
        await actor.start(userCtx(owner, "r"), {
          itemType: "WINE",
          barcode: "0036000291452",
          barcodeType: "EAN_13",
        });

        const input = {
          name: "Canonical Wine",
          attributes: { vintage: "2019-01-01", style: "RED" },
        };
        const first = await actor.confirm(userCtx(owner, "r"), input);
        const again = await actor.confirm(userCtx(owner, "r"), input);
        expect(ensured).toEqual([["00036000291452", "EAN_13"]]);
        expect(first.barcode).toBe("00036000291452");
        expect(again.barcode).toBe("00036000291452");

        await drain(db);
        const rows = await db.execute<{ barcode_code: string | null }>(
          sql`select barcode_code from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
        );
        expect(rows.rows).toEqual([{ barcode_code: "00036000291452" }]);
      });
    });

    it("writes the status and the follow-ups in one transaction (§1.4)", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const cellarId = await seedCellar(db, owner);
        const onboardingId = randomUUID();
        const actor = await activate(
          newOnboardingActor(
            onboardingId,
            db,
            provider(),
            async (_ctx, c) => ({ code: c }),
            brandRegistry(db),
          ),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        await actor.confirm(userCtx(owner, "r"), {
          name: "Château Test",
          brandName: "Château Test",
          cellarId,
          attributes: { vintage: "2019-01-01", style: "RED" },
        });

        const rows = await db
          .select({
            targetActor: outbox.targetActor,
            method: outbox.method,
            payload: outbox.payload,
          })
          .from(outbox)
          .where(eq(outbox.status, "pending"))
          .orderBy(asc(outbox.seq));

        expect(rows.map((row) => `${row.targetActor}.${row.method}`)).toEqual([
          "ItemActor.create",
          "ItemActor.linkBrand",
          "CellarActor.addItem",
        ]);
        // Every payload is an object, never a bare id (B4's finding, §8.4).
        for (const row of rows) {
          expect(typeof row.payload).toBe("object");
          expect(Array.isArray(row.payload)).toBe(false);
        }

        const onboarding = await actor.get(userCtx(owner, "r"));
        expect(onboarding.status).toBe("CONFIRMED");
      });
    });

    /**
     * `itemId` becomes the new item's `ItemActor` key and its row id. The
     * actor host refuses a key that is not canonical, and Postgres would store
     * the id lowercase anyway, so an uppercase `itemId` used to name an actor
     * no delivery could reach. It is canonicalised where it is validated.
     */
    it("canonicalises a caller-supplied uppercase itemId", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider()),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        const itemId = randomUUID();
        const result = await actor.confirm(userCtx(owner, "r"), {
          name: "Château Test",
          itemId: itemId.toUpperCase(),
          attributes: { vintage: "2019-01-01", style: "RED" },
        });
        expect(result.item.id).toBe(itemId);
        const rows = await db
          .select({ targetId: outbox.targetId })
          .from(outbox)
          .where(eq(outbox.method, "create"));
        expect(rows.map((row) => row.targetId)).toContain(`wine:${itemId}`);
      });
    });

    it("enqueues no cellar call when no cellar was named", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider()),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        const result = await actor.confirm(userCtx(owner, "r"), {
          name: "Château Test",
          attributes: { vintage: "2019-01-01", style: "RED" },
        });
        expect(result.cellarItemId).toBeNull();
        expect(result.brandId).toBeNull();

        const rows = await db
          .select({ method: outbox.method })
          .from(outbox)
          .where(eq(outbox.status, "pending"));
        expect(rows.map((row) => row.method)).toEqual(["create"]);
      });
    });

    /* ------------------------------------------------------------------ *
     * A7c (1) — the silent data-loss path.
     *
     * `wines.style`, `wines.vintage`, `spirits.type` and `coffees.description`
     * are `NOT NULL` with no default. `ItemActor.create` has always rejected a
     * missing one — but `confirm` reaches `create` **through the outbox**
     * (§8.5: entity → entity), so the rejection happened during *delivery*,
     * long after the caller was told the confirm succeeded. The row then
     * retried for ~17 minutes and dead-lettered somewhere only Grafana looks.
     *
     * The assertion below is written as one object on purpose: before the fix
     * it read `{ confirmRejected: false, winesAfterDrain: 0 }` — succeeded,
     * and produced no item.
     * ------------------------------------------------------------------ */
    it("rejects a confirm missing a NOT NULL attribute instead of losing it in the outbox", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const onboardingId = randomUUID();
        const actor = await activate(
          newOnboardingActor(onboardingId, db, provider()),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });

        let error: unknown = null;
        try {
          await actor.confirm(userCtx(owner, "r"), {
            name: "Château Test",
            // `style` is absent. `wines.style` is NOT NULL with no default.
            attributes: { vintage: "2019-01-01" },
          });
        } catch (thrown) {
          error = thrown;
        }
        await drain(db);

        expect({
          confirmRejected: error instanceof ValidationError,
          winesAfterDrain: await countOf(
            db,
            sql`select count(*) as count from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
          ),
        }).toEqual({ confirmRejected: true, winesAfterDrain: 0 });

        // The message names the field, so the caller can fix its input.
        expect((error as Error).message).toMatch(/style/);

        // Nothing was set in motion: no outbox row, and the onboarding is
        // still confirmable once the caller supplies the field.
        const pending = await db
          .select({ method: outbox.method })
          .from(outbox)
          .where(eq(outbox.status, "pending"));
        expect(pending).toEqual([]);
        expect((await actor.get(userCtx(owner, "r"))).status).toBe("COMPLETED");
      });
    });

    // Four until X19 made `wines.vintage` (NULL = non-vintage) and
    // `coffees.description` nullable; the two left are still refused here,
    // and so is a wine whose vintage was never answered — `null` is the
    // answer "NV", an absent key is not an answer at all.
    it("names each NOT NULL column the outbox used to swallow", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        await seedReferenceValues(db);
        const cases = [
          {
            itemType: "WINE",
            attributes: { style: "RED" },
            field: /wine\.vintage: a year, or null/,
          },
          {
            itemType: "WINE",
            attributes: { vintage: "2019-01-01" },
            field: /style/,
          },
          { itemType: "SPIRIT", attributes: {}, field: /spiritType/ },
        ] as const;

        for (const testCase of cases) {
          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          await actor.start(userCtx(owner, "r"), {
            itemType: testCase.itemType,
          });
          await expect(
            actor.confirm(userCtx(owner, "r"), {
              name: "Anything",
              attributes: { ...testCase.attributes },
            }),
          ).rejects.toThrow(testCase.field);
        }
      });
    });

    it("refuses a blank name", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider()),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
        await expect(
          actor.confirm(userCtx(owner, "r"), { name: "   " }),
        ).rejects.toThrow(ValidationError);
      });
    });

    /* ------------------------------------------------------------------ *
     * E5a — the cross-tenant write.
     *
     * `confirm` authorized the onboarding and nothing else, then enqueued
     * `{CellarActor, <caller's cellarId>, addItem}`. The outbox delivers as
     * `systemCtx`, and `CellarActor.#requireOwner` opens with
     * `if (bypassesPolicy(ctx)) return;` — so the gate at the far end could
     * not fire, and `createdBy` came off the payload.
     *
     * These go through `drain` rather than stopping at the throw on purpose:
     * that is how the hole was proved open, and a check that only moved the
     * refusal somewhere the outbox ignores would still pass a `rejects.toThrow`
     * assertion. The post-drain count is the part that matters.
     * ------------------------------------------------------------------ */
    describe("the target cellar must be the onboarding owner's (E5a)", () => {
      it("refuses another user's PRIVATE cellar, and writes nothing into it", async () => {
        await withOnboardingDb(async (db) => {
          const victim = await seedUser(db);
          const attacker = await seedUser(db);
          await seedReferenceValues(db);
          const victimCellar = await seedCellar(db, victim);

          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          // The onboarding really is the attacker's — `#requireOwner` passes.
          await actor.start(userCtx(attacker, "r"), { itemType: "WINE" });

          await expect(
            actor.confirm(userCtx(attacker, "r"), {
              name: "Injected",
              cellarId: victimCellar,
              attributes: { vintage: "2019-01-01", style: "RED" },
            }),
          ).rejects.toThrow(NotFoundError);

          // Nothing was enqueued at all — not an `addItem` that the drainer
          // would happily deliver as `system`.
          expect(
            await countOf(
              db,
              sql`select count(*) as count from public.outbox where status = 'pending'`,
            ),
          ).toBe(0);
          await drain(db);
          expect(
            await countOf(
              db,
              sql`select count(*) as count from public.cellar_items where cellar_id = ${victimCellar}::uuid`,
            ),
          ).toBe(0);
          // …and the refusal is not a partial: the onboarding is still
          // confirmable once the caller names a cellar that is theirs.
          expect((await actor.get(userCtx(attacker, "r"))).status).toBe(
            "COMPLETED",
          );
        });
      });

      /**
       * The gate runs **before** the already-CONFIRMED short-circuit, and that
       * ordering is the whole of the guarantee.
       *
       * `confirm`'s own comment says so — "It runs before the short-circuit
       * below so that a second `confirm` naming somebody else's cellar is
       * refused rather than answered with a derived `cellarItemId`" — and
       * nothing asserted it. Hand-mutation: gate the check on
       * `aggregate.row.status !== "CONFIRMED"` and all 28 tests here stay
       * green, because every one of them confirms exactly once. Moving the
       * fast path above the gate is an ordinary-looking refactor, and it would
       * turn the refusal into an answer.
       */
      it("still refuses another user's cellar on a second, already-CONFIRMED confirm", async () => {
        await withOnboardingDb(async (db) => {
          const victim = await seedUser(db);
          const attacker = await seedUser(db);
          await seedReferenceValues(db);
          const victimCellar = await seedCellar(db, victim);

          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          await actor.start(userCtx(attacker, "r"), { itemType: "WINE" });

          // A legitimate first confirm, naming no cellar at all.
          await actor.confirm(userCtx(attacker, "r"), {
            name: "Mine",
            attributes: { vintage: "2019-01-01", style: "RED" },
          });
          expect((await actor.get(userCtx(attacker, "r"))).status).toBe(
            "CONFIRMED",
          );

          // The replay, now naming the victim's cellar. The short-circuit
          // would answer this with a derived `cellarItemId` for a cellar the
          // caller cannot write to.
          await expect(
            actor.confirm(userCtx(attacker, "r"), {
              name: "Mine",
              cellarId: victimCellar,
              attributes: { vintage: "2019-01-01", style: "RED" },
            }),
          ).rejects.toThrow(NotFoundError);

          await drain(db);
          expect(
            await countOf(
              db,
              sql`select count(*) as count from public.cellar_items where cellar_id = ${victimCellar}::uuid`,
            ),
          ).toBe(0);
        });
      });

      it("accepts a cellar the owner co-owns", async () => {
        await withOnboardingDb(async (db) => {
          const creator = await seedUser(db);
          const coOwner = await seedUser(db);
          await seedReferenceValues(db);
          const cellarId = await seedCellar(db, creator);
          await db.execute(sql`
            insert into public.cellar_owners (user_id, cellar_id)
            values (${coOwner}::uuid, ${cellarId}::uuid)
          `);

          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          await actor.start(userCtx(coOwner, "r"), { itemType: "WINE" });
          const result = await actor.confirm(userCtx(coOwner, "r"), {
            name: "Shared",
            cellarId,
            attributes: { vintage: "2019-01-01", style: "RED" },
          });
          expect(result.cellarItemId).not.toBeNull();

          await drain(db);
          expect(
            await countOf(
              db,
              sql`select count(*) as count from public.cellar_items where cellar_id = ${cellarId}::uuid and created_by = ${coOwner}::uuid`,
            ),
          ).toBe(1);
        });
      });

      it("refuses a cellar id that names no row", async () => {
        await withOnboardingDb(async (db) => {
          const owner = await seedUser(db);
          await seedReferenceValues(db);
          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
          await expect(
            actor.confirm(userCtx(owner, "r"), {
              name: "Nowhere",
              cellarId: randomUUID(),
              attributes: { vintage: "2019-01-01", style: "RED" },
            }),
          ).rejects.toThrow(NotFoundError);
        });
      });

      /**
       * `admin` bypasses `#requireOwner`, and the fix deliberately gives the
       * cellar check no `bypassesPolicy` branch — a branch of exactly that kind
       * is what made `CellarActor.addItem`'s gate a no-op on this path. An
       * admin confirming on a user's behalf still cannot file the item into a
       * cellar that user could not write to.
       */
      it("does not let an admin caller file the item into a cellar the owner cannot write to", async () => {
        await withOnboardingDb(async (db) => {
          const victim = await seedUser(db);
          const owner = await seedUser(db);
          await seedReferenceValues(db);
          const victimCellar = await seedCellar(db, victim);
          const actor = await activate(
            newOnboardingActor(randomUUID(), db, provider()),
          );
          await actor.start(userCtx(owner, "r"), { itemType: "WINE" });
          await expect(
            actor.confirm(adminCtx("admin-1", "r"), {
              name: "Injected",
              cellarId: victimCellar,
              attributes: { vintage: "2019-01-01", style: "RED" },
            }),
          ).rejects.toThrow(NotFoundError);
        });
      });
    });

    /* ------------------------------------------------------------------ *
     * E5a, second instance — `input.itemId` is caller-supplied too.
     *
     * Point it at an existing item and `ItemActor.create` short-circuits to a
     * read, but the `linkBrand` row enqueued behind it is delivered as
     * `system` past `ItemActor.#requireCreator` — so a brand could be attached
     * to any item in the catalog. Shared catalog rows, so integrity rather
     * than tenancy, but the same mechanism.
     * ------------------------------------------------------------------ */
    it("refuses an itemId that names another user's item, and links no brand to it (E5a)", async () => {
      await withOnboardingDb(async (db) => {
        const victim = await seedUser(db);
        const attacker = await seedUser(db);
        await seedReferenceValues(db);

        // The victim's own item, minted through the victim's own onboarding —
        // `wines.item_onboarding_id` is NOT NULL, so there is no such thing as
        // an item without one.
        const victimOnboarding = randomUUID();
        await db.execute(sql`
          insert into public.item_onboardings (id, user_id, item_type, status)
          values (${victimOnboarding}::uuid, ${victim}::uuid, 'wine', 'CONFIRMED')
        `);
        const victimItemId = randomUUID();
        await db.execute(sql`
          insert into public.wines
            (id, name, created_by_id, item_onboarding_id, vintage, style)
          values (${victimItemId}::uuid, 'Victim Wine', ${victim}::uuid,
                  ${victimOnboarding}::uuid, '2019-01-01', 'RED')
        `);

        const actor = await activate(
          newOnboardingActor(
            randomUUID(),
            db,
            provider(),
            async (_ctx, c) => ({ code: c }),
            brandRegistry(db),
          ),
        );
        await actor.start(userCtx(attacker, "r"), { itemType: "WINE" });

        await expect(
          actor.confirm(userCtx(attacker, "r"), {
            name: "Rebrand",
            itemId: victimItemId,
            brandName: "Attacker Brand",
            attributes: { vintage: "2019-01-01", style: "RED" },
          }),
        ).rejects.toThrow(ForbiddenError);

        await drain(db);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.item_brands where wine_id = ${victimItemId}::uuid`,
          ),
        ).toBe(0);
      });
    });

    /** The same ordering guarantee as the cellar gate's, on the item gate. */
    it("still refuses another user's itemId on a second, already-CONFIRMED confirm", async () => {
      await withOnboardingDb(async (db) => {
        const victim = await seedUser(db);
        const attacker = await seedUser(db);
        await seedReferenceValues(db);

        const victimOnboarding = randomUUID();
        await db.execute(sql`
          insert into public.item_onboardings (id, user_id, item_type, status)
          values (${victimOnboarding}::uuid, ${victim}::uuid, 'wine', 'CONFIRMED')
        `);
        const victimItemId = randomUUID();
        await db.execute(sql`
          insert into public.wines
            (id, name, created_by_id, item_onboarding_id, vintage, style)
          values (${victimItemId}::uuid, 'Victim Wine', ${victim}::uuid,
                  ${victimOnboarding}::uuid, '2019-01-01', 'RED')
        `);

        const actor = await activate(
          newOnboardingActor(
            randomUUID(),
            db,
            provider(),
            async (_ctx, c) => ({ code: c }),
            brandRegistry(db),
          ),
        );
        await actor.start(userCtx(attacker, "r"), { itemType: "WINE" });
        await actor.confirm(userCtx(attacker, "r"), {
          name: "Mine",
          attributes: { vintage: "2019-01-01", style: "RED" },
        });

        // The replay, now pointing `itemId` at the victim's wine. Answered
        // from the short-circuit, this hands back `item: { id: <victim's> }`
        // and resolves a brand against it.
        await expect(
          actor.confirm(userCtx(attacker, "r"), {
            name: "Rebrand",
            itemId: victimItemId,
            brandName: "Attacker Brand",
            attributes: { vintage: "2019-01-01", style: "RED" },
          }),
        ).rejects.toThrow(ForbiddenError);

        await drain(db);
        expect(
          await countOf(
            db,
            sql`select count(*) as count from public.item_brands where wine_id = ${victimItemId}::uuid`,
          ),
        ).toBe(0);
      });
    });
  });
});

/* -------------------------------------------------------------------------- */
/* Concealment: a stranger's onboarding and no onboarding answer alike         */
/* -------------------------------------------------------------------------- */

/**
 * Owner-only (§2.1), so every refusal a stranger can provoke must be the same
 * `{ code, message }` for a real id and an absent one. `reprocess` used to
 * read the row before checking the caller — `Forbidden` for a real id,
 * `NotFound` for a made-up one — and answers `Forbidden` for both now.
 */
describe.skipIf(skip)("ItemOnboardingActor concealment", () => {
  afterAll(closeTestDb);

  const CALLS: readonly [
    string,
    string,
    (actor: ItemOnboardingActor, ctx: Ctx) => Promise<unknown>,
  ][] = [
    ["get", "NOT_FOUND", (actor, ctx) => actor.get(ctx)],
    ["defaults", "NOT_FOUND", (actor, ctx) => actor.defaults(ctx)],
    ["confirm", "NOT_FOUND", (actor, ctx) => actor.confirm(ctx, {} as never)],
    ["closeAsMatched", "NOT_FOUND", (actor, ctx) => actor.closeAsMatched(ctx)],
    ["reprocess", "FORBIDDEN", (actor, ctx) => actor.reprocess(ctx)],
  ];

  it.each(CALLS)("%s", async (_method, code, call) => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const stranger = userCtx(await seedUser(db), "r-stranger");
      const real = randomUUID();
      await (
        await activate(newOnboardingActor(real, db, provider()))
      ).start(userCtx(owner, "r-owner"), { itemType: "WINE" });
      const absent = randomUUID();

      const hidden = await refusalOf(
        async () =>
          call(await activate(newOnboardingActor(real, db)), stranger),
        real,
      );
      const missing = await refusalOf(
        async () =>
          call(await activate(newOnboardingActor(absent, db)), stranger),
        absent,
      );
      expect(hidden).toEqual(missing);
      expect(hidden.code).toBe(code);
    });
  });
});

/* -------------------------------------------------------------------------- */
/* SV-B · MC-drafts — saved "Needs details" drafts (L6)                         */
/* -------------------------------------------------------------------------- */

describe.skipIf(skip)("ItemOnboardingActor.saveDraft (SV-B, MC-drafts)", () => {
  afterAll(closeTestDb);

  const draftRow = async (db: DbOrTx, id: string) =>
    (
      await db.execute<Record<string, unknown>>(sql`
        select status, cellar_id::text as "cellarId", confirmed_fields as "confirmedFields",
               vintage_answer as "vintageAnswer", display_name as "displayName",
               draft_fields as "draftFields"
        from public.item_onboardings where id = ${id}::uuid
      `)
    ).rows[0];

  /** An owner, a cellar of theirs, and an open wine draft. */
  const openWineDraft = async (db: DbOrTx) => {
    const owner = await seedUser(db);
    await seedReferenceValues(db);
    const cellarId = await seedCellar(db, owner);
    const onboardingId = randomUUID();
    const actor = await activate(
      newOnboardingActor(
        onboardingId,
        db,
        provider(),
        undefined,
        brandRegistry(db),
      ),
    );
    await actor.openDraft(userCtx(owner, "r"), { itemType: "WINE" });
    return { owner, cellarId, onboardingId, actor };
  };

  it("D18: keeps where and when the photo was taken, from start and from a save", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const stranger = await seedUser(db);
      const seedPlace = async (createdBy: string, review: string) => {
        const { rows } = await db.execute<{ id: string }>(sql`
          insert into public.places
            (name, categories, location, created_by, review_status, is_active)
          values ('Demo bar', '{}', 'SRID=4326;POINT(0 0)', ${createdBy},
                  ${review}, true)
          returning id`);
        return rows[0]?.id ?? "";
      };
      const mine = await seedPlace(owner, "pending");
      const shared = await seedPlace(stranger, "approved");
      const hidden = await seedPlace(stranger, "pending");
      const photoTakenAt = "2026-05-01T18:30:00.000Z";
      const ctx = userCtx(owner, "r");
      const open = async (more: object) =>
        (
          await activate(newOnboardingActor(randomUUID(), db, provider()))
        ).start(ctx, { itemType: "WINE", ...more });

      expect(await open({ placeId: mine, photoTakenAt })).toMatchObject({
        placeId: mine,
        photoTakenAt,
      });
      expect(await open({})).toMatchObject({
        placeId: null,
        photoTakenAt: null,
      });

      const id = randomUUID();
      const actor = await activate(newOnboardingActor(id, db, provider()));
      await actor.start(ctx, { itemType: "WINE", placeId: mine });
      expect(
        await actor.saveDraft(ctx, { placeId: shared, photoTakenAt }),
      ).toMatchObject({ placeId: shared, photoTakenAt });
      // An older client's save says nothing of either.
      expect(await actor.saveDraft(ctx, { quantity: 2 })).toMatchObject({
        placeId: shared,
        photoTakenAt,
      });
      for (const [bad, error] of [
        [{ placeId: hidden }, NotFoundError],
        [{ placeId: randomUUID() }, NotFoundError],
        [{ placeId: "bar" }, ValidationError],
        [{ photoTakenAt: "yesterday" }, ValidationError],
        [
          { photoTakenAt: new Date(Date.now() + 86_400_000).toISOString() },
          ValidationError,
        ],
      ] as const) {
        await expect(actor.saveDraft(ctx, bad)).rejects.toBeInstanceOf(error);
        await expect(open(bad)).rejects.toBeInstanceOf(error);
      }
      await expect(
        actor.saveDraft(userCtx(stranger, "r"), { placeId: hidden }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(
        await actor.saveDraft(ctx, { placeId: null, photoTakenAt: null }),
      ).toMatchObject({ placeId: null, photoTakenAt: null });
    });
  });

  it("keeps a draft missing a floor field as NEEDS_DETAILS, with everything it was told", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, actor } = await openWineDraft(db);
      const saved = await actor.saveDraft(userCtx(owner, "r"), {
        cellarId,
        fields: { name: " Demo Rioja ", brandName: "Demo Bodega" },
        confirmedFields: ["name", "name", " brandName "],
        vintageAnswer: "UNANSWERED",
      });
      expect(saved).toMatchObject({
        status: "NEEDS_DETAILS",
        cellarId,
        confirmedFields: ["name", "brandName"],
        vintageAnswer: "UNANSWERED",
        displayName: "Demo Rioja",
        displayMaker: "Demo Bodega",
        imageId: null,
      });
      expect(JSON.parse(saved.draftFields ?? "null")).toMatchObject({
        name: "Demo Rioja",
        brandName: "Demo Bodega",
      });
    });
  });

  it("stores No vintage as an answer, distinct from unanswered", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const fields = { name: "Demo Cava", attributes: { style: "RED" } };
      const unanswered = await actor.saveDraft(ctx, {
        fields,
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      // The floor wants the vintage answered: unanswered still needs details.
      expect(unanswered.status).toBe("NEEDS_DETAILS");
      const nv = await actor.saveDraft(ctx, {
        fields,
        confirmedFields: [],
        vintageAnswer: "NON_VINTAGE",
      });
      expect(nv.vintageAnswer).toBe("NON_VINTAGE");
      // Floor met: it stays listed (still NEEDS_DETAILS) until confirm.
      expect(nv.status).toBe("NEEDS_DETAILS");
    });
  });

  it("a draft set aside with its floor met is still NEEDS_DETAILS (FR-1)", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      const saved = await actor.saveDraft(userCtx(owner, "r"), {
        fields: { name: "Demo Red", attributes: { style: "RED" } },
        confirmedFields: [],
        vintageAnswer: "NON_VINTAGE",
      });
      expect(saved.status).toBe("NEEDS_DETAILS");
    });
  });

  it("a named beer set aside with Finish later is NEEDS_DETAILS, though its floor is just a name (F-41)", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      await seedReferenceValues(db);
      const actor = await activate(
        newOnboardingActor(
          randomUUID(),
          db,
          provider(),
          undefined,
          brandRegistry(db),
        ),
      );
      await actor.openDraft(userCtx(owner, "r"), { itemType: "BEER" });
      const saved = await actor.saveDraft(userCtx(owner, "r"), {
        fields: { name: "Demo Pale Ale" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      expect(saved.status).toBe("NEEDS_DETAILS");
    });
  });

  it("H5-4: finishes the draft as the kind chosen in the sheet, and refuses a non-kind", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const kindOf = async () =>
        (
          await db.execute<{ itemType: string }>(sql`
            select item_type as "itemType" from public.item_onboardings
            where id = ${onboardingId}::uuid
          `)
        ).rows[0]?.itemType;
      await expect(
        actor.saveDraft(ctx, {
          itemType: "CIDER" as never,
          fields: { name: "Demo" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await kindOf()).toBe("WINE");
      const saved = await actor.saveDraft(ctx, {
        itemType: "BEER",
        fields: { name: "Demo Märzen" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      });
      expect(saved.itemType).toBe("BEER");
      expect(await kindOf()).toBe("BEER");
      // Omitted keeps the kind already chosen.
      await actor.saveDraft(ctx, {
        fields: { name: "Demo Märzen" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      });
      expect(await kindOf()).toBe("BEER");
      // Someone else cannot change it.
      const stranger = await seedUser(db);
      await expect(
        actor.saveDraft(userCtx(stranger, "r"), {
          itemType: "SAKE",
          fields: { name: "Mine now" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await kindOf()).toBe("BEER");
    });
  });

  it("refuses another person's draft, as absent, and writes nothing", async () => {
    await withOnboardingDb(async (db) => {
      const { onboardingId, actor } = await openWineDraft(db);
      const stranger = await seedUser(db);
      await expect(
        actor.saveDraft(userCtx(stranger, "r"), {
          fields: { name: "Mine now" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await draftRow(db, onboardingId)).toMatchObject({
        status: "START",
        displayName: null,
        draftFields: null,
      });
    });
  });

  it("refuses a cellar the owner cannot write, as absent, and writes nothing", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor } = await openWineDraft(db);
      const other = await seedUser(db);
      const theirs = await seedCellar(db, other);
      await expect(
        actor.saveDraft(userCtx(owner, "r"), {
          cellarId: theirs,
          fields: { name: "Demo" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await draftRow(db, onboardingId)).toMatchObject({
        status: "START",
        cellarId: null,
      });
    });
  });

  it("refuses bad shapes before writing", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const bad = [
        { fields: [], confirmedFields: [], vintageAnswer: "UNANSWERED" },
        {
          fields: { name: 3 },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        },
        { fields: {}, confirmedFields: "name", vintageAnswer: "UNANSWERED" },
        // VM-2: the three go together, and a kind needs them.
        { quantity: 2, fields: { name: "Demo" } },
        { quantity: 2, confirmedFields: [] },
        { quantity: 2, fields: {}, confirmedFields: [] },
        { quantity: 2, confirmedFields: [], vintageAnswer: "UNANSWERED" },
        { quantity: 2, itemType: "BEER" },
        { quantity: 0 },
        { fields: {}, confirmedFields: [], vintageAnswer: "MAYBE" },
        {
          fields: { attributes: [] },
          confirmedFields: [],
          vintageAnswer: "VINTAGE",
        },
        {
          cellarId: "nope",
          fields: {},
          confirmedFields: [],
          vintageAnswer: "VINTAGE",
        },
      ];
      for (const input of bad) {
        await expect(
          actor.saveDraft(ctx, input as never),
        ).rejects.toBeInstanceOf(ValidationError);
      }
    });
  });

  it("VM-2: a count and a cellar alone leave everything else as it is", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, onboardingId, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      // Renamed on another page since this one read it.
      await actor.saveDraft(ctx, {
        fields: { name: "Renamed", brandName: "Maker", country: "SPAIN" },
        confirmedFields: ["name"],
        vintageAnswer: "NON_VINTAGE",
      });
      const before = await draftRow(db, onboardingId);
      const saved = await actor.saveDraft(ctx, { cellarId, quantity: 4 });
      expect(saved).toMatchObject({ cellarId, quantity: 4, noCellar: false });
      expect(await draftRow(db, onboardingId)).toEqual({ ...before, cellarId });
      // Null is left out too, and no cellar can be the answer.
      expect(
        await actor.saveDraft(ctx, {
          cellarId: null,
          noCellar: true,
          fields: null,
          confirmedFields: null,
          vintageAnswer: null,
        }),
      ).toMatchObject({ cellarId: null, quantity: 4, noCellar: true });
      expect(await draftRow(db, onboardingId)).toEqual(before);

      const stranger = await seedUser(db);
      const theirs = await seedCellar(db, stranger);
      await expect(
        actor.saveDraft(userCtx(stranger, "r"), { quantity: 9 }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        actor.saveDraft(ctx, { cellarId: theirs, quantity: 9 }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await actor.defaults(ctx)).toMatchObject({
        cellarId: null,
        quantity: 4,
      });
      await actor.discardDraft(ctx);
      await expect(
        actor.saveDraft(ctx, { quantity: 9 }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("WM-5: a save that names no cellar keeps the draft's own; null clears it", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, onboardingId, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const named = {
        fields: { name: "Renamed" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      } as const;
      await actor.saveDraft(ctx, { cellarId, quantity: 4 });
      expect(await actor.saveDraft(ctx, named)).toMatchObject({
        cellarId,
        quantity: 4,
        displayName: "Renamed",
      });
      // What the 1.11.0 client sends for "no cellar": null, never left out.
      expect(
        await actor.saveDraft(ctx, { ...named, cellarId: null }),
      ).toMatchObject({ cellarId: null, quantity: 4, noCellar: false });

      await actor.saveDraft(ctx, { cellarId: null, noCellar: true });
      expect(await actor.saveDraft(ctx, named)).toMatchObject({
        cellarId: null,
        noCellar: true,
      });
      // Turning the cellar down needs no null beside it.
      await actor.saveDraft(ctx, { cellarId });
      expect(await actor.saveDraft(ctx, { noCellar: true })).toMatchObject({
        cellarId: null,
        noCellar: true,
      });
      expect(await draftRow(db, onboardingId)).toMatchObject({
        cellarId: null,
      });
    });
  });

  it("refuses a closed session: its bottle is filed already", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      await actor.closeAsMatched(ctx);
      await expect(
        actor.saveDraft(ctx, {
          fields: { name: "Demo" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        actor.saveDraft(ctx, { quantity: 2 }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("start on a saved draft answers it as it stands, without a model call", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const onboardingId = randomUUID();
      const model = provider();
      const actor = await activate(newOnboardingActor(onboardingId, db, model));
      const ctx = userCtx(owner, "r");
      await actor.openDraft(ctx, { itemType: "WINE" });
      await actor.saveDraft(ctx, {
        fields: { name: "Demo" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      const again = await actor.start(ctx, { itemType: "WINE" });
      expect(again.status).toBe("NEEDS_DETAILS");
      expect((model as unknown as { calls: number }).calls).toBe(0);
    });
  });

  it("confirm from NEEDS_DETAILS follows the normal path into the draft's cellar, and keeps its link", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, onboardingId, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      await actor.saveDraft(ctx, {
        cellarId,
        fields: { name: "Demo Rioja" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      });
      const result = await actor.confirm(ctx, {
        name: "Demo Rioja",
        attributes: { vintage: null, style: "RED" },
        confirmedFields: ["name", "style"],
      });
      expect(result.cellarItemId).not.toBeNull();
      await drain(db);
      expect(await draftRow(db, onboardingId)).toMatchObject({
        status: "CONFIRMED",
        confirmedFields: ["name", "style"],
      });
      expect(
        await countOf(
          db,
          sql`select count(*) as count from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
        ),
      ).toBe(1);
      expect(
        await countOf(
          db,
          sql`select count(*) as count from public.cellar_items where cellar_id = ${cellarId}::uuid`,
        ),
      ).toBe(1);
      // A closed draft cannot be saved over.
      await expect(
        actor.saveDraft(ctx, {
          fields: {},
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("VH-11: Don't add to a cellar, chosen, stays until a cellar is; no cellar alone is not a choice", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const base = {
        fields: { name: "Demo Rioja" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED" as const,
      };
      const state = ({
        cellarId: into,
        noCellar,
      }: {
        cellarId: string | null;
        noCellar: boolean;
      }) => [into, noCellar];
      expect(state(await actor.saveDraft(ctx, base))).toEqual([null, false]);
      expect(
        state(await actor.saveDraft(ctx, { ...base, noCellar: true })),
      ).toEqual([null, true]);
      // A released client says nothing of it: the choice stands.
      expect(
        state(await actor.saveDraft(ctx, { ...base, quantity: 2 })),
      ).toEqual([null, true]);
      // Refused for a stranger, and into a stranger's cellar: nothing changes.
      const stranger = await seedUser(db);
      const theirs = await seedCellar(db, stranger);
      await expect(
        actor.saveDraft(userCtx(stranger, "r"), { ...base, noCellar: false }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        actor.saveDraft(ctx, { ...base, cellarId: theirs }),
      ).rejects.toBeInstanceOf(NotFoundError);
      // The outbox's Undo of a deleted cellar leaves it too.
      await actor.returnToCellar(systemCtx("r"), { cellarId });
      expect(state(await actor.defaults(ctx))).toEqual([null, true]);
      // Finished and taken back, it is still the choice.
      await actor.confirm(ctx, { ...RIOJA, cellarId: null });
      expect(state(await actor.reopenDraft(ctx))).toEqual([null, true]);
      expect(
        state(
          await actor.saveDraft(ctx, { ...base, cellarId, noCellar: true }),
        ),
      ).toEqual([cellarId, false]);
      // Chosen at the finish itself, over a draft that had a cellar.
      await actor.confirm(ctx, { ...RIOJA, cellarId: null, noCellar: true });
      expect(state(await actor.reopenDraft(ctx))).toEqual([null, true]);
    });
  });

  it("VN-4: Don't add to a cellar, picked at the camera, is kept from the start", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const cellarId = await seedCellar(db, owner);
      const ctx = userCtx(owner, "r");
      const started = async (
        input: { cellarId?: string; noCellar?: boolean },
        read: ItemDefaultsProvider = provider(),
      ) => {
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, read),
        );
        await actor.start(ctx, { itemType: "WINE", ...input }).catch(() => {});
        const { cellarId: into, noCellar } = await actor.get(ctx);
        return [into, noCellar];
      };
      expect(await started({ noCellar: true })).toEqual([null, true]);
      // A photo nobody could read keeps it too.
      expect(
        await started({ noCellar: true }, () =>
          Promise.reject(new Error("unreadable")),
        ),
      ).toEqual([null, true]);
      // A released client says nothing, and a cellar named wins.
      expect(await started({})).toEqual([null, false]);
      expect(await started({ cellarId, noCellar: true })).toEqual([
        cellarId,
        false,
      ]);
    });
  });

  /** Two kinds whose lists share a key and no word. */
  const seedKinds = (db: DbOrTx) =>
    db.execute(sql`
      with beer as (
        insert into public.beer_style (value) values ('ALTBIER')
        on conflict do nothing
      ), sake as (
        insert into public.sake_category (value) values ('JUNMAI')
        on conflict do nothing
      )
      insert into public.tea_category (value) values ('GREEN')
      on conflict do nothing
    `);

  it("R-191: a draft that becomes another kind keeps only what that kind has", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      await seedKinds(db);
      const ctx = userCtx(owner, "r");
      const save = async (
        itemType: "WINE" | "BEER" | "SAKE" | "TEA",
        attributes: Record<string, unknown>,
      ) => {
        const saved = await actor.saveDraft(ctx, {
          itemType,
          fields: { name: "Demo", brandName: "Demo Maker", attributes },
          confirmedFields: ["name", ...Object.keys(attributes)],
          vintageAnswer: "VINTAGE",
        });
        return {
          fields: JSON.parse(saved.draftFields ?? "null"),
          confirmed: saved.confirmedFields,
          vintage: saved.vintageAnswer,
        };
      };
      const wine = {
        style: "RED",
        vintage: "2015-01-01",
        region: "Margaux",
        alcoholContentPercentage: 13,
      };
      // As its own kind nothing is dropped.
      expect((await save("WINE", wine)).fields.attributes).toEqual(wine);
      expect(await save("BEER", wine)).toEqual({
        fields: {
          name: "Demo",
          description: null,
          country: null,
          brandName: "Demo Maker",
          attributes: { vintage: "2015-01-01", alcoholContentPercentage: 13 },
        },
        confirmed: ["name", "vintage", "alcoholContentPercentage"],
        vintage: "VINTAGE",
      });
      expect(await save("SAKE", { category: "GREEN", vintage: "x" })).toEqual({
        fields: expect.objectContaining({ attributes: {} }),
        confirmed: ["name"],
        vintage: "UNANSWERED",
      });
      // The new kind's own words, typed in the form with it, stay.
      expect(
        (await save("TEA", { category: "GREEN" })).fields.attributes,
      ).toEqual({ category: "GREEN" });
    });
  });

  it("R-191: a finish the item can't be made from is refused, and queues nothing", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, onboardingId, actor } = await openWineDraft(db);
      await seedKinds(db);
      const ctx = userCtx(owner, "r");
      await actor.saveDraft(ctx, {
        itemType: "BEER",
        fields: { name: "Demo" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      for (const wrong of [
        { attributes: { style: "RED", vintage: "2015-01-01" } },
        { attributes: { style: { value: "ALTBIER" } } },
        { country: "ATLANTIS" },
      ]) {
        await expect(
          actor.confirm(ctx, { name: "Demo", cellarId, ...wrong }),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      expect((await actor.get(ctx)).status).toBe("NEEDS_DETAILS");
      expect(await db.select().from(outbox)).toEqual([]);
      const made = await actor.confirm(ctx, {
        name: "Demo",
        cellarId,
        attributes: { style: "ALTBIER", vintage: "" },
      });
      await drain(db);
      const { rows } = await db.execute<{ style: string }>(sql`
        select b.style from public.beers b
        join public.cellar_items c on c.beer_id = b.id
        where b.item_onboarding_id = ${onboardingId}::uuid
      `);
      expect(rows).toEqual([{ style: "ALTBIER" }]);
      expect(made.cellarItemIds).toHaveLength(1);
    });
  });

  it("VM-2: a finish with no name uses the draft's own, as it is now", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      const { name: _none, ...unnamed } = RIOJA;
      // It has none yet.
      await expect(
        actor.confirm(ctx, { ...unnamed, cellarId: null }),
      ).rejects.toBeInstanceOf(ValidationError);
      await actor.saveDraft(ctx, {
        fields: { name: "Renamed elsewhere" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      });
      const stranger = await seedUser(db);
      await expect(
        actor.confirm(userCtx(stranger, "r"), { ...unnamed, cellarId: null }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await actor.confirm(ctx, { ...unnamed, cellarId: null });
      expect(await actor.reopenDraft(ctx)).toMatchObject({
        displayName: "Renamed elsewhere",
      });
    });
  });

  /** CAPTURE-13: a wine draft of three, and how many bottles its cellar holds. */
  const openCountedDraft = async (db: DbOrTx) => {
    const draft = await openWineDraft(db);
    const ctx = userCtx(draft.owner, "r");
    await draft.actor.saveDraft(ctx, {
      cellarId: draft.cellarId,
      fields: { name: "Demo Rioja" },
      confirmedFields: [],
      vintageAnswer: "UNANSWERED",
      quantity: 3,
    });
    const bottles = async () =>
      (
        await db.execute<{ id: string }>(sql`
          select id from public.cellar_items
          where cellar_id = ${draft.cellarId}::uuid order by id
        `)
      ).rows.map((row) => row.id);
    return { ...draft, ctx, bottles };
  };
  const RIOJA = {
    name: "Demo Rioja",
    attributes: { vintage: null, style: "RED" },
  };

  it("CAPTURE-13: a draft of three lands three bottles, and a second confirm adds none", async () => {
    await withOnboardingDb(async (db) => {
      const { ctx, actor, bottles } = await openCountedDraft(db);
      const first = await actor.confirm(ctx, RIOJA);
      // A double tap, or a retry after a lost answer, whatever it now asks for.
      const second = await actor.confirm(ctx, { ...RIOJA, quantity: 5 });
      expect(second.cellarItemIds).toEqual(first.cellarItemIds);
      expect(first.cellarItemIds).toHaveLength(3);
      expect(first.cellarItemIds[0]).toBe(first.cellarItemId);
      await drain(db);
      expect(await bottles()).toEqual([...first.cellarItemIds].sort());
    });
  });

  /** Files `itemId` as the draft's own bottle `n`, as `Which one?` does. */
  const fileBottle = async (
    db: DbOrTx,
    args: { id: string; cellarId: string; owner: string; name: string },
  ) => {
    const wine = randomUUID();
    const from = randomUUID();
    await db.execute(sql`
      insert into public.item_onboardings (id, user_id, item_type, status)
      values (${from}::uuid, ${args.owner}::uuid, 'WINE', 'CONFIRMED')
    `);
    await db.execute(sql`
      insert into public.wines
        (id, name, created_by_id, item_onboarding_id, vintage, style)
      values (${wine}::uuid, ${args.name}, ${args.owner}::uuid,
              ${from}::uuid, '2019-01-01', 'RED')
    `);
    await db.execute(sql`
      insert into public.cellar_items (id, cellar_id, wine_id, created_by)
      values (${args.id}::uuid, ${args.cellarId}::uuid, ${wine}::uuid,
              ${args.owner}::uuid)
    `);
  };

  describe("LB36: left while its label was being read", () => {
    const shot = async (db: DbOrTx, read: ItemDefaultsProvider) => {
      await seedReferenceValues(db);
      const owner = await seedUser(db);
      const ctx = userCtx(owner, "lb36");
      const cellarId = await seedCellar(db, owner);
      const front = await seedVerifiedFile(db, owner);
      const id = randomUUID();
      const actor = await activate(newOnboardingActor(id, db, read));
      await actor
        .start(ctx, {
          itemType: "WINE",
          frontLabelImageId: front,
          backLabelImageId: null,
          cellarId,
        })
        .catch(() => null);
      const listed = async () =>
        (
          await (
            await activate(createActor(DraftsCollectionActor, owner, db))
          ).toFinish(ctx, {})
        ).map((row) => [row.id, row.reason, row.need]);
      return { owner, ctx, cellarId, front, id, actor, listed };
    };

    it("a clean read becomes a draft with what it read, confirmed by nobody", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor, listed, id, front, cellarId } = await shot(
          db,
          provider({
            ...fakeDefaults,
            defaults: {
              ...fakeDefaults.defaults,
              brandName: "Test",
              fieldConfidence: { name: 0.9 },
            },
            raw: '{"labelItemType":"WINE"}',
          }),
        );
        expect(await listed()).toEqual([]);
        const kept = await actor.saveDraft(ctx, {});
        expect(kept).toMatchObject({
          status: "NEEDS_DETAILS",
          itemType: "WINE",
          cellarId,
          displayName: "Château Test",
          displayMaker: "Test",
          confirmedFields: [],
          vintageAnswer: "VINTAGE",
          imageId: front,
        });
        expect(JSON.parse(kept.draftFields ?? "null")).toEqual({
          name: "Château Test",
          brandName: "Test",
          country: null,
          description: null,
          attributes: { vintage: "2019-01-01", style: "RED" },
        });
        expect(await listed()).toEqual([[id, "UNFINISHED", "CHECK_NAME"]]);
      });
    });

    it("in the kind its label says", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor } = await shot(
          db,
          provider({
            ...fakeDefaults,
            defaults: { name: "Orval" },
            raw: '{"labelItemType":"BEER"}',
            detectedItemType: "BEER",
          }),
        );
        expect(await actor.saveDraft(ctx, {})).toMatchObject({
          status: "NEEDS_DETAILS",
          itemType: "BEER",
          vintageAnswer: "UNANSWERED",
        });
      });
    });

    it("a photo that couldn't be read stays one", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor, listed, id } = await shot(db, async () => {
          throw new Error("the model fell over");
        });
        await actor.saveDraft(ctx, {});
        expect(await listed()).toEqual([[id, "FAILED_PHOTO", "PHOTO"]]);
      });
    });

    it("one that asks Which one? goes on asking", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor, listed, id } = await shot(db, provider());
        await db.execute(sql`
          update public.item_onboardings set defaults = defaults || ${JSON.stringify(
            {
              [CATALOG_CANDIDATES_KEY]: [1, 2].map(() => ({
                type: "WINE",
                id: randomUUID(),
                confidence: 0.6,
              })),
            },
          )}::jsonb where id = ${id}::uuid
        `);
        await actor.onActivate();
        expect(await actor.saveDraft(ctx, {})).toMatchObject({
          status: "COMPLETED",
        });
        expect(await listed()).toEqual([[id, "WHICH_ONE", "SEVERAL_MATCHES"]]);
      });
    });

    it("one saved or deleted since is not touched", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor } = await shot(db, provider());
        const saved = await actor.saveDraft(ctx, {
          fields: { name: "Mine" },
          confirmedFields: ["name"],
          vintageAnswer: "UNANSWERED",
        });
        expect(await actor.saveDraft(ctx, {})).toEqual(saved);
        await actor.discardDraft(ctx);
        expect(await actor.saveDraft(ctx, {})).toMatchObject({
          status: "DISCARDED",
        });
      });
    });

    it("one whose bottle is in is no draft", async () => {
      await withOnboardingDb(async (db) => {
        const { ctx, actor, owner, cellarId, id, listed } = await shot(
          db,
          provider(),
        );
        await fileBottle(db, {
          id: draftBottleId(id, 0, 0),
          cellarId,
          owner,
          name: "Château Test",
        });
        expect(await actor.saveDraft(ctx, {})).toMatchObject({
          status: "MATCHED",
        });
        expect(await listed()).toEqual([]);
      });
    });

    it("someone else's is absent", async () => {
      await withOnboardingDb(async (db) => {
        const { actor } = await shot(db, provider());
        const stranger = await seedUser(db);
        await expect(
          actor.saveDraft(userCtx(stranger, "r"), {}),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });
  });

  it("WM-1: confirm refuses an open draft that has a bottle in any cellar, and writes nothing", async () => {
    await withOnboardingDb(async (db) => {
      const draft = await openCountedDraft(db);
      const { ctx, actor, owner, onboardingId } = draft;
      const elsewhere = await seedCellar(db, owner);
      // Not the first bottle: the first was taken out, this one was left.
      const id = draftBottleId(onboardingId, 0, 1);
      await fileBottle(db, {
        id,
        cellarId: elsewhere,
        owner,
        name: "Secret Riesling",
      });
      const before = await draftRow(db, onboardingId);
      for (const input of [RIOJA, { ...RIOJA, cellarId: null }]) {
        const refused = await actor
          .confirm(ctx, input)
          .catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(ConflictError);
        expect(String(refused)).not.toContain("Secret Riesling");
        expect(String(refused)).not.toContain(elsewhere);
      }
      await drain(db);
      expect(await draftRow(db, onboardingId)).toEqual(before);
      expect(await draft.bottles()).toEqual([]);

      // Undo took it out: the same draft can be added.
      await db.execute(
        sql`delete from public.cellar_items where id = ${id}::uuid`,
      );
      await actor.confirm(ctx, RIOJA);
      await drain(db);
      expect(await draft.bottles()).toHaveLength(3);
    });
  });

  it("WM-1: a finish retried after its bottles landed answers as before, and one partly undone can be finished again", async () => {
    await withOnboardingDb(async (db) => {
      const { ctx, actor, bottles } = await openCountedDraft(db);
      const first = await actor.confirm(ctx, RIOJA);
      await drain(db);
      expect(await actor.confirm(ctx, RIOJA)).toMatchObject({
        alreadyFinished: true,
        item: first.item,
        cellarItemIds: first.cellarItemIds,
      });

      // Undo: one bottle taken out, two that could not be, the draft reopened.
      await db.execute(sql`
        delete from public.cellar_items
        where id = ${first.cellarItemIds[0] ?? ""}::uuid
      `);
      await actor.reopenDraft(ctx);
      const again = await actor.confirm(ctx, RIOJA);
      await drain(db);
      expect(again.item.id).not.toBe(first.item.id);
      expect(await bottles()).toHaveLength(5);
    });
  });

  it("CAPTURE-13: all of the bottles are queued or none: a confirm that fails leaves the draft and no bottle", async () => {
    await withOnboardingDb(async (db) => {
      const { ctx, actor, bottles, onboardingId } = await openCountedDraft(db);
      bottlesQueueable = 1;
      try {
        await expect(actor.confirm(ctx, RIOJA)).rejects.toThrow("refused");
      } finally {
        bottlesQueueable = Number.POSITIVE_INFINITY;
      }
      await drain(db);
      expect(await bottles()).toEqual([]);
      expect((await draftRow(db, onboardingId))?.status).toBe("NEEDS_DETAILS");
    });
  });

  it("CAPTURE-13: the count asked for at confirm wins; one saved without a count keeps the draft's", async () => {
    await withOnboardingDb(async (db) => {
      const { ctx, actor, bottles, cellarId } = await openCountedDraft(db);
      const saved = await actor.saveDraft(ctx, {
        cellarId,
        fields: { name: "Demo Rioja" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      expect(saved.quantity).toBe(3);
      await actor.confirm(ctx, { ...RIOJA, quantity: 2 });
      await drain(db);
      expect(await bottles()).toHaveLength(2);
    });
  });

  it("CAPTURE-13: a count that is not 1 to 99 is refused, and a draft nobody counted is one", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, actor, cellarId } = await openWineDraft(db);
      const ctx = userCtx(owner, "r");
      for (const quantity of [0, -3, 1.5, 100]) {
        await expect(
          actor.confirm(ctx, { ...RIOJA, cellarId, quantity }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.saveDraft(ctx, {
            fields: {},
            confirmedFields: [],
            vintageAnswer: "UNANSWERED",
            quantity,
          }),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      const filed = await actor.confirm(ctx, { ...RIOJA, cellarId });
      expect(filed.cellarItemIds).toEqual([filed.cellarItemId]);
    });
  });

  it("confirm re-checks the draft's cellar: one the owner lost access to is refused", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const other = await seedUser(db);
      await seedReferenceValues(db);
      // Shared with the owner as a co-owner, then unshared.
      const shared = await seedCellar(db, other);
      await db.execute(sql`
        insert into public.cellar_owners (cellar_id, user_id) values (${shared}::uuid, ${owner}::uuid)
      `);
      const onboardingId = randomUUID();
      const actor = await activate(newOnboardingActor(onboardingId, db));
      const ctx = userCtx(owner, "r");
      await actor.openDraft(ctx, { itemType: "WINE" });
      await actor.saveDraft(ctx, {
        cellarId: shared,
        fields: { name: "Demo" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      await db.execute(
        sql`delete from public.cellar_owners where cellar_id = ${shared}::uuid`,
      );
      await expect(
        actor.confirm(ctx, {
          name: "Demo",
          attributes: { vintage: null, style: "RED" },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe.skipIf(skip)("ItemOnboardingActor.confirmItemFields (F-75)", () => {
  /** A confirmed wine session whose read guessed name and country. */
  const seedGuessedWine = async (db: DbOrTx, owner: string) => {
    await db.execute(
      sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
    );
    const onboardingId = randomUUID();
    await db.execute(sql`
      insert into public.item_onboardings
        (id, user_id, item_type, status, defaults, confirmed_fields)
      values (${onboardingId}::uuid, ${owner}::uuid, 'WINE', 'CONFIRMED',
              ${JSON.stringify({ name: "Demo Red", fieldConfidence: { name: "sure", country: "check" } })}::jsonb,
              '{name}'::text[])
    `);
    const wineId = randomUUID();
    await db.execute(sql`
      insert into public.wines (id, name, created_by_id, style, item_onboarding_id)
      values (${wineId}::uuid, 'Demo Red', ${owner}::uuid, 'RED', ${onboardingId}::uuid)
    `);
    return { onboardingId, wineId };
  };
  const confirmedOf = async (db: DbOrTx, id: string) =>
    (
      await db.execute<{ confirmedFields: string[] }>(sql`
        select confirmed_fields as "confirmedFields"
        from public.item_onboardings where id = ${id}::uuid
      `)
    ).rows[0]?.confirmedFields;

  it("adds the fields the creator confirmed on the item's edit page, keeping the earlier ones", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const { onboardingId, wineId } = await seedGuessedWine(db, owner);
      const actor = await activate(newOnboardingActor(onboardingId, db));
      const dto = await actor.confirmItemFields(userCtx(owner, "r"), {
        item: { type: "WINE", id: wineId },
        fields: [" country ", "name"],
      });
      expect(dto.confirmedFields).toEqual(["name", "country"]);
      expect(await confirmedOf(db, onboardingId)).toEqual(["name", "country"]);
    });
  });

  it("refuses anyone but the creator, and an item another session made, writing nothing", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const stranger = await seedUser(db);
      const { onboardingId, wineId } = await seedGuessedWine(db, owner);
      const other = await seedGuessedWine(db, owner);
      const actor = await activate(newOnboardingActor(onboardingId, db));
      await expect(
        actor.confirmItemFields(userCtx(stranger, "r"), {
          item: { type: "WINE", id: wineId },
          fields: ["country"],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        actor.confirmItemFields(userCtx(owner, "r"), {
          item: { type: "WINE", id: other.wineId },
          fields: ["country"],
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await confirmedOf(db, onboardingId)).toEqual(["name"]);
    });
  });
});

describe.skipIf(skip)("ItemOnboardingActor.discardDraft (H-133, F-65)", () => {
  afterAll(closeTestDb);

  /** An owner with a saved wine draft aimed at a cellar of theirs. */
  const savedDraft = async (db: DbOrTx) => {
    const owner = await seedUser(db);
    await seedReferenceValues(db);
    const cellarId = await seedCellar(db, owner);
    const onboardingId = randomUUID();
    const actor = await activate(newOnboardingActor(onboardingId, db));
    const ctx = userCtx(owner, "r");
    await actor.openDraft(ctx, { itemType: "WINE" });
    await actor.saveDraft(ctx, {
      cellarId,
      fields: { name: "Demo Rioja" },
      confirmedFields: [],
      vintageAnswer: "UNANSWERED",
    });
    return { owner, cellarId, onboardingId, actor, ctx };
  };
  const statusOf = async (db: DbOrTx, id: string) =>
    (
      await db.execute<{ status: string }>(
        sql`select status from public.item_onboardings where id = ${id}::uuid`,
      )
    ).rows[0]?.status;
  const drafts = async (db: DbOrTx, owner: string) =>
    activate(createActor(DraftsCollectionActor, owner, db));

  it("discards the owner's draft: it leaves Needs details and every count, and nothing is created", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, cellarId, onboardingId, actor, ctx } =
        await savedDraft(db);
      const collection = await drafts(db, owner);
      expect(await collection.needsDetailsCount(ctx, {})).toBe(1);

      const discarded = await actor.discardDraft(ctx);
      expect(discarded.status).toBe("DISCARDED");
      expect(await statusOf(db, onboardingId)).toBe("DISCARDED");
      expect(await collection.needsDetails(ctx, {})).toEqual([]);
      expect(await collection.needsDetailsCount(ctx, {})).toBe(0);
      expect(await collection.needsDetailsCount(ctx, { cellarId })).toBe(0);
      expect(await collection.unconfirmedBottleCount(ctx)).toBe(0);
      expect(
        await countOf(
          db,
          sql`select count(*)::int as n from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
        ),
      ).toBe(0);
      expect(
        await countOf(
          db,
          sql`select count(*)::int as n from public.outbox where payload::text like ${`%${onboardingId}%`}`,
        ),
      ).toBe(0);
      // Idempotent.
      expect((await actor.discardDraft(ctx)).status).toBe("DISCARDED");
    });
  });

  it("refuses a stranger as absent and leaves the draft listed", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      const stranger = await seedUser(db);
      await expect(
        actor.discardDraft(userCtx(stranger, "r")),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await statusOf(db, onboardingId)).toBe("NEEDS_DETAILS");
      expect(await (await drafts(db, owner)).needsDetailsCount(ctx, {})).toBe(
        1,
      );
    });
  });

  it("a discarded draft cannot be saved, confirmed or restarted back into the lists", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      await actor.discardDraft(ctx);
      await expect(
        actor.saveDraft(ctx, {
          fields: { name: "Again" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        actor.confirm(ctx, {
          name: "Demo Rioja",
          attributes: { vintage: null, style: "RED" },
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect((await actor.start(ctx, { itemType: "WINE" })).status).toBe(
        "DISCARDED",
      );
      expect(await statusOf(db, onboardingId)).toBe("DISCARDED");
      expect(await (await drafts(db, owner)).needsDetailsCount(ctx, {})).toBe(
        0,
      );
    });
  });

  it("refuses a filed session: its bottle exists already", async () => {
    await withOnboardingDb(async (db) => {
      const owner = await seedUser(db);
      const onboardingId = randomUUID();
      const actor = await activate(newOnboardingActor(onboardingId, db));
      const ctx = userCtx(owner, "r");
      await actor.openDraft(ctx, { itemType: "WINE" });
      await actor.closeAsMatched(ctx);
      await expect(actor.discardDraft(ctx)).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(await statusOf(db, onboardingId)).toBe("MATCHED");
    });
  });
});

describe.skipIf(skip)("ItemOnboardingActor.reopenDraft (F-209)", () => {
  afterAll(closeTestDb);

  const savedDraft = async (db: DbOrTx) => {
    const owner = await seedUser(db);
    await seedReferenceValues(db);
    const cellarId = await seedCellar(db, owner);
    const onboardingId = randomUUID();
    const actor = await activate(newOnboardingActor(onboardingId, db));
    const ctx = userCtx(owner, "r");
    await actor.openDraft(ctx, { itemType: "WINE" });
    await actor.saveDraft(ctx, {
      cellarId,
      fields: { name: "Demo Rioja", brandName: "Demo Maker" },
      confirmedFields: [],
      vintageAnswer: "UNANSWERED",
    });
    return { owner, cellarId, onboardingId, actor, ctx };
  };
  const rowOf = async (db: DbOrTx, id: string) =>
    (
      await db.execute<{ status: string; draft_fields: unknown }>(
        sql`select status, draft_fields from public.item_onboardings where id = ${id}::uuid`,
      )
    ).rows[0];
  const listed = async (db: DbOrTx, owner: string, ctx: Ctx) =>
    (await activate(createActor(DraftsCollectionActor, owner, db))).toFinish(
      ctx,
      {},
    );

  it("an undone finish puts the draft back on To finish as it was finished, and finishing again makes the item from the new fields", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      // The client's finish: confirm with no cellar (it files the bottle).
      const first = await actor.confirm(ctx, {
        name: "Demo Rioja",
        cellarId: null,
        attributes: { vintage: null, style: "RED" },
      });
      await drain(db);
      expect(await listed(db, owner, ctx)).toEqual([]);

      const reopened = await actor.reopenDraft(ctx);
      expect(reopened.status).toBe("NEEDS_DETAILS");
      const after = await rowOf(db, onboardingId);
      expect(after?.draft_fields).toMatchObject({
        name: "Demo Rioja",
        attributes: { style: "RED" },
      });
      const rows = await listed(db, owner, ctx);
      expect(rows.map((row) => row.id)).toEqual([onboardingId]);
      // Idempotent.
      expect((await actor.reopenDraft(ctx)).status).toBe("NEEDS_DETAILS");

      const second = await actor.confirm(ctx, {
        name: "Demo Rioja Reserva",
        cellarId: null,
        attributes: { vintage: null, style: "RED" },
      });
      expect(second.item.id).not.toBe(first.item.id);
      await drain(db);
      const names = (
        await db.execute<{ name: string }>(
          sql`select name from public.wines where id = ${second.item.id}::uuid`,
        )
      ).rows.map((row) => row.name);
      expect(names).toEqual(["Demo Rioja Reserva"]);
      // A retry of the second finish names the same item.
      expect((await actor.confirm(ctx, { name: "x" } as never)).item.id).toBe(
        second.item.id,
      );
    });
  });

  it("R-95, R-97: an undone finish comes back as it was finished: count, type, style, NV, region and cellar", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      const other = await seedCellar(db, owner);
      await db.execute(sql`
        with style as (
          insert into public.wine_style (value) values ('SPARKLING')
          on conflict do nothing
        )
        insert into public.country (value) values ('ES') on conflict do nothing
      `);
      await actor.saveDraft(ctx, {
        fields: { name: "Demo" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
        quantity: 3,
      });
      await actor.confirm(ctx, {
        name: "Demo Cava",
        country: "ES",
        attributes: { vintage: null, style: "SPARKLING", region: "Penedes" },
        confirmedFields: ["style", "vintage"],
        cellarId: other,
        quantity: 2,
      });
      const back = await actor.reopenDraft(ctx);
      expect(back).toMatchObject({
        status: "NEEDS_DETAILS",
        quantity: 2,
        cellarId: other,
        vintageAnswer: "NON_VINTAGE",
        confirmedFields: ["style", "vintage"],
        displayName: "Demo Cava",
      });
      expect(JSON.parse(back.draftFields ?? "null")).toMatchObject({
        name: "Demo Cava",
        country: "ES",
        attributes: { style: "SPARKLING", region: "Penedes" },
      });
      // A refused finish, another person's or into another's cellar, keeps
      // nothing of what it was sent.
      const stranger = await seedUser(db);
      const theirs = await seedCellar(db, stranger);
      const wrong = {
        name: "Theirs",
        attributes: { vintage: "2019-01-01", style: "RED" },
      };
      await expect(
        actor.confirm(userCtx(stranger, "r"), wrong),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        actor.confirm(ctx, { ...wrong, cellarId: theirs }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect((await rowOf(db, onboardingId))?.draft_fields).toMatchObject({
        name: "Demo Cava",
      });
    });
  });

  it("R-98: only a confirm that finishes the draft says it did", async () => {
    await withOnboardingDb(async (db) => {
      const { actor, ctx } = await savedDraft(db);
      const input = {
        name: "Demo Rioja",
        attributes: { vintage: null, style: "RED" },
      };
      expect((await actor.confirm(ctx, input)).alreadyFinished).toBe(false);
      expect((await actor.confirm(ctx, input)).alreadyFinished).toBe(true);
    });
  });

  it("reopens a +1 of a catalogue item (MATCHED) too", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      await actor.closeAsMatched(ctx);
      expect((await actor.reopenDraft(ctx)).status).toBe("NEEDS_DETAILS");
      expect((await listed(db, owner, ctx)).map((row) => row.id)).toEqual([
        onboardingId,
      ]);
    });
  });

  it("R-32: every finish files the draft's own bottle ids, which move on after an Undo", async () => {
    await withOnboardingDb(async (db) => {
      const { cellarId, onboardingId, actor, ctx } = await savedDraft(db);
      const input = {
        name: "Demo Rioja",
        cellarId,
        quantity: 3,
        attributes: { vintage: null, style: "RED" },
      };
      const ids = (reopenCount: number) =>
        [0, 1, 2].map((n) => draftBottleId(onboardingId, reopenCount, n));
      expect((await actor.confirm(ctx, input)).cellarItemIds).toEqual(ids(0));
      expect((await actor.confirm(ctx, input)).cellarItemIds).toEqual(ids(0));
      await drain(db);
      await actor.reopenDraft(ctx);
      expect((await actor.confirm(ctx, input)).cellarItemIds).toEqual(ids(1));
    });
  });

  it("R-32: a draft whose bottle was a catalogue item's is not confirmed again, by its owner or a stranger", async () => {
    await withOnboardingDb(async (db) => {
      const { cellarId, onboardingId, actor, ctx } = await savedDraft(db);
      const input = {
        name: "Demo Rioja",
        cellarId,
        attributes: { vintage: null, style: "RED" },
      };
      await actor.closeAsMatched(ctx);
      await expect(actor.confirm(ctx, input)).rejects.toBeInstanceOf(
        ConflictError,
      );
      const stranger = userCtx(await seedUser(db), "r");
      await expect(actor.confirm(stranger, input)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await drain(db);
      expect((await rowOf(db, onboardingId))?.status).toBe("MATCHED");
      expect(
        await countOf(
          db,
          sql`select count(*)::int as n from public.wines where item_onboarding_id = ${onboardingId}::uuid`,
        ),
      ).toBe(0);
    });
  });

  it("H5-202: each real reopen bumps reopenCount; an idempotent one does not", async () => {
    await withOnboardingDb(async (db) => {
      const { actor, ctx } = await savedDraft(db);
      expect((await actor.get(ctx)).reopenCount).toBe(0);
      await actor.closeAsMatched(ctx);
      expect((await actor.reopenDraft(ctx)).reopenCount).toBe(1);
      expect((await actor.reopenDraft(ctx)).reopenCount).toBe(1);
      await actor.closeAsMatched(ctx, { expectedReopenCount: 1 });
      expect((await actor.reopenDraft(ctx)).reopenCount).toBe(2);
    });
  });

  it("H5-202: a close sent before a reopen lands late and leaves the draft on To finish", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      // Tab A closes (+1) having seen count 0; Undo reopens (count 1)…
      await actor.closeAsMatched(ctx, { expectedReopenCount: 0 });
      await actor.reopenDraft(ctx);
      // …then a retry of that same close arrives late.
      const late = await actor.closeAsMatched(ctx, { expectedReopenCount: 0 });
      expect(late.status).toBe("NEEDS_DETAILS");
      expect(late.reopenCount).toBe(1);
      expect((await rowOf(db, onboardingId))?.status).toBe("NEEDS_DETAILS");
      expect((await listed(db, owner, ctx)).map((row) => row.id)).toEqual([
        onboardingId,
      ]);
      // A close that saw the reopen still closes.
      expect(
        (await actor.closeAsMatched(ctx, { expectedReopenCount: 1 })).status,
      ).toBe("MATCHED");
    });
  });

  it("H5-202: a stranger can neither close nor reopen, whatever count they send", async () => {
    await withOnboardingDb(async (db) => {
      const { onboardingId, actor, ctx } = await savedDraft(db);
      const stranger = userCtx(await seedUser(db), "r");
      await expect(
        actor.closeAsMatched(stranger, { expectedReopenCount: 0 }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await actor.closeAsMatched(ctx);
      await expect(actor.reopenDraft(stranger)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      const row = (
        await db.execute<{ status: string; reopen_count: number }>(
          sql`select status, reopen_count from public.item_onboardings where id = ${onboardingId}::uuid`,
        )
      ).rows[0];
      expect(row).toEqual({ status: "MATCHED", reopen_count: 0 });
    });
  });

  it("F-7: Undo on a deleted draft puts it back on To finish with its fields as they were", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, onboardingId, actor, ctx } = await savedDraft(db);
      const before = await rowOf(db, onboardingId);
      await actor.discardDraft(ctx);
      expect((await rowOf(db, onboardingId))?.status).toBe("DISCARDED");
      expect(await listed(db, owner, ctx)).toEqual([]);

      const reopened = await actor.reopenDraft(ctx);
      expect(reopened.status).toBe("NEEDS_DETAILS");
      expect(await rowOf(db, onboardingId)).toEqual({
        status: "NEEDS_DETAILS",
        draft_fields: before?.draft_fields,
      });
      expect((await listed(db, owner, ctx)).map((row) => row.id)).toEqual([
        onboardingId,
      ]);
      // Idempotent on NEEDS_DETAILS: a second Undo changes nothing.
      const again = await actor.reopenDraft(ctx);
      expect(again.status).toBe("NEEDS_DETAILS");
      expect(again.reopenCount).toBe(reopened.reopenCount);
      // The draft still saves (a discarded one refuses saveDraft).
      await actor.saveDraft(ctx, {
        fields: { name: "Demo Rioja Crianza", brandName: "Demo Maker" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
    });
  });

  it("YA-4: Undo on a delete keeps the ids of its bottles; Undo on a finish moves them on", async () => {
    await withOnboardingDb(async (db) => {
      const { actor, ctx } = await savedDraft(db);
      await actor.discardDraft(ctx);
      expect((await actor.reopenDraft(ctx)).reopenCount).toBe(0);
      await actor.closeAsMatched(ctx);
      expect((await actor.reopenDraft(ctx)).reopenCount).toBe(1);
    });
  });

  it("refuses a stranger as absent, even on a deleted draft", async () => {
    await withOnboardingDb(async (db) => {
      const { onboardingId, actor, ctx } = await savedDraft(db);
      await actor.discardDraft(ctx);
      const stranger = await seedUser(db);
      await expect(
        actor.reopenDraft(userCtx(stranger, "r")),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect((await rowOf(db, onboardingId))?.status).toBe("DISCARDED");
    });
  });
});

describe.skipIf(skip)(
  "ItemOnboardingActor.draftImageUrls (H-133, F-71)",
  () => {
    afterAll(closeTestDb);

    /** The batch actor, keyed at `viewer`, with a signer that counts calls. */
    const batchActor = async (db: DbOrTx, viewer: string) => {
      const signed: string[] = [];
      const signImage: ImageSigner = async (key) => {
        signed.push(key);
        return `https://files.example/${key}`;
      };
      const actor = await activate(
        new ItemOnboardingActor(
          daprClient(),
          new ActorId(draftImageBatchActorId(viewer)),
          db,
          unconfiguredItemDefaults,
          async (_ctx, code) => ({ code }),
          async () => {
            throw new Error("no BrandRegistryActor in this test");
          },
          dbVerifyFile(db),
          undefined,
          signImage,
        ),
      );
      return { actor, signed };
    };
    const seedDraftWithImage = async (
      db: DbOrTx,
      userId: string,
      imageId: string | null,
    ) => {
      const id = randomUUID();
      await db.execute(sql`
      insert into public.item_onboardings (id, user_id, item_type, status, image_id, front_label_image_id)
      values (${id}::uuid, ${userId}::uuid, 'WINE', 'NEEDS_DETAILS', ${imageId}::uuid, ${imageId}::uuid)
    `);
      return id;
    };
    const keyOf = async (db: DbOrTx, fileId: string) =>
      (
        await db.execute<{ key: string }>(
          sql`select key from public.files where id = ${fileId}::uuid`,
        )
      ).rows[0]?.key;

    it("signs a page of the viewer's draft pictures in one call, aligned, null where there is none", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const fileA = await seedVerifiedFile(db, owner);
        const fileB = await seedVerifiedFile(db, owner);
        const theirFile = await seedVerifiedFile(db, stranger);
        const unverified = await seedUnverifiedFile(db, owner);
        const a = await seedDraftWithImage(db, owner, fileA);
        const b = await seedDraftWithImage(db, owner, fileB);
        const noImage = await seedDraftWithImage(db, owner, null);
        const theirs = await seedDraftWithImage(db, stranger, theirFile);
        const notVerified = await seedDraftWithImage(db, owner, unverified);
        const { actor, signed } = await batchActor(db, owner);

        const urls = await actor.draftImageUrls(userCtx(owner, "r"), {
          onboardingIds: [a, noImage, theirs, b.toUpperCase(), notVerified, a],
        });
        const keyA = await keyOf(db, fileA);
        const keyB = await keyOf(db, fileB);
        expect(urls.map((u) => u?.url ?? null)).toEqual([
          `https://files.example/${keyA}`,
          null,
          null,
          `https://files.example/${keyB}`,
          null,
          `https://files.example/${keyA}`,
        ]);
        expect(urls[0]?.expiresAt).toMatch(/^\d{4}-/);
        // One signature per picture, none for anything the viewer cannot see.
        expect(signed.sort()).toEqual([keyA, keyB].sort());
      });
    });

    it("R-111: a read nobody answered shows its label, name and maker; once saved, the draft's own words", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const front = await seedVerifiedFile(db, owner);
        const id = randomUUID();
        await db.execute(sql`
          insert into public.item_onboardings (id, user_id, item_type, status, front_label_image_id, defaults)
          values (${id}::uuid, ${owner}::uuid, 'WINE', 'COMPLETED', ${front}::uuid,
                  ${JSON.stringify({ name: "Demo Rioja", brandName: "Demo Maker" })}::jsonb)
        `);
        const { actor } = await batchActor(db, owner);
        const [picture] = await actor.draftImageUrls(userCtx(owner, "r"), {
          onboardingIds: [id],
        });
        expect(picture?.url).toBe(
          `https://files.example/${await keyOf(db, front)}`,
        );
        const draft = await activate(newOnboardingActor(id, db));
        expect(await draft.get(userCtx(owner, "r"))).toMatchObject({
          imageId: front,
          displayName: "Demo Rioja",
          displayMaker: "Demo Maker",
        });
        const saved = await draft.saveDraft(userCtx(owner, "r"), {
          fields: {},
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        });
        expect(saved).toMatchObject({ displayName: null, displayMaker: null });
      });
    });

    it("signs only for the viewer it is keyed by, and bounds the batch", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const { actor } = await batchActor(db, owner);
        await expect(
          actor.draftImageUrls(userCtx(stranger, "r"), { onboardingIds: [] }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          actor.draftImageUrls(userCtx(owner, "r"), {
            onboardingIds: Array.from(
              { length: DRAFT_IMAGE_BATCH_MAX_IDS + 1 },
              () => randomUUID(),
            ),
          }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.draftImageUrls(userCtx(owner, "r"), {
            onboardingIds: ["not-a-uuid"],
          }),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(
          await actor.draftImageUrls(userCtx(owner, "r"), {
            onboardingIds: [],
          }),
        ).toEqual([]);
      });
    });
  },
);

/* -------------------------------------------------------------------------- */
/* MC-whichone (H-44): the candidate store                                     */
/* -------------------------------------------------------------------------- */

describe("pickCandidates (MC-whichone)", () => {
  const row = (name: string, score: number, type = "BEER") => ({
    item_type: type,
    item_id: randomUUID(),
    name,
    score,
  });

  it("a name only one item has exactly is that item alone (the sure path)", () => {
    const exact = row("Demo  tripel", 0.7);
    const picked = pickCandidates(" demo Tripel ", [
      row("Demo Tripel Reserve", 0.9),
      exact,
    ]);
    expect(picked.map((c) => c.item.id)).toEqual([exact.item_id]);
  });

  it("otherwise keeps the best four within the spread, best first", () => {
    const rows = [0.95, 0.9, 0.85, 0.8, 0.75, 0.6].map((score, i) =>
      row(`Demo ${i}`, score),
    );
    const picked = pickCandidates("Demo", rows);
    expect(picked.map((c) => c.confidence)).toEqual([0.95, 0.9, 0.85, 0.8]);
    const spread = pickCandidates("Demo", [row("A", 0.9), row("B", 0.6)]);
    expect(spread.length).toBe(1);
    expect(0.9 - 0.6).toBeGreaterThan(CANDIDATE_SPREAD);
  });

  it("two items with the same exact name are both a question, and an unknown kind is dropped", () => {
    const picked = pickCandidates("Demo", [
      row("Demo", 1),
      row("Demo", 1, "WINE"),
      row("Demo", 1, "CIDER"),
    ]);
    expect(picked.map((c) => c.item.type).sort()).toEqual(["BEER", "WINE"]);
  });
});

describe("sameVintage (MC-whichone: catalog-match.ts's rule, NV is not dated)", () => {
  it("a wine: same year, or NV with NV (a NULL column); a read with no vintage matches nothing", () => {
    expect(sameVintage("WINE", { vintage: "2019-01-01" }, "2019-01-01")).toBe(
      true,
    );
    expect(sameVintage("WINE", { vintage: "2019" }, "2018-01-01")).toBe(false);
    expect(sameVintage("WINE", { vintage: "NV" }, null)).toBe(true);
    expect(sameVintage("WINE", { vintage: "Non-Vintage" }, null)).toBe(true);
    expect(sameVintage("WINE", { vintage: "NV" }, "2019-01-01")).toBe(false);
    expect(sameVintage("WINE", { vintage: "2019" }, null)).toBe(false);
    expect(sameVintage("WINE", {}, null)).toBe(false);
    expect(sameVintage("WINE", {}, "2019-01-01")).toBe(false);
  });

  it("a beer, spirit or sake also matches with no vintage on either side; coffee and tea always", () => {
    expect(sameVintage("BEER", {}, null)).toBe(true);
    expect(sameVintage("BEER", { vintage: "2020" }, null)).toBe(false);
    expect(sameVintage("SAKE", { vintageYear: 2020 }, "2020")).toBe(true);
    expect(sameVintage("SAKE", { vintageYear: "2020" }, "2021")).toBe(false);
    expect(sameVintage("COFFEE", { vintage: "2020" }, null)).toBe(true);
  });
});

describe.skipIf(skip)(
  "ItemOnboardingActor candidate store (MC-whichone, H-44)",
  () => {
    afterAll(closeTestDb);

    const seedItem = async (
      db: DbOrTx,
      type: "BEER" | "WINE",
      name: string,
      createdById: string,
      vintage: string | null = null,
    ): Promise<string> => {
      const onboardingId = randomUUID();
      await db.execute(sql`
      insert into public.item_onboardings (id, user_id, item_type, status)
      values (${onboardingId}::uuid, ${createdById}::uuid, ${type}, 'CONFIRMED')
    `);
      const id = randomUUID();
      if (type === "BEER") {
        await db.execute(sql`
        insert into public.beers (id, name, created_by_id, item_onboarding_id)
        values (${id}::uuid, ${name}, ${createdById}::uuid, ${onboardingId}::uuid)
      `);
      } else {
        await seedReferenceValues(db);
        await db.execute(sql`
        insert into public.wines (id, name, created_by_id, vintage, style, item_onboarding_id)
        values (${id}::uuid, ${name}, ${createdById}::uuid, ${vintage}::date, 'RED', ${onboardingId}::uuid)
      `);
      }
      return id;
    };

    const readOf = (name: string, detected: "BEER" | null) => ({
      defaults: { name, fieldConfidence: { name: "sure" } },
      raw: JSON.stringify({ labelItemType: detected ?? "NONE" }),
      model: "test-vision-1",
      confidence: 0.8,
      brandName: null,
      detectedItemType: detected,
    });

    /** Three beers and a wine sharing a made-up word, by someone else. */
    const seedCatalog = async (db: DbOrTx) => {
      const maker = await seedUser(db);
      const word = `Zorvak${randomUUID().slice(0, 6)}`;
      const tripel = await seedItem(db, "BEER", `${word} Tripel`, maker);
      const blond = await seedItem(db, "BEER", `${word} Blond`, maker);
      const dubbel = await seedItem(db, "BEER", `${word} Dubbel`, maker);
      const rouge = await seedItem(db, "WINE", `${word} Rouge`, maker);
      return { word, tripel, blond, dubbel, rouge };
    };

    const ids = (defaults: string | null) =>
      onboardingCandidatesOf(defaults)
        .map((c) => c.item.id)
        .sort();

    it("a read that matches several items of its kind stores them, and the session asks Which one?", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const { word, tripel, blond, dubbel } = await seedCatalog(db);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider(readOf(word, "BEER"))),
        );
        const dto = await actor.start(userCtx(owner, "r"), {
          itemType: "BEER",
        });
        expect(dto.status).toBe("COMPLETED");
        expect(ids(dto.defaults)).toEqual([tripel, blond, dubbel].sort());
        for (const candidate of onboardingCandidatesOf(dto.defaults)) {
          expect(candidate.item.type).toBe("BEER");
          expect(candidate.confidence).toBeGreaterThan(0);
          expect(candidate.confidence).toBeLessThanOrEqual(1);
        }
        expect(toFinishReasonOf(dto, false)).toBe("WHICH_ONE");
      });
    });

    it("a read that names one item exactly stores that one alone: no question", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const { word, tripel } = await seedCatalog(db);
        const actor = await activate(
          newOnboardingActor(
            randomUUID(),
            db,
            provider(readOf(`${word} tripel`, "BEER")),
          ),
        );
        const dto = await actor.start(userCtx(owner, "r"), {
          itemType: "BEER",
        });
        expect(ids(dto.defaults)).toEqual([tripel]);
        expect(toFinishReasonOf(dto, false)).toBeNull();
      });
    });

    it("a read that named no kind is looked up in every kind; one with no name stores no lookup", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const { word, rouge } = await seedCatalog(db);
        const anyKind = await activate(
          newOnboardingActor(randomUUID(), db, provider(readOf(word, null))),
        );
        const dto = await anyKind.start(userCtx(owner, "r"), {
          itemType: "BEER",
        });
        // No vintage read: the three beers (none either), never the NV wine.
        const found = onboardingCandidatesOf(dto.defaults);
        expect(found.map((c) => c.item.type)).toEqual(["BEER", "BEER", "BEER"]);
        // An NV read started as a beer still finds the NV wine, and only it.
        const nv = await activate(
          newOnboardingActor(
            randomUUID(),
            db,
            provider({
              ...readOf(word, null),
              defaults: { name: word, vintage: "NV" },
            }),
          ),
        );
        const nvDto = await nv.start(userCtx(owner, "r"), { itemType: "BEER" });
        expect(ids(nvDto.defaults)).toEqual([rouge]);

        const plain = await activate(
          newOnboardingActor(
            randomUUID(),
            db,
            provider({ ...readOf("", "BEER"), defaults: { style: "ALE" } }),
          ),
        );
        const none = await plain.start(userCtx(owner, "r"), {
          itemType: "BEER",
        });
        expect(JSON.parse(none.defaults ?? "{}")).not.toHaveProperty(
          CATALOG_CANDIDATES_KEY,
        );
      });
    });

    it("wines are offered only at the read's vintage: dated with dated, NV with NV, nothing without one", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const maker = await seedUser(db);
        const word = `Quillet${randomUUID().slice(0, 6)}`;
        const reserva19 = await seedItem(
          db,
          "WINE",
          `${word} Reserva`,
          maker,
          "2019-01-01",
        );
        const crianza19 = await seedItem(
          db,
          "WINE",
          `${word} Crianza`,
          maker,
          "2019-01-01",
        );
        const reserva18 = await seedItem(
          db,
          "WINE",
          `${word} Reserva`,
          maker,
          "2018-01-01",
        );
        const brut = await seedItem(db, "WINE", `${word} Brut`, maker, null);
        const startWith = async (vintage: string | undefined) => {
          const actor = await activate(
            newOnboardingActor(
              randomUUID(),
              db,
              provider({
                ...readOf(word, null),
                raw: JSON.stringify({ labelItemType: "WINE" }),
                detectedItemType: "WINE",
                defaults: {
                  name: word,
                  ...(vintage === undefined ? {} : { vintage }),
                },
              }),
            ),
          );
          return ids(
            (await actor.start(userCtx(owner, "r"), { itemType: "WINE" }))
              .defaults,
          );
        };
        expect(await startWith("2019")).toEqual([reserva19, crianza19].sort());
        expect(await startWith("2018-01-01")).toEqual([reserva18]);
        expect(await startWith("NV")).toEqual([brut]);
        expect(await startWith(undefined)).toEqual([]);
      });
    });

    it("VM-2: a count is no answer: the draft still asks, with its look-alikes", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const ctx = userCtx(owner, "r");
        const { word } = await seedCatalog(db);
        const actor = await activate(
          newOnboardingActor(randomUUID(), db, provider(readOf(word, "BEER"))),
        );
        await actor.start(ctx, { itemType: "BEER" });
        const before = await actor.get(ctx);
        expect(toFinishReasonOf(before, false)).toBe("WHICH_ONE");
        const saved = await actor.saveDraft(ctx, { quantity: 3 });
        expect(saved.quantity).toBe(3);
        expect(saved.status).toBe(before.status);
        expect(saved.defaults).toBe(before.defaults);
        expect(onboardingCandidatesOf(saved.defaults).length).toBe(3);
        expect(toFinishReasonOf(saved, false)).toBe("WHICH_ONE");
      });
    });

    it("LB18: 1.12.0's save of the fields answers None of these, and a re-read keeps that answer", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const { word } = await seedCatalog(db);
        const id = randomUUID();
        const actor = await activate(
          newOnboardingActor(id, db, provider(readOf(word, "BEER"))),
        );
        await actor.start(userCtx(owner, "r"), { itemType: "BEER" });

        // A stranger cannot answer it: absent, and nothing changes.
        const stranger = await seedUser(db);
        await expect(
          actor.saveDraft(userCtx(stranger, "w"), {
            fields: {},
            confirmedFields: [],
            vintageAnswer: "UNANSWERED",
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(
          onboardingCandidatesOf(
            (await actor.get(userCtx(owner, "r"))).defaults,
          ).length,
        ).toBe(3);

        const saved = await actor.saveDraft(userCtx(owner, "w"), {
          fields: { name: "My own beer" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        });
        expect(saved.status).toBe("NEEDS_DETAILS");
        expect(JSON.parse(saved.defaults ?? "{}")).toMatchObject({
          name: word,
          [CATALOG_CANDIDATES_KEY]: [],
        });
        // R-593: nobody was asked, so nothing was refused.
        expect(saved.defaults).not.toContain("refusedItemIds");
        expect(toFinishReasonOf(saved, false)).toBe("UNFINISHED");

        await actor.reprocess(systemCtx("job-turn"), {});
        const reread = await actor.get(userCtx(owner, "r"));
        expect(JSON.parse(reread.defaults ?? "{}")).toMatchObject({
          [CATALOG_CANDIDATES_KEY]: [],
        });
        expect(reread.status).toBe("NEEDS_DETAILS");
      });
    });

    describe("only the person answers a match (LB42, R-510)", () => {
      const said = { confirmedFields: ["name"], vintageAnswer: "VINTAGE" };
      /** A read the server is sure is one drink, left on To finish. */
      const surely = async (db: DbOrTx) => {
        const owner = await seedUser(db);
        const maker = await seedUser(db);
        const name = `Sure ${randomUUID().slice(0, 6)}`;
        const drink = await seedItem(db, "BEER", name, maker, "2020-01-01");
        const id = randomUUID();
        const match = {
          [CATALOG_CANDIDATES_KEY]: [
            { type: "BEER", id: drink, confidence: 0.97 },
          ],
          [DUPLICATE_CHECKED_KEY]: true,
        };
        await db.execute(sql`
          insert into public.item_onboardings
            (id, user_id, item_type, status, defaults, front_label_image_id)
          values (${id}::uuid, ${owner}::uuid, 'BEER', 'COMPLETED',
                  ${JSON.stringify({ name, ...match })}::jsonb, null)`);
        const actor = await activate(newOnboardingActor(id, db));
        return { owner, name, drink, id, match, actor };
      };
      const stored = (dto: { defaults: string | null }) =>
        onboardingCandidatesOf(dto.defaults).map(({ item }) => item.id);

      it("a page's save keeps it, and To finish asks", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, drink, actor } = await surely(db);
          const fields = { name, noneOfThese: false };
          for (const itemType of [undefined, "BEER"] as const) {
            const saved = await actor.saveDraft(userCtx(owner, "w"), {
              ...said,
              fields,
              ...(itemType === undefined ? {} : { itemType }),
            } as never);
            expect(stored(saved)).toEqual([drink]);
            expect(toFinishReasonOf(saved, false)).toBe("WHICH_ONE");
            expect(JSON.stringify(saved.draftFields)).not.toContain(
              "noneOfThese",
            );
          }
        });
      });

      it("several look-alikes are kept the same way", async () => {
        await withOnboardingDb(async (db) => {
          const owner = await seedUser(db);
          const { word } = await seedCatalog(db);
          const actor = await activate(
            newOnboardingActor(
              randomUUID(),
              db,
              provider(readOf(word, "BEER")),
            ),
          );
          await actor.start(userCtx(owner, "r"), { itemType: "BEER" });
          const saved = await actor.saveDraft(userCtx(owner, "w"), {
            ...said,
            fields: { name: word, noneOfThese: false },
          } as never);
          expect(stored(saved)).toHaveLength(3);
        });
      });

      it("it is there still after an add or a check-in is undone, and after what Undo saves", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, drink, actor } = await surely(db);
          const ctx = userCtx(owner, "w");
          await actor.saveDraft(ctx, {
            ...said,
            fields: { name, noneOfThese: false },
          } as never);
          await actor.closeAsMatched(ctx);
          const back = await actor.reopenDraft(ctx);
          expect(stored(back)).toEqual([drink]);
          const saved = await actor.saveDraft(ctx, {
            ...said,
            fields: { name, noneOfThese: false },
            quantity: 2,
          } as never);
          expect(stored(saved)).toEqual([drink]);
          expect(toFinishReasonOf(saved, false)).toBe("WHICH_ONE");
        });
      });

      it("a batch and a check-in leave it to be answered", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, drink, actor } = await surely(db);
          await actor.saveDraft(userCtx(owner, "w"), {
            ...said,
            fields: { name, noneOfThese: false },
            noCellar: true,
          } as never);
          const claimed = { batchId: randomUUID(), actorUserId: owner };
          const checkIn = {
            itemType: null,
            ...said,
            fields: { name, noneOfThese: false },
          };
          for (const input of [claimed, { ...claimed, checkIn }]) {
            expect(
              await actor.claimForBatch(systemCtx("outbox"), input as never),
            ).toMatchObject({ code: "NOT_READY" });
          }
          expect(stored(await actor.get(userCtx(owner, "r")))).toEqual([drink]);
        });
      });

      it("the drink the page named is what it asks about", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, drink, actor } = await surely(db);
          const ctx = userCtx(owner, "w");
          await actor.saveDraft(ctx, {
            ...said,
            fields: { name, noneOfThese: true },
          } as never);
          const named = await actor.saveDraft(ctx, {
            ...said,
            fields: {
              name,
              noneOfThese: false,
              match: { type: "BEER", id: drink },
            },
          } as never);
          expect(stored(named)).toEqual([drink]);
          expect(toFinishReasonOf(named, false)).toBe("WHICH_ONE");
          expect(JSON.stringify(named.draftFields)).not.toContain(drink);
          // One that names no drink changes nothing.
          const odd = await actor.saveDraft(ctx, {
            ...said,
            fields: { name, noneOfThese: false, match: { type: "BEER" } },
          } as never);
          expect(stored(odd)).toEqual([drink]);
        });
      });

      it("the drink turned down is remembered, until the page names it (R-566)", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, drink, actor } = await surely(db);
          const ctx = userCtx(owner, "w");
          const refused = (dto: { defaults: string | null }) =>
            JSON.parse(dto.defaults ?? "{}").refusedItemIds;
          expect(refused(await actor.get(ctx))).toBeUndefined();
          for (const noneOfThese of [true, false, true]) {
            const saved = await actor.saveDraft(ctx, {
              ...said,
              fields: { name, noneOfThese },
            } as never);
            expect(refused(saved)).toEqual([drink]);
          }
          // A save that says nothing of it leaves what was refused (R-593).
          const silent = await actor.saveDraft(ctx, {
            ...said,
            fields: { name },
          } as never);
          expect(refused(silent)).toEqual([drink]);
          const named = await actor.saveDraft(ctx, {
            ...said,
            fields: { name, match: { type: "BEER", id: drink } },
          } as never);
          expect(refused(named)).toEqual([]);
        });
      });

      it("Not this clears it (R-468)", async () => {
        await withOnboardingDb(async (db) => {
          const { owner, name, actor } = await surely(db);
          const saved = await actor.saveDraft(userCtx(owner, "w"), {
            ...said,
            fields: { name, noneOfThese: true },
          } as never);
          expect(JSON.parse(saved.defaults ?? "{}")).toMatchObject({
            [CATALOG_CANDIDATES_KEY]: [],
          });
          expect(toFinishReasonOf(saved, false)).not.toBe("WHICH_ONE");
        });
      });
    });

    it("an open session without a lookup gets one from a re-read", async () => {
      await withOnboardingDb(async (db) => {
        const owner = await seedUser(db);
        const { word } = await seedCatalog(db);
        const id = randomUUID();
        // Started before candidates existed: a read with no lookup stored.
        await db.execute(sql`
        insert into public.item_onboardings (id, user_id, item_type, status, defaults)
        values (${id}::uuid, ${owner}::uuid, 'BEER', 'COMPLETED',
                ${JSON.stringify({ name: "old" })}::jsonb)
      `);
        const actor = await activate(
          newOnboardingActor(id, db, provider(readOf(word, "BEER"))),
        );
        await actor.reprocess(systemCtx("job-turn"), {});
        const dto = await actor.get(userCtx(owner, "r"));
        expect(onboardingCandidatesOf(dto.defaults).length).toBe(3);
      });
    });
  },
);

describe("rerankCandidates (dupbe: the duplicate check's answer)", () => {
  const a = { item: { type: "BEER" as const, id: "a" }, confidence: 0.9 };
  const b = { item: { type: "BEER" as const, id: "b" }, confidence: 0.8 };
  const c = { item: { type: "BEER" as const, id: "c" }, confidence: 0.7 };
  const choice = (probabilities: Record<string, number>) => ({
    type: "choice" as const,
    value: "",
    probabilities,
    confidence: 0,
  });

  it("orders by probability and stores it as the confidence", () => {
    expect(
      rerankCandidates(
        [a, b, c],
        choice({ a: 0.1, b: 0.2, c: 0.6, NONE: 0.1 }),
      ),
    ).toEqual([
      { ...c, confidence: 0.6 },
      { ...b, confidence: 0.2 },
      { ...a, confidence: 0.1 },
    ]);
  });

  it("clears on NONE at 0.9, keeps them below it", () => {
    expect(rerankCandidates([a, b], choice({ [DUPLICATE_NONE]: 0.9 }))).toEqual(
      [],
    );
    expect(
      rerankCandidates([a, b], choice({ [DUPLICATE_NONE]: 0.89, a: 0.11 })),
    ).toHaveLength(2);
  });

  it("keeps one candidate alone at 0.9: the sure path", () => {
    expect(rerankCandidates([a, b], choice({ b: 0.95, a: 0.05 }))).toEqual([
      { ...b, confidence: 0.95 },
    ]);
  });

  it("leaves the candidates alone without a choice answer", () => {
    expect(rerankCandidates([a, b], undefined)).toEqual([a, b]);
  });
});

describe.skipIf(skip)("ItemOnboardingActor duplicate check (dupbe, P8)", () => {
  afterAll(closeTestDb);

  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const loader: ImageLoader = async (_ctx, ids) => ids.map(() => JPEG);

  type FakeDecider = MeteredDecider & { requests: DecisionRequest[] };
  const decider = (
    answer: (request: DecisionRequest) => Promise<DecisionResponse>,
  ): FakeDecider => {
    const requests: DecisionRequest[] = [];
    const metered: MeteredDecider = () => ({
      name: "gemini-decisions",
      decide: async (request) => {
        requests.push(request);
        return answer(request);
      },
    });
    return Object.assign(metered, { requests });
  };
  /** Answers `same` with these probabilities, keyed by item id or NONE. */
  const answering = (
    probabilities: (ids: string[]) => Record<string, number>,
  ) =>
    decider(async (request) => {
      const question = request.questions.same;
      if (question?.type !== "choice") throw new Error("no choice asked");
      const ids = Object.keys(question.options).filter(
        (id) => id !== DUPLICATE_NONE,
      );
      const p = probabilities(ids);
      const [value] = Object.entries(p).sort((x, y) => y[1] - x[1])[0] ?? [
        DUPLICATE_NONE,
      ];
      return {
        answers: {
          same: { type: "choice", value, probabilities: p, confidence: 0 },
        },
        inputTokens: 1,
        model: "fake-decision-1",
      };
    });

  const seedBeer = async (db: DbOrTx, name: string, maker: string) => {
    const onboardingId = randomUUID();
    await db.execute(sql`
        insert into public.item_onboardings (id, user_id, item_type, status)
        values (${onboardingId}::uuid, ${maker}::uuid, 'BEER', 'CONFIRMED')
      `);
    const id = randomUUID();
    await db.execute(sql`
        insert into public.beers (id, name, created_by_id, item_onboarding_id)
        values (${id}::uuid, ${name}, ${maker}::uuid, ${onboardingId}::uuid)
      `);
    return id;
  };

  /** Three beers sharing a made-up word; the read names the word alone. */
  const setUp = async (db: DbOrTx) => {
    const owner = await seedUser(db);
    const maker = await seedUser(db);
    const word = `Brakvol${randomUUID().slice(0, 6)}`;
    const tripel = await seedBeer(db, `${word} Tripel`, maker);
    const blond = await seedBeer(db, `${word} Blond`, maker);
    const dubbel = await seedBeer(db, `${word} Dubbel`, maker);
    const photo = await seedVerifiedFile(db, owner);
    const read: ItemDefaultsResult = {
      defaults: { name: word, fieldConfidence: { name: "sure" } },
      raw: JSON.stringify({ labelItemType: "BEER" }),
      model: "test-vision-1",
      confidence: 0.8,
      brandName: null,
      detectedItemType: "BEER",
    };
    return { owner, word, tripel, blond, dubbel, photo, read };
  };

  const actorWith = (
    db: DbOrTx,
    read: ItemDefaultsResult,
    duplicate: MeteredDecider,
  ) =>
    activate(
      new ItemOnboardingActor(
        daprClient(),
        new ActorId(randomUUID()),
        db,
        provider(read),
        async (_ctx, code) => ({ code }),
        async () => {
          throw new Error("no BrandRegistryActor in this test");
        },
        dbVerifyFile(db),
        undefined,
        undefined,
        () => duplicate,
        loader,
      ),
    );

  const startBeer = (
    actor: ItemOnboardingActor,
    owner: string,
    photo: string,
  ) =>
    actor.start(userCtx(owner, "r"), {
      itemType: "BEER",
      frontLabelImageId: photo,
    });

  it("reorders the candidates by the decider's probability, which becomes their confidence", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, tripel, blond, dubbel, photo, read } = await setUp(db);
      const fake = answering(() => ({
        [dubbel]: 0.6,
        [tripel]: 0.25,
        [blond]: 0.1,
        [DUPLICATE_NONE]: 0.05,
      }));
      const dto = await startBeer(
        await actorWith(db, read, fake),
        owner,
        photo,
      );
      expect(onboardingCandidatesOf(dto.defaults)).toEqual([
        { item: { type: "BEER", id: dubbel }, confidence: 0.6 },
        { item: { type: "BEER", id: tripel }, confidence: 0.25 },
        { item: { type: "BEER", id: blond }, confidence: 0.1 },
      ]);
      expect(toFinishReasonOf(dto, false)).toBe("WHICH_ONE");
      // FR-2: the confidences are the decider's, and the row says so.
      expect(duplicateCheckedOf(dto.defaults)).toBe(true);
      // One call: the photo at medium, the read as text, a choice over the
      // three ids and NONE.
      expect(fake.requests).toHaveLength(1);
      const [request] = fake.requests;
      expect(request?.input[0]).toMatchObject({
        kind: "image",
        resolution: "medium",
        mimeType: "image/jpeg",
      });
      expect(request?.input[1]).toMatchObject({ kind: "text" });
      const question = request?.questions.same;
      expect(question?.type).toBe("choice");
      if (question?.type === "choice") {
        expect(Object.keys(question.options).sort()).toEqual(
          [tripel, blond, dubbel, DUPLICATE_NONE].sort(),
        );
        expect(question.options[dubbel]).toContain("Dubbel");
      }
    });
  });

  it("clears the candidates when NONE is at 0.9 or more", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, photo, read } = await setUp(db);
      const fake = answering((ids) => ({
        ...Object.fromEntries(ids.map((id) => [id, 0.02])),
        [DUPLICATE_NONE]: 0.94,
      }));
      const dto = await startBeer(
        await actorWith(db, read, fake),
        owner,
        photo,
      );
      expect(JSON.parse(dto.defaults ?? "{}")).toMatchObject({
        [CATALOG_CANDIDATES_KEY]: [],
        [DUPLICATE_CHECKED_KEY]: true,
      });
      expect(toFinishReasonOf(dto, false)).toBeNull();
    });
  });

  it("keeps the one candidate at 0.9 alone: Is this it?, an offer and not a merge", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, blond, photo, read } = await setUp(db);
      const fake = answering((ids) => ({
        ...Object.fromEntries(ids.map((id) => [id, 0.03])),
        [blond]: 0.92,
        [DUPLICATE_NONE]: 0.02,
      }));
      const dto = await startBeer(
        await actorWith(db, read, fake),
        owner,
        photo,
      );
      expect(onboardingCandidatesOf(dto.defaults)).toEqual([
        { item: { type: "BEER", id: blond }, confidence: 0.92 },
      ]);
      // Still an open read: nothing was filed, nothing matched.
      expect(dto.status).toBe("COMPLETED");
      expect(duplicateCheckedOf(dto.defaults)).toBe(true);
      expect(isSureMatch(dto.defaults)).toBe(true);
      // FR-3 (F-1): "Is this it?" lists in To finish, so leaving the camera
      // does not lose the bottle.
      expect(toFinishReasonOf(dto, false)).toBe("WHICH_ONE");
    });
  });

  it("keeps name-closeness when the decider is unconfigured", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, tripel, blond, dubbel, photo, read } = await setUp(db);
      const unconfigured = decider(async () => {
        throw new ConflictError("no decider", "AI_UNCONFIGURED");
      });
      const dto = await startBeer(
        await actorWith(db, read, unconfigured),
        owner,
        photo,
      );
      expect(unconfigured.requests).toHaveLength(1);
      const found = onboardingCandidatesOf(dto.defaults);
      expect(found.map((c) => c.item.id).sort()).toEqual(
        [tripel, blond, dubbel].sort(),
      );
      // Name closeness: the scores pickCandidates gave, not a probability.
      for (const candidate of found) {
        expect(candidate.confidence).toBeGreaterThan(0);
      }
      expect(dto.status).toBe("COMPLETED");
      // FR-2: and the row says the check did not run on this read.
      expect(duplicateCheckedOf(dto.defaults)).toBe(false);
    });
  });

  it("a failing decider still lands the read, with name-closeness candidates and an error log", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, tripel, blond, dubbel, photo, read } = await setUp(db);
      const failing = decider(async () => {
        throw new Error("gemini 503");
      });
      const logged: unknown[][] = [];
      const original = console.error;
      console.error = (...args: unknown[]) => {
        logged.push(args);
      };
      let dto: Awaited<ReturnType<ItemOnboardingActor["start"]>>;
      try {
        dto = await startBeer(await actorWith(db, read, failing), owner, photo);
      } finally {
        console.error = original;
      }
      expect(dto.status).toBe("COMPLETED");
      expect(
        onboardingCandidatesOf(dto.defaults)
          .map((c) => c.item.id)
          .sort(),
      ).toEqual([tripel, blond, dubbel].sort());
      expect(logged).toHaveLength(1);
      expect(String(logged[0]?.[0])).toContain("duplicate_decision failed");
      expect(duplicateCheckedOf(dto.defaults)).toBe(false);
    });
  });

  it("F-65: a decider that outlasts start's remaining budget is abandoned, and the read still lands", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, tripel, blond, dubbel, photo, read } = await setUp(db);
      // Retries past the budget: never answers within the test.
      const slow = decider(() => new Promise<never>(() => undefined));
      const actor = await activate(
        new ItemOnboardingActor(
          daprClient(),
          new ActorId(randomUUID()),
          db,
          provider(read),
          async (_ctx, code) => ({ code }),
          async () => {
            throw new Error("no BrandRegistryActor in this test");
          },
          dbVerifyFile(db),
          undefined,
          undefined,
          () => slow,
          loader,
          () => 200,
          () => 100,
        ),
      );
      const original = console.error;
      const logged: unknown[][] = [];
      console.error = (...args: unknown[]) => {
        logged.push(args);
      };
      const began = Date.now();
      let dto: Awaited<ReturnType<ItemOnboardingActor["start"]>>;
      try {
        dto = await startBeer(actor, owner, photo);
      } finally {
        console.error = original;
      }
      // 200 ms for the read plus 100 held back: well short of a retry chain.
      expect(Date.now() - began).toBeLessThan(2_000);
      expect(slow.requests).toHaveLength(1);
      expect(dto.status).toBe("COMPLETED");
      expect(
        onboardingCandidatesOf(dto.defaults)
          .map((c) => c.item.id)
          .sort(),
      ).toEqual([tripel, blond, dubbel].sort());
      expect(duplicateCheckedOf(dto.defaults)).toBe(false);
      expect(String(logged[0]?.[0])).toContain("duplicate_decision failed");
    });
  });

  it("asks nothing without a front-label photo", async () => {
    await withOnboardingDb(async (db) => {
      const { owner, read } = await setUp(db);
      const fake = answering(() => ({ [DUPLICATE_NONE]: 1 }));
      const actor = await actorWith(db, read, fake);
      const dto = await actor.start(userCtx(owner, "r"), { itemType: "BEER" });
      expect(fake.requests).toHaveLength(0);
      expect(onboardingCandidatesOf(dto.defaults)).toHaveLength(3);
      expect(duplicateCheckedOf(dto.defaults)).toBe(false);
    });
  });
});
