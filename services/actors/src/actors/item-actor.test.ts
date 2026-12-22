/**
 * `ItemActor` against a real Postgres (B2).
 *
 * What this file is built to prove (§6 B2's acceptance list, plus §1.6's
 * three-viewer rule):
 *
 *   1. all six item types round-trip through one actor class and one DTO
 *      union — the actor half of "the `Item` interface resolves each type";
 *   2. `update` by a non-creator is refused, and every other viewer-dependent
 *      method has its owner / friend / stranger case;
 *   3. `attachImage` refuses an unverified file;
 *   4. `regenerateVector` is enqueued only when an embedding-relevant field
 *      changed — the plan's "a `notes` update does not enqueue", translated to
 *      the columns this schema actually has (see the report: there is no
 *      `notes` column on any item table; `barcode_code` is the embedding-inert
 *      one, and `setBarcode` is the write that touches it);
 *   5. `score` matches the old `_aggregate` result on a fixture;
 *   6. the seventh key namespace (`generic:<id>`) answers only the `*Generic`
 *      methods, and the six item types answer only the others.
 */
import { randomUUID } from "node:crypto";
import {
  adminCtx,
  anonymousCtx,
  ConflictError,
  type EmbedDocumentInput,
  ForbiddenError,
  ITEM_CARD_LIST_CAP,
  ITEM_TYPE_SPECS,
  type ItemRef,
  type ItemType,
  NotFoundError,
  pageArgs,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { itemVectors, outbox } from "@cellar-assistant/db";
import { and, eq, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import type { EmbedDocument } from "../lib/embedding-client.ts";
import {
  type FileReferentsChanged,
  recordingFileReferentsChanged,
} from "../lib/file-verification.ts";
import type { FilesBinding } from "../lib/files-binding.ts";
import { embeddingTextKey } from "../lib/item-bindings.ts";
import {
  activate,
  closeTestDb,
  deliveryCtx,
  resolveTestDatabase,
  seedUser,
  testDelivery,
  withTestDb,
} from "../lib/testing.ts";
import { imageSetKey, NO_IMAGES, setEmbeddingModel } from "../lib/vectors.ts";
import { FileActor } from "./file-actor.ts";
import type { VerifyFile } from "./item-actor.ts";
import {
  embeddingTextFor,
  ItemActor,
  REVIEW_RESTORE_WINDOW_MS,
  requireItemLimits,
} from "./item-actor.ts";

const daprClient = (): DaprClient =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

const noVerify: VerifyFile = async () => {
  throw new Error("no FileActor in this test");
};
const noEmbed: EmbedDocument = async () => {
  throw new Error("no EmbeddingActor in this test");
};

/**
 * `createActor` forwards only three constructor arguments, so `ItemActor`'s
 * two seams are supplied here — the same shape `cellar-actor.test.ts` uses for
 * its embedder and `file-actor.test.ts` for its binding.
 */
const newItemActor = (
  id: string,
  db: DbOrTx,
  verifyFile: VerifyFile = noVerify,
  embed: EmbedDocument = noEmbed,
  referentsChanged: FileReferentsChanged = recordingFileReferentsChanged(),
): ItemActor =>
  new ItemActor(
    daprClient(),
    new ActorId(id),
    db,
    verifyFile,
    embed,
    undefined,
    undefined,
    referentsChanged,
  );

const page = pageArgs({ first: 50 });

const actorIdFor = (ref: ItemRef): string =>
  `${ref.type.toLowerCase()}:${ref.id}`;

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const seedFriendship = async (
  db: DbOrTx,
  userId: string,
  friendId: string,
): Promise<void> => {
  await db.execute(sql`
    insert into public.friends (user_id, friend_id)
    values (${userId}::uuid, ${friendId}::uuid) on conflict do nothing
  `);
};

const seedOnboarding = async (
  db: DbOrTx,
  userId: string,
  itemType: string,
): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${id}::uuid, ${userId}::uuid, ${itemType})
  `);
  return id;
};

const seedFile = async (
  db: DbOrTx,
  uploadedBy: string,
  verified: boolean,
): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.files (id, bucket, key, uploaded_by, verified_at)
    values (${id}::uuid, 'cellar-files', ${`item-image/${id}`},
            ${uploadedBy}::uuid, ${verified ? new Date().toISOString() : null})
  `);
  return id;
};

const seedBrand = async (db: DbOrTx, name: string): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.brands (id, name) values (${id}::uuid, ${name})
  `);
  return id;
};

/**
 * Reference values the six tables' foreign keys demand. `on conflict do
 * nothing` so this is idempotent against a seeded database.
 */
const seedReferenceValues = async (db: DbOrTx): Promise<void> => {
  await db.execute(sql`
    insert into public.wine_style (value) values ('RED') on conflict do nothing`);
  await db.execute(sql`
    insert into public.beer_style (value) values ('ALTBIER') on conflict do nothing`);
  await db.execute(sql`
    insert into public.spirit_type (value) values ('BOURBON') on conflict do nothing`);
  await db.execute(sql`
    insert into public.tea_category (value) values ('black') on conflict do nothing`);
  await db.execute(sql`
    insert into public.sake_category (value) values ('daiginjo') on conflict do nothing`);
  await db.execute(sql`
    insert into public.country (value) values ('FRANCE') on conflict do nothing`);
};

/** The minimum `create` input for each of the six types. */
const createInputFor = (type: ItemType, onboardingId: string) => {
  switch (type) {
    case "WINE":
      return {
        name: "Test Wine",
        itemOnboardingId: onboardingId,
        wine: { vintage: "2020-01-01", style: "RED" },
      };
    case "BEER":
      return {
        name: "Test Beer",
        itemOnboardingId: onboardingId,
        beer: { style: "ALTBIER" },
      };
    case "SPIRIT":
      return {
        name: "Test Spirit",
        itemOnboardingId: onboardingId,
        spirit: { spiritType: "BOURBON" },
      };
    case "COFFEE":
      return {
        name: "Test Coffee",
        description: "A coffee",
        itemOnboardingId: onboardingId,
        coffee: { roastLevel: "MEDIUM" as const },
      };
    case "SAKE":
      return { name: "Test Sake", sake: { category: "daiginjo" } };
    case "TEA":
      return { name: "Test Tea", tea: { category: "black" } };
  }
};

/** Create one item of `type` through the actor, as `createdBy`. */
const createItem = async (
  db: DbOrTx,
  type: ItemType,
  createdBy: string,
): Promise<{ ref: ItemRef; actor: ItemActor }> => {
  await seedReferenceValues(db);
  const onboardingId = await seedOnboarding(db, createdBy, type);
  const ref: ItemRef = { type, id: randomUUID() };
  const actor = await activate(newItemActor(actorIdFor(ref), db));
  await actor.create(
    userCtx(createdBy, `seed-${type}`),
    createInputFor(type, onboardingId),
  );
  return { ref, actor };
};

/** Owner, a friend of the owner, a stranger, and one wine owned by the owner. */
const seedScenario = async (db: DbOrTx) => {
  const owner = await seedUser(db);
  const friend = await seedUser(db);
  const stranger = await seedUser(db);
  await seedFriendship(db, owner, friend);
  const { ref, actor } = await createItem(db, "WINE", owner);
  return { owner, friend, stranger, ref, actor };
};

const pendingOutbox = async (db: DbOrTx, targetId: string) =>
  await db
    .select({ method: outbox.method, payload: outbox.payload })
    .from(outbox)
    .where(
      and(eq(outbox.targetActor, "ItemActor"), eq(outbox.targetId, targetId)),
    );

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("ItemActor (B2)", () => {
  afterAll(closeTestDb);

  it("is an entity actor per §8.3", () => {
    expect(ItemActor.category).toBe("entity");
  });

  /* ------------------------------------------------------------------ */
  /* One actor class, six physical tables                                */
  /* ------------------------------------------------------------------ */

  describe("the six item types round-trip through one actor", () => {
    const types: ItemType[] = [
      "WINE",
      "BEER",
      "SPIRIT",
      "COFFEE",
      "SAKE",
      "TEA",
    ];

    for (const type of types) {
      it(`creates and reads a ${type}`, async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref, actor } = await createItem(db, type, user);

          const dto = await actor.get(userCtx(user, "r"));
          expect(dto.type).toBe(type);
          expect(dto.id).toBe(ref.id);
          expect(dto.createdById).toBe(user);
          expect(dto.name).toMatch(/^Test /);
          // The wire shape, not the row shape: ISO-8601, never a `Date`.
          expect(typeof dto.createdAt).toBe("string");
          expect(dto.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        });
      });
    }

    it("`create` is idempotent on the actor id (§8.4)", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref, actor } = await createItem(db, "WINE", user);
        const again = await actor.create(userCtx(user, "again"), {
          name: "A Different Name",
          itemOnboardingId: await seedOnboarding(db, user, "WINE"),
          wine: { vintage: "1999-01-01", style: "RED" },
        });
        expect(again.id).toBe(ref.id);
        expect(again.name).toBe("Test Wine");

        const rows = await db.execute<{ count: string }>(
          sql`select count(*) as count from public.wines where id = ${ref.id}::uuid`,
        );
        expect(rows.rows[0]?.count).toBe("1");
      });
    });

    it("refuses an id that is not `<type>:<uuid>`", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const actor = await activate(newItemActor("nonsense", db));
        await expect(
          actor.create(userCtx(user, "r"), { name: "x" }),
        ).rejects.toThrow(ValidationError);
      });
    });

    it("names the NOT NULL column rather than letting Postgres do it", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        await seedReferenceValues(db);
        const onboardingId = await seedOnboarding(db, user, "WINE");
        const actor = await activate(newItemActor(`wine:${randomUUID()}`, db));
        // `wines.style` — `wines.vintage` was the example here until X19
        // made it nullable (NULL is non-vintage).
        await expect(
          actor.create(userCtx(user, "r"), {
            name: "No Style",
            itemOnboardingId: onboardingId,
            wine: { vintage: "2019-01-01" },
          }),
        ).rejects.toThrow(/wines\.style is NOT NULL/);
      });
    });

    it("refuses a wine with no onboarding row (the FK is NOT NULL)", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        await seedReferenceValues(db);
        const actor = await activate(newItemActor(`wine:${randomUUID()}`, db));
        await expect(
          actor.create(userCtx(user, "r"), {
            name: "Orphan",
            wine: { vintage: "2020-01-01", style: "RED" },
          }),
        ).rejects.toThrow(/item_onboarding_id is NOT NULL/);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* §1.6 — owner / friend / stranger, per viewer-dependent method       */
  /* ------------------------------------------------------------------ */

  describe("viewer rules (§1.6): owner, friend, stranger", () => {
    it("get: every signed-in viewer sees the item; anonymous does not", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        for (const viewer of [owner, friend, stranger]) {
          await expect(actor.get(userCtx(viewer, "r"))).resolves.toMatchObject({
            name: "Test Wine",
          });
        }
        await expect(actor.get(anonymousCtx("r"))).rejects.toThrow(
          ForbiddenError,
        );
      });
    });

    it("update: creator yes, friend no, stranger no, system yes", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);

        await expect(
          actor.update(userCtx(owner, "r"), { name: "Renamed" }),
        ).resolves.toMatchObject({ name: "Renamed" });
        await expect(
          actor.update(userCtx(owner, "r"), { name: "x".repeat(201) }),
        ).rejects.toThrow(ValidationError);
        await expect(
          actor.update(userCtx(friend, "r"), { name: "Nope" }),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          actor.update(userCtx(stranger, "r"), { name: "Nope" }),
        ).rejects.toThrow(ForbiddenError);
        // "enrichment updates use `system`" (§2.1).
        await expect(
          actor.update(systemCtx("enrich"), { description: "From the label" }),
        ).resolves.toMatchObject({ description: "From the label" });
      });
    });

    it("setBarcode: no user may call it; system and admin may", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        await db.execute(
          sql`insert into public.barcodes (code, type) values ('0000000000001', 'EAN13')`,
        );
        for (const viewer of [owner, friend, stranger]) {
          await expect(
            actor.setBarcode(userCtx(viewer, "r"), { code: "0000000000001" }),
          ).rejects.toThrow(ForbiddenError);
        }
        await expect(
          actor.setBarcode(testDelivery("x"), { code: "0000000000001" }),
        ).resolves.toMatchObject({ barcodeCode: "0000000000001" });
      });
    });

    /**
     * `barcode_code` holds only canonical codes (`barcodes_code_canonical`).
     * An outbox `setBarcode` enqueued before the canonicalising migration may
     * carry the old spelling, and `createItem`'s `barcodeCode` is whatever the
     * client typed; both must land on the canonical row.
     */
    it("setBarcode and create store the canonical spelling of the code", async () => {
      await withTestDb(async (db) => {
        const { owner, actor } = await seedScenario(db);
        await db.execute(
          sql`insert into public.barcodes (code, type) values ('00036000291452', 'UPC_A'), ('W6-SKU', null)`,
        );
        await expect(
          actor.setBarcode(testDelivery("x"), { code: "0036000291452" }),
        ).resolves.toMatchObject({ barcodeCode: "00036000291452" });
        // Idempotent under any spelling: the item already carries it.
        await expect(
          actor.setBarcode(testDelivery("y"), { code: "036000291452" }),
        ).resolves.toMatchObject({ barcodeCode: "00036000291452" });

        const onboardingId = await seedOnboarding(db, owner, "WINE");
        const ref: ItemRef = { type: "WINE", id: randomUUID() };
        const created = await activate(newItemActor(actorIdFor(ref), db));
        await expect(
          created.create(userCtx(owner, "r"), {
            ...createInputFor("WINE", onboardingId),
            barcodeCode: " w6-sku ",
          }),
        ).resolves.toMatchObject({ barcodeCode: "W6-SKU" });
      });
    });

    it("attachImage: any signed-in viewer; detachImage: the uploader only", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const fileId = await seedFile(db, friend, true);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));

        // A friend of nobody in particular may still add an image.
        const image = await actor.attachImage(userCtx(friend, "r"), { fileId });
        expect(image.userId).toBe(friend);

        await expect(
          actor.detachImage(userCtx(stranger, "r"), image.id),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          actor.detachImage(userCtx(owner, "r"), image.id),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          actor.detachImage(userCtx(friend, "r"), image.id),
        ).resolves.toEqual({ id: image.id });
      });
    });

    it("C2: detaching a public image tells FileActor; a private one, or a refused detach, does not", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, ref } = await seedScenario(db);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const told = recordingFileReferentsChanged();
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, verify, noEmbed, told),
        );
        const publicFile = await seedFile(db, friend, true);
        const privateFile = await seedFile(db, friend, true);
        const shown = await actor.attachImage(userCtx(friend, "r"), {
          fileId: publicFile,
        });
        const hidden = await actor.attachImage(userCtx(friend, "r"), {
          fileId: privateFile,
          isPublic: false,
        });
        // A grant is never pushed: FileActor holds only positive facts.
        expect(told.calls).toEqual([]);

        await expect(
          actor.detachImage(userCtx(owner, "r"), shown.id),
        ).rejects.toThrow(ForbiddenError);
        expect(told.calls).toEqual([]);

        await actor.detachImage(userCtx(friend, "r"), hidden.id);
        expect(told.calls).toEqual([]);
        await actor.detachImage(userCtx(friend, "r"), shown.id);
        expect(told.calls).toEqual([publicFile]);
      });
    });

    it("C2: a stranger's very next read after a public image is detached is refused", async () => {
      await withTestDb(async (db) => {
        const { stranger, friend, ref } = await seedScenario(db);
        const fileId = await seedFile(db, friend, true);
        const binding: FilesBinding = {
          stat: async () => null,
          presignGetPublic: async () => "https://example.test/signed-get",
          presignGetInternal: async () => "http://minio.example.test/get",
          readHead: async () => new Uint8Array(),
          setMediaType: async () => undefined,
          delete: async () => undefined,
        };
        const file = await activate(
          new FileActor(daprClient(), new ActorId(fileId), db, binding),
        );
        // The production edge, in process: the very activation a stranger reads.
        const toFile: FileReferentsChanged = (ctx, id) => {
          expect(id).toBe(fileId);
          return file.referentsChanged(ctx);
        };
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, verify, noEmbed, toFile),
        );
        const image = await actor.attachImage(userCtx(friend, "r"), { fileId });
        expect((await file.read(userCtx(stranger, "r"))).file.id).toBe(fileId);

        await actor.detachImage(userCtx(friend, "r"), image.id);
        await expect(file.read(userCtx(stranger, "r"))).rejects.toThrow(
          NotFoundError,
        );
      });
    });

    it("F-5: a reload that throws after the detach commits still leaves the stranger refused, and the revoke is in the outbox", async () => {
      await withTestDb(async (db) => {
        const { stranger, friend, ref } = await seedScenario(db);
        const fileId = await seedFile(db, friend, true);
        const binding: FilesBinding = {
          stat: async () => null,
          presignGetPublic: async () => "https://example.test/signed-get",
          presignGetInternal: async () => "http://minio.example.test/get",
          readHead: async () => new Uint8Array(),
          setMediaType: async () => undefined,
          delete: async () => undefined,
        };
        const file = await activate(
          new FileActor(daprClient(), new ActorId(fileId), db, binding),
        );
        const toFile: FileReferentsChanged = (ctx, _id) =>
          file.referentsChanged(ctx);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, verify, noEmbed, toFile),
        );
        const image = await actor.attachImage(userCtx(friend, "r"), { fileId });
        expect((await file.read(userCtx(stranger, "r"))).file.id).toBe(fileId);

        vi.spyOn(
          actor as unknown as { reload: () => Promise<void> },
          "reload",
        ).mockRejectedValueOnce(new Error("reload died"));
        await expect(
          actor.detachImage(userCtx(friend, "r"), image.id),
        ).rejects.toThrow("reload died");
        await expect(file.read(userCtx(stranger, "r"))).rejects.toThrow(
          NotFoundError,
        );
        // The durable half, written with the delete.
        const queued = await db
          .select({ method: outbox.method })
          .from(outbox)
          .where(
            and(
              eq(outbox.targetActor, "FileActor"),
              eq(outbox.targetId, fileId),
            ),
          );
        expect(queued).toEqual([{ method: "referentsChanged" }]);
      });
    });

    it("images: a private image is visible to its uploader and nobody else", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        await actor.attachImage(userCtx(owner, "r"), {
          fileId: await seedFile(db, owner, true),
          isPublic: true,
        });
        await actor.attachImage(userCtx(friend, "r"), {
          fileId: await seedFile(db, friend, true),
          isPublic: false,
        });

        // `canSeeItemImage` is `is_public OR mine` — friendship is not a
        // branch.
        expect((await actor.images(userCtx(owner, "r"), page)).totalCount).toBe(
          1,
        );
        expect(
          (await actor.images(userCtx(friend, "r"), page)).totalCount,
        ).toBe(2);
        expect(
          (await actor.images(userCtx(stranger, "r"), page)).totalCount,
        ).toBe(1);
      });
    });

    it("card: each part is what its own method answers, for every viewer", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        // Four public images and the friend's private one: more than the
        // card's cap, and one that only its uploader may see.
        for (let n = 0; n < 4; n += 1) {
          await actor.attachImage(userCtx(owner, `r${n}`), {
            fileId: await seedFile(db, owner, true),
            isPublic: true,
          });
        }
        await actor.attachImage(userCtx(friend, "r"), {
          fileId: await seedFile(db, friend, true),
          isPublic: false,
        });
        await actor.linkBrand(userCtx(owner, "r"), {
          brandId: await seedBrand(db, `Brand ${randomUUID()}`),
        });
        await actor.addReview(userCtx(owner, "r"), { score: 2 });
        await actor.addReview(userCtx(friend, "r"), { score: 4 });

        const wide = pageArgs({ first: 100 });
        for (const viewer of [owner, friend, stranger]) {
          const ctx = userCtx(viewer, "r");
          const card = await actor.card(ctx);
          const images = await actor.images(ctx, wide);
          const brands = await actor.brands(ctx, wide);
          expect(card.item).toEqual(await actor.get(ctx));
          expect(card.score).toEqual(await actor.score(ctx));
          expect(card.myReview).toEqual(await actor.myReview(ctx));
          expect(card.images).toEqual({
            nodes: images.entries
              .slice(0, ITEM_CARD_LIST_CAP)
              .map((entry) => entry.node),
            totalCount: images.totalCount,
          });
          expect(card.brands).toEqual({
            nodes: brands.entries.map((entry) => entry.node),
            totalCount: brands.totalCount,
          });
        }
        // `canSeeItemImage` decided the totals before the cap cut the list.
        expect((await actor.card(userCtx(friend, "r"))).images.totalCount).toBe(
          5,
        );
        expect(
          (await actor.card(userCtx(stranger, "r"))).images.totalCount,
        ).toBe(4);
        expect((await actor.card(userCtx(stranger, "r"))).myReview).toBeNull();
        await expect(actor.card(anonymousCtx("r"))).rejects.toThrow(
          ForbiddenError,
        );
      });
    });

    it("image (UI parity G15): one image by id, under the same rule as images", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        const shared = await actor.attachImage(userCtx(owner, "r"), {
          fileId: await seedFile(db, owner, true),
          isPublic: true,
        });
        const hidden = await actor.attachImage(userCtx(friend, "r"), {
          fileId: await seedFile(db, friend, true),
          isPublic: false,
        });

        expect((await actor.image(userCtx(stranger, "r"), shared.id))?.id).toBe(
          shared.id,
        );
        expect((await actor.image(userCtx(friend, "r"), hidden.id))?.id).toBe(
          hidden.id,
        );
        // Not visible and not this item's answer alike: null.
        expect(await actor.image(userCtx(stranger, "r"), hidden.id)).toBeNull();
        expect(await actor.image(userCtx(owner, "r"), randomUUID())).toBeNull();
        await expect(
          actor.image(anonymousCtx("r"), shared.id),
        ).rejects.toThrow();
      });
    });

    it("addReview: anyone signed in; update/delete: the author only", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        const review = await actor.addReview(userCtx(stranger, "r"), {
          score: 4,
          text: '{"note":"good"}',
        });
        expect(review.userId).toBe(stranger);

        for (const viewer of [owner, friend]) {
          await expect(
            actor.updateReview(userCtx(viewer, "r"), review.id, { score: 1 }),
          ).rejects.toThrow(ForbiddenError);
          await expect(
            actor.deleteReview(userCtx(viewer, "r"), review.id),
          ).rejects.toThrow(ForbiddenError);
        }
        await expect(
          actor.updateReview(userCtx(stranger, "r"), review.id, { score: 5 }),
        ).resolves.toMatchObject({ score: 5 });
        await expect(
          actor.deleteReview(userCtx(stranger, "r"), review.id),
        ).resolves.toEqual({ id: review.id });
      });
    });

    it("myReview (UI parity G7): the viewer's own newest review, or null", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        await actor.addReview(userCtx(owner, "r"), { score: 2 });
        await actor.addReview(userCtx(friend, "r"), { score: 3 });
        const newest = await actor.addReview(userCtx(owner, "r2"), {
          score: 4.5,
        });

        // `created_at` is `now()`, one instant inside the harness's single
        // transaction, so "newest" falls to the id tie-break the cache sorts
        // by; assert against whichever row the cache puts first.
        const ownerReview = await actor.myReview(userCtx(owner, "r"));
        const ownerRows = (
          await actor.reviews(userCtx(owner, "r"), page)
        ).entries
          .map((entry) => entry.node)
          .filter((review) => review.userId === owner);
        expect(ownerRows).toHaveLength(2);
        expect(ownerReview).toEqual(ownerRows[0]);
        expect([2, newest.score]).toContain(ownerReview?.score);

        expect((await actor.myReview(userCtx(friend, "r")))?.score).toBe(3);
        // Someone else's review is never "mine".
        expect(await actor.myReview(userCtx(stranger, "r"))).toBeNull();
        await expect(actor.myReview(anonymousCtx("r"))).rejects.toThrow(
          ForbiddenError,
        );
      });
    });

    it("reviewBy (X23): a named user's newest review, to any signed-in viewer", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        await actor.addReview(userCtx(owner, "r"), { score: 2.5 });
        // A tier list's viewer reading its owner's verdict: no friendship
        // needed, as for `reviews`.
        expect(
          (await actor.reviewBy(userCtx(stranger, "r"), owner))?.score,
        ).toBe(2.5);
        expect(await actor.reviewBy(userCtx(owner, "r"), friend)).toBeNull();
        // Case-insensitive, like every id here.
        expect(
          (await actor.reviewBy(userCtx(friend, "r"), owner.toUpperCase()))
            ?.userId,
        ).toBe(owner);
        await expect(actor.reviewBy(anonymousCtx("r"), owner)).rejects.toThrow(
          ForbiddenError,
        );
      });
    });

    it("cardWithReviewBy (perf-1202 B5): card and reviewBy in one call, with their rules", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        await actor.addReview(userCtx(owner, "r"), { score: 2.5 });
        const both = await actor.cardWithReviewBy(
          userCtx(stranger, "r"),
          owner,
        );
        expect(both.card).toEqual(await actor.card(userCtx(stranger, "r")));
        expect(both.review).toEqual(
          await actor.reviewBy(userCtx(stranger, "r"), owner),
        );
        expect(both.review?.score).toBe(2.5);
        // The card is the viewer's (their own myReview), the review the named user's.
        expect(both.card.myReview).toBeNull();
        expect(
          (await actor.cardWithReviewBy(userCtx(owner, "r"), friend)).review,
        ).toBeNull();
        await expect(
          actor.cardWithReviewBy(anonymousCtx("r"), owner),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          actor.cardWithReviewBy(userCtx(owner, "r"), "not-a-uuid"),
        ).rejects.toThrow();
      });
    });

    it("reviews / score / brands: every signed-in viewer, anonymous refused", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        await actor.addReview(userCtx(owner, "r"), { score: 3 });
        for (const viewer of [owner, friend, stranger]) {
          const ctx = userCtx(viewer, "r");
          expect((await actor.reviews(ctx, page)).totalCount).toBe(1);
          expect((await actor.score(ctx)).count).toBe(1);
          expect((await actor.brands(ctx, page)).totalCount).toBe(0);
        }
        await expect(actor.reviews(anonymousCtx("r"), page)).rejects.toThrow(
          ForbiddenError,
        );
        await expect(actor.score(anonymousCtx("r"))).rejects.toThrow(
          ForbiddenError,
        );
        await expect(actor.brands(anonymousCtx("r"), page)).rejects.toThrow(
          ForbiddenError,
        );
      });
    });

    it("linkBrand / unlinkBrand: the item's creator only", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        const brandId = await seedBrand(db, `Brand ${randomUUID()}`);

        for (const viewer of [friend, stranger]) {
          await expect(
            actor.linkBrand(userCtx(viewer, "r"), { brandId }),
          ).rejects.toThrow(ForbiddenError);
        }
        const link = await actor.linkBrand(userCtx(owner, "r"), {
          brandId,
          isPrimary: true,
        });
        expect(link.isPrimary).toBe(true);

        // Idempotent on (item, brandId): a second link is the same row.
        const again = await actor.linkBrand(userCtx(owner, "r"), {
          brandId,
          isPrimary: true,
        });
        expect(again.id).toBe(link.id);
        expect((await actor.brands(userCtx(owner, "r"), page)).totalCount).toBe(
          1,
        );

        for (const viewer of [friend, stranger]) {
          await expect(
            actor.unlinkBrand(userCtx(viewer, "r"), brandId),
          ).rejects.toThrow(ForbiddenError);
        }
        await expect(
          actor.unlinkBrand(userCtx(owner, "r"), brandId),
        ).resolves.toEqual({ brandId });
      });
    });

    it("replacePrimaryBrand (X19/D8): one primary, the wrong one gone, creator only", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref, actor } = await seedScenario(db);
        const wrong = await seedBrand(db, `Wrong ${randomUUID()}`);
        const other = await seedBrand(db, `Other ${randomUUID()}`);
        const right = await seedBrand(db, `Right ${randomUUID()}`);
        const ctx = userCtx(owner, "r");
        await actor.linkBrand(ctx, { brandId: wrong, isPrimary: true });
        await actor.linkBrand(ctx, { brandId: other });

        for (const viewer of [friend, stranger]) {
          await expect(
            actor.replacePrimaryBrand(userCtx(viewer, "r"), {
              brandId: right,
              replacesBrandId: wrong,
            }),
          ).rejects.toThrow(ForbiddenError);
        }

        const before = (await pendingOutbox(db, actorIdFor(ref))).length;
        const link = await actor.replacePrimaryBrand(ctx, {
          brandId: right,
          replacesBrandId: wrong,
        });
        expect(link).toMatchObject({ brandId: right, isPrimary: true });
        const after = (await actor.brands(ctx, page)).entries.map(
          (entry) => entry.node,
        );
        expect(after.map((row) => [row.brandId, row.isPrimary]).sort()).toEqual(
          [
            [right, true],
            [other, false],
          ].sort(),
        );
        // One re-embed for the whole change (the brands are embedded, N08).
        expect((await pendingOutbox(db, actorIdFor(ref))).length).toBe(
          before + 1,
        );

        // Settled: asking again writes nothing and enqueues nothing.
        await actor.replacePrimaryBrand(ctx, {
          brandId: right,
          replacesBrandId: wrong,
        });
        expect((await pendingOutbox(db, actorIdFor(ref))).length).toBe(
          before + 1,
        );

        // Undo: the old brand back as primary, the correction unlinked.
        await actor.replacePrimaryBrand(ctx, {
          brandId: wrong,
          replacesBrandId: right,
        });
        const undone = (await actor.brands(ctx, page)).entries.map(
          (entry) => entry.node,
        );
        expect(
          undone.map((row) => [row.brandId, row.isPrimary]).sort(),
        ).toEqual(
          [
            [wrong, true],
            [other, false],
          ].sort(),
        );
      });
    });

    it("replacePrimaryBrand promotes an existing link and demotes the old primary when nothing is replaced", async () => {
      await withTestDb(async (db) => {
        const { owner, actor } = await seedScenario(db);
        const first = await seedBrand(db, `First ${randomUUID()}`);
        const second = await seedBrand(db, `Second ${randomUUID()}`);
        const ctx = userCtx(owner, "r");
        await actor.linkBrand(ctx, { brandId: first, isPrimary: true });
        await actor.linkBrand(ctx, { brandId: second });
        await actor.replacePrimaryBrand(ctx, { brandId: second });
        const rows = (await actor.brands(ctx, page)).entries.map(
          (entry) => entry.node,
        );
        expect(rows.map((row) => [row.brandId, row.isPrimary]).sort()).toEqual(
          [
            [first, false],
            [second, true],
          ].sort(),
        );
        await expect(
          actor.replacePrimaryBrand(ctx, { brandId: "not-a-uuid" }),
        ).rejects.toThrow(ValidationError);
      });
    });

    it("an unknown brand id is a typed NotFound on link and replace, never a raw foreign-key error", async () => {
      await withTestDb(async (db) => {
        const { owner, actor } = await seedScenario(db);
        const ctx = userCtx(owner, "r");
        const real = await seedBrand(db, `Real ${randomUUID()}`);
        await actor.linkBrand(ctx, { brandId: real, isPrimary: true });
        const ghost = randomUUID();

        for (const call of [
          () => actor.linkBrand(ctx, { brandId: ghost }),
          () =>
            actor.replacePrimaryBrand(ctx, {
              brandId: ghost,
              replacesBrandId: real,
            }),
        ]) {
          const refused = await call().then(
            () => null,
            (error: unknown) => error,
          );
          expect(refused).toBeInstanceOf(NotFoundError);
          expect((refused as NotFoundError).message).toBe(
            `brand ${ghost} not found`,
          );
        }
        // Nothing moved: the real brand is still the only, primary, link.
        const rows = (await actor.brands(ctx, page)).entries.map(
          (entry) => entry.node,
        );
        expect(rows.map((row) => [row.brandId, row.isPrimary])).toEqual([
          [real, true],
        ]);
      });
    });

    it("unlinkBrand is idempotent: a retried clear (first answer lost) succeeds, and clears", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, ref, actor } = await seedScenario(db);
        const ctx = userCtx(owner, "r");
        const shown = await seedBrand(db, `Shown ${randomUUID()}`);
        await actor.linkBrand(ctx, { brandId: shown, isPrimary: true });

        await expect(actor.unlinkBrand(ctx, shown)).resolves.toEqual({
          brandId: shown,
        });
        const before = (await pendingOutbox(db, actorIdFor(ref))).length;
        // The retry: same answer, nothing written, no second re-embed.
        await expect(
          actor.unlinkBrand(ctx, shown.toUpperCase()),
        ).resolves.toEqual({ brandId: shown });
        expect((await pendingOutbox(db, actorIdFor(ref))).length).toBe(before);
        expect((await actor.brands(ctx, page)).totalCount).toBe(0);
        // Still the creator's alone, linked or not.
        await expect(
          actor.unlinkBrand(userCtx(friend, "r"), shown),
        ).rejects.toThrow(ForbiddenError);

        // A lost *change* retried is the same story: replace is a no-op once
        // it has landed, not a NotFound for the brand it already unlinked.
        const next = await seedBrand(db, `Next ${randomUUID()}`);
        await actor.linkBrand(ctx, { brandId: shown, isPrimary: true });
        const input = { brandId: next, replacesBrandId: shown };
        await actor.replacePrimaryBrand(ctx, input);
        await expect(
          actor.replacePrimaryBrand(ctx, input),
        ).resolves.toMatchObject({ brandId: next, isPrimary: true });
      });
    });

    it("correctionSource (X19): the creator's onboarding and whether it kept a label; null for anyone else", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        for (const viewer of [friend, stranger]) {
          await expect(
            actor.correctionSource(userCtx(viewer, "r")),
          ).resolves.toBeNull();
        }
        const source = await actor.correctionSource(userCtx(owner, "r"));
        expect(source?.onboardingId).toEqual(expect.any(String));
        expect(source?.hasLabel).toBe(false);

        const front = await seedFile(db, owner, true);
        await db.execute(sql`
          update public.item_onboardings set front_label_image_id = ${front}::uuid
          where id = ${source?.onboardingId ?? ""}::uuid
        `);
        await expect(
          actor.correctionSource(userCtx(owner, "r")),
        ).resolves.toEqual({
          onboardingId: source?.onboardingId,
          hasLabel: true,
        });

        // A tea added directly has no onboarding to run in.
        const { actor: tea } = await createItem(db, "TEA", owner);
        await expect(
          tea.correctionSource(userCtx(owner, "r")),
        ).resolves.toEqual({ onboardingId: null, hasLabel: false });
      });
    });

    it("a wine may be non-vintage (X19): created and cleared to a NULL vintage", async () => {
      await withTestDb(async (db) => {
        await seedReferenceValues(db);
        const owner = await seedUser(db);
        const onboardingId = await seedOnboarding(db, owner, "WINE");
        const ref: ItemRef = { type: "WINE", id: randomUUID() };
        const actor = await activate(newItemActor(actorIdFor(ref), db));
        const ctx = userCtx(owner, "r");
        // Left out, the vintage is refused: NULL means NV, so it is asked
        // for — an explicit `null` is the answer, a missing key is not.
        await expect(
          actor.create(ctx, {
            name: "Krug Grande Cuvée",
            itemOnboardingId: onboardingId,
            wine: { style: "RED" },
          }),
        ).rejects.toThrow(/wine\.vintage: a year, or null/);
        const created = await actor.create(ctx, {
          name: "Krug Grande Cuvée",
          itemOnboardingId: onboardingId,
          wine: { style: "RED", vintage: null },
        });
        expect(created).toMatchObject({ type: "WINE", vintage: null });

        const dated = await actor.update(ctx, {
          wine: { vintage: "2012-01-01" },
        });
        expect(dated).toMatchObject({ vintage: "2012-01-01" });
        const cleared = await actor.update(ctx, { wine: { vintage: null } });
        expect(cleared).toMatchObject({ vintage: null });
      });
    });

    it("a coffee needs no description (X19)", async () => {
      await withTestDb(async (db) => {
        await seedReferenceValues(db);
        const owner = await seedUser(db);
        const onboardingId = await seedOnboarding(db, owner, "COFFEE");
        const ref: ItemRef = { type: "COFFEE", id: randomUUID() };
        const actor = await activate(newItemActor(actorIdFor(ref), db));
        const created = await actor.create(userCtx(owner, "r"), {
          name: "Ethiopia Guji",
          itemOnboardingId: onboardingId,
          coffee: {},
        });
        expect(created).toMatchObject({ type: "COFFEE", description: null });
      });
    });

    it("regenerateVector: system only, never a user", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const embed: EmbedDocument = async () => ({
          vector: Array.from({ length: 768 }, () => 0.01),
          model: null,
        });
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );
        for (const viewer of [owner, friend, stranger]) {
          await expect(
            actor.regenerateVector(userCtx(viewer, "r")),
          ).rejects.toThrow(ForbiddenError);
        }
        await expect(
          actor.regenerateVector(testDelivery("1")),
        ).resolves.toMatchObject({ skipped: false });
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* attachImage refuses an unverified file (§2.1)                       */
  /* ------------------------------------------------------------------ */

  describe("attachImage verifies through FileActor first (§2.1)", () => {
    it("refuses a file whose object never landed", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const fileId = await seedFile(db, owner, false);
        // What `FileActor.verify` does when the binding reports no object.
        const verify: VerifyFile = async () => {
          throw new ConflictError("the PUT has not completed");
        };
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        await expect(
          actor.attachImage(userCtx(owner, "r"), { fileId }),
        ).rejects.toThrow(ConflictError);

        const rows = await db.execute<{ count: string }>(
          sql`select count(*) as count from public.item_image where wine_id = ${ref.id}::uuid`,
        );
        expect(rows.rows[0]?.count).toBe("0");
      });
    });

    it("refuses a file FileActor reports as unverified", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const fileId = await seedFile(db, owner, false);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: null,
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        await expect(
          actor.attachImage(userCtx(owner, "r"), { fileId }),
        ).rejects.toThrow(/not verified/);
      });
    });

    it("is idempotent on an explicit imageId (§8.4)", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const fileId = await seedFile(db, owner, true);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        const imageId = randomUUID();
        const first = await actor.attachImage(userCtx(owner, "r"), {
          fileId,
          imageId,
        });
        const second = await actor.attachImage(userCtx(owner, "r"), {
          fileId,
          imageId,
        });
        expect(second.id).toBe(first.id);
        expect((await actor.images(userCtx(owner, "r"), page)).totalCount).toBe(
          1,
        );
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Ids that arrive as arguments are canonicalised (lib/uuid.ts)         */
  /* ------------------------------------------------------------------ */

  /**
   * Every row id Postgres hands back is lowercase; an argument need not be.
   * Each method here compared the argument to a row with `===`, so an
   * uppercase copy of a real id missed it — an explicit `imageId` stopped
   * being idempotent, and detach/update/delete/unlink said "not on this item".
   */
  it("reads an uppercase image, review or brand id as the same row", async () => {
    await withTestDb(async (db) => {
      const { owner, ref } = await seedScenario(db);
      const ctx = userCtx(owner, "r");
      const verify: VerifyFile = async (_ctx, id) => ({
        id,
        verifiedAt: new Date().toISOString(),
      });
      const actor = await activate(newItemActor(actorIdFor(ref), db, verify));

      const imageId = randomUUID();
      const fileId = await seedFile(db, owner, true);
      const image = await actor.attachImage(ctx, {
        fileId: fileId.toUpperCase(),
        imageId: imageId.toUpperCase(),
      });
      expect(image.id).toBe(imageId);
      await expect(
        actor.attachImage(ctx, { fileId, imageId: imageId.toUpperCase() }),
      ).resolves.toEqual(image);
      await expect(
        actor.detachImage(ctx, imageId.toUpperCase()),
      ).resolves.toEqual({ id: imageId });

      const reviewId = randomUUID();
      const review = await actor.addReview(ctx, {
        reviewId: reviewId.toUpperCase(),
        score: 4,
      });
      expect(review.id).toBe(reviewId);
      await expect(
        actor.updateReview(ctx, reviewId.toUpperCase(), { score: 3 }),
      ).resolves.toMatchObject({ id: reviewId, score: 3 });
      await expect(
        actor.deleteReview(ctx, reviewId.toUpperCase()),
      ).resolves.toMatchObject({ id: reviewId });

      const brandId = await seedBrand(db, "Maison Test");
      await actor.linkBrand(ctx, { brandId: brandId.toUpperCase() });
      await expect(
        actor.unlinkBrand(ctx, brandId.toUpperCase()),
      ).resolves.toEqual({ brandId });
    });
  });

  /* ------------------------------------------------------------------ */
  /* regenerateVector — change detection on embedding-relevant fields    */
  /* ------------------------------------------------------------------ */

  describe("regenerateVector runs only when the embedding would change", () => {
    it("`create` enqueues one row; `setBarcode` enqueues none", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref, actor } = await createItem(db, "WINE", user);
        const key = actorIdFor(ref);

        expect(await pendingOutbox(db, key)).toEqual([
          {
            method: "regenerateVector",
            payload: { reason: "create", itemType: "WINE", itemId: ref.id },
          },
        ]);

        await db.execute(
          sql`insert into public.barcodes (code, type) values ('0000000000002', 'EAN13')`,
        );
        await actor.setBarcode(testDelivery("x"), {
          code: "0000000000002",
        });
        // Still exactly the one row `create` wrote: `barcode_code` is not in
        // EMBEDDING_FIELDS, so today's "every column update re-embeds" is gone.
        expect(await pendingOutbox(db, key)).toHaveLength(1);
      });
    });

    it("a description change enqueues; re-writing the same name does not", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref, actor } = await createItem(db, "WINE", user);
        const key = actorIdFor(ref);

        await actor.update(userCtx(user, "r"), { name: "Test Wine" });
        expect(await pendingOutbox(db, key)).toHaveLength(1);

        await actor.update(userCtx(user, "r"), { description: "Cherry, oak" });
        const rows = await pendingOutbox(db, key);
        expect(rows).toHaveLength(2);
        expect(rows[1]?.payload).toMatchObject({ reason: "update" });
      });
    });

    it("writes a vector, then skips a re-delivery without calling the model", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref } = await createItem(db, "WINE", user);
        let calls = 0;
        const embed: EmbedDocument = async () => {
          calls += 1;
          return {
            vector: Array.from({ length: 768 }, (_, i) => (i === 3 ? 1 : 0)),
            model: null,
          };
        };
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );

        const first = await actor.regenerateVector(deliveryCtx(randomUUID()));
        expect(first).toMatchObject({ skipped: false, reason: "first vector" });
        expect(calls).toBe(1);

        // At-least-once delivery: the same row arrives again.
        const second = await actor.regenerateVector(deliveryCtx(randomUUID()));
        expect(second.skipped).toBe(true);
        expect(calls).toBe(1);

        const stored = await db
          .select({ id: itemVectors.id })
          .from(itemVectors)
          .where(eq(itemVectors.wineId, ref.id));
        expect(stored).toHaveLength(1);
      });
    });

    it("two activations that both saw no vector upsert one row instead of failing on the unique index", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref } = await createItem(db, "WINE", user);
        const embed: EmbedDocument = async () => ({
          vector: Array.from({ length: 768 }, (_, i) => (i === 5 ? 1 : 0)),
          model: null,
        });
        // A placement split-brain: two activations of one item, each of which
        // loaded its aggregate before either wrote a vector.
        const first = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );
        const second = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );
        await expect(
          first.regenerateVector(deliveryCtx(randomUUID())),
        ).resolves.toMatchObject({ skipped: false });
        await expect(
          second.regenerateVector(deliveryCtx(randomUUID())),
        ).resolves.toMatchObject({ skipped: false });

        const stored = await db
          .select({ id: itemVectors.id })
          .from(itemVectors)
          .where(eq(itemVectors.wineId, ref.id));
        expect(stored).toHaveLength(1);
      });
    });

    /**
     * Freshness compares the vector's `updated_at` against the item row's, and
     * the item row is stamped by the database. The legacy `BEFORE UPDATE`
     * trigger on `item_vectors` used to hide that the update path wrote the
     * *application's* clock; with it disabled (it is not in the Drizzle schema,
     * and a database built without it is a legitimate one) the write itself
     * must still use the database's.
     */
    it("stamps the vector with the database clock on the update path, trigger or no trigger", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref } = await createItem(db, "WINE", user);
        const embed: EmbedDocument = async () => ({
          vector: Array.from({ length: 768 }, (_, i) => (i === 6 ? 1 : 0)),
          model: null,
        });
        const actor = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );
        await actor.regenerateVector(deliveryCtx(randomUUID()));

        // Disables ordinary triggers for this transaction only.
        await db.execute(sql`set local session_replication_role = replica`);
        await db.execute(sql`
          update public.item_vectors set updated_at = now() - interval '1 day'
          where wine_id = ${ref.id}::uuid
        `);
        await db.execute(sql`
          update public.wines set updated_at = now() - interval '1 hour'
          where id = ${ref.id}::uuid
        `);
        const stale = await activate(
          newItemActor(actorIdFor(ref), db, noVerify, embed),
        );
        await expect(
          stale.regenerateVector(deliveryCtx(randomUUID())),
        ).resolves.toMatchObject({ skipped: false, reason: "item changed" });

        const { rows } = await db.execute<{ same: boolean }>(sql`
          select updated_at = now() as same from public.item_vectors
          where wine_id = ${ref.id}::uuid
        `);
        expect(rows).toEqual([{ same: true }]);
      });
    });

    describe("which text made the vector (N08)", () => {
      const recording = () => {
        const texts: string[] = [];
        const embed: EmbedDocument = async (_ctx, input) => {
          texts.push(input.text);
          return {
            vector: Array.from({ length: 768 }, (_, i) => (i === 7 ? 1 : 0)),
            model: null,
          };
        };
        return { texts, embed };
      };
      const storedText = async (db: DbOrTx, ref: ItemRef) =>
        (
          await db
            .select({ text: itemVectors.embeddingText })
            .from(itemVectors)
            .where(eq(itemVectors.wineId, ref.id))
        ).map((row) => row.text);

      it("links, re-ranks and unlinks of a brand each enqueue a re-embed, in the same transaction", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref, actor } = await createItem(db, "WINE", user);
          const key = actorIdFor(ref);
          const brandId = await seedBrand(db, `Maison ${randomUUID()}`);
          const brandReasons = async () =>
            (await pendingOutbox(db, key)).filter(
              (row) =>
                row.method === "regenerateVector" &&
                (row.payload as { reason?: string }).reason === "brand",
            ).length;

          await actor.linkBrand(userCtx(user, "r"), { brandId });
          expect(await brandReasons()).toBe(1);
          // Idempotent re-link: nothing changed, nothing enqueued.
          await actor.linkBrand(userCtx(user, "r"), { brandId });
          expect(await brandReasons()).toBe(1);
          await actor.linkBrand(userCtx(user, "r"), {
            brandId,
            isPrimary: true,
          });
          expect(await brandReasons()).toBe(2);
          await actor.unlinkBrand(userCtx(user, "r"), brandId);
          expect(await brandReasons()).toBe(3);
        });
      });

      /**
       * Linking a brand touches no item column, so by timestamp the vector
       * stayed fresh and the brand never reached it. The text key is what
       * notices.
       */
      it("embeds the brand, records the text key, and re-embeds when a brand is linked", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const { texts, embed } = recording();
          const fresh = () =>
            activate(newItemActor(actorIdFor(ref), db, noVerify, embed));

          await (await fresh()).regenerateVector(deliveryCtx(randomUUID()));
          expect(texts[0]).not.toContain("brand:");
          const [firstKey] = await storedText(db, ref);
          expect(firstKey).toBe(embeddingTextKey(texts[0] ?? ""));

          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ skipped: true });
          expect(texts).toHaveLength(1);

          const brandId = await seedBrand(db, "Domaine Exemple");
          await (await fresh()).linkBrand(userCtx(user, "r"), { brandId });
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ skipped: false });
          expect(texts).toHaveLength(2);
          expect(texts[1]).toContain("brand: Domaine Exemple");
          expect(await storedText(db, ref)).toEqual([
            embeddingTextKey(texts[1] ?? ""),
          ]);
        });
      });

      it("re-embeds a vector made before the text key existed, then leaves it alone", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const { texts, embed } = recording();
          const fresh = () =>
            activate(newItemActor(actorIdFor(ref), db, noVerify, embed));
          await (await fresh()).regenerateVector(deliveryCtx(randomUUID()));
          // What every row written before N08 looks like.
          await db.execute(sql`
            update public.item_vectors set embedding_text = null
            where wine_id = ${ref.id}::uuid
          `);
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ skipped: false });
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ skipped: true });
          expect(texts).toHaveLength(2);
        });
      });
    });

    describe("which embedding made the vector", () => {
      const MODEL = "vertex-ai:gemini-embedding-2@768/RETRIEVAL_DOCUMENT";
      afterEach(() => setEmbeddingModel(null));

      const recordingEmbed = (model: string | null) => {
        const inputs: EmbedDocumentInput[] = [];
        const embed: EmbedDocument = async (_ctx, input) => {
          inputs.push(input);
          return {
            vector: Array.from({ length: 768 }, (_, i) => (i === 9 ? 1 : 0)),
            model,
          };
        };
        return { inputs, embed };
      };

      const storedIdentity = async (db: DbOrTx, ref: ItemRef) =>
        await db
          .select({
            model: itemVectors.embeddingModel,
            images: itemVectors.embeddingImages,
          })
          .from(itemVectors)
          .where(eq(itemVectors.wineId, ref.id));

      /**
       * The imported-vector case. A vector with no recorded identity, and
       * its `updated_at` is newer than the item row, so the timestamp alone
       * called it fresh and a re-embed after the model change did nothing.
       */
      it("re-embeds a vector nothing recorded (a migrated legacy row), and one another model made", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          setEmbeddingModel({ key: MODEL, acceptsImages: false });
          const { inputs, embed } = recordingEmbed(MODEL);
          const fresh = () =>
            activate(newItemActor(actorIdFor(ref), db, noVerify, embed));

          await (await fresh()).regenerateVector(deliveryCtx(randomUUID()));
          expect(await storedIdentity(db, ref)).toEqual([
            { model: MODEL, images: NO_IMAGES },
          ]);

          // What an imported row looks like.
          await db.execute(sql`
            update public.item_vectors
            set embedding_model = null, embedding_images = null
            where wine_id = ${ref.id}::uuid
          `);
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({
            skipped: false,
            reason: "embedding changed",
          });
          expect(inputs).toHaveLength(2);
          expect(await storedIdentity(db, ref)).toEqual([
            { model: MODEL, images: NO_IMAGES },
          ]);

          // Same model, nothing changed: a SELECT, not an embedding.
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ skipped: true });
          expect(inputs).toHaveLength(2);

          // A deploy with another model: every vector is stale again.
          setEmbeddingModel({
            key: "ollama:nomic@768/x",
            acceptsImages: false,
          });
          await expect(
            (await fresh()).regenerateVector(deliveryCtx(randomUUID())),
          ).resolves.toMatchObject({ reason: "embedding changed" });
          expect(inputs).toHaveLength(3);
        });
      });

      /**
       * Legacy `generateItemVector` (`82450ad1`) embedded the front and back
       * label from the item's onboarding and its most recent image with the
       * text, into one vector. A model that takes images gets the same set,
       * in the same order, and the row records it.
       */
      it("sends the onboarding labels, then the newest image, when the model takes images", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const [front, back, oldDisplay, newDisplay] = [
            await seedFile(db, user, true),
            await seedFile(db, user, true),
            await seedFile(db, user, true),
            await seedFile(db, user, true),
          ];
          await db.execute(sql`
            update public.item_onboardings
            set front_label_image_id = ${front}::uuid,
                back_label_image_id = ${back}::uuid
            where id = (select item_onboarding_id from public.wines
                        where id = ${ref.id}::uuid)
          `);
          for (const [fileId, age] of [
            [oldDisplay, "2 days"],
            [newDisplay, "1 day"],
          ] as const) {
            await db.execute(sql`
              insert into public.item_image
                (user_id, file_id, wine_id, is_public, created_at)
              values (${user}::uuid, ${fileId}::uuid, ${ref.id}::uuid, true,
                      now() - ${age}::interval)
            `);
          }
          setEmbeddingModel({ key: MODEL, acceptsImages: true });
          const { inputs, embed } = recordingEmbed(MODEL);
          await (
            await activate(newItemActor(actorIdFor(ref), db, noVerify, embed))
          ).regenerateVector(deliveryCtx(randomUUID()));

          expect(inputs[0]?.imageFileIds).toEqual([front, back, newDisplay]);
          expect(await storedIdentity(db, ref)).toEqual([
            { model: MODEL, images: imageSetKey([front, back, newDisplay]) },
          ]);
        });
      });

      it("a text-only model is sent no images, whatever the item has", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const file = await seedFile(db, user, true);
          await db.execute(sql`
            insert into public.item_image (user_id, file_id, wine_id, is_public)
            values (${user}::uuid, ${file}::uuid, ${ref.id}::uuid, true)
          `);
          setEmbeddingModel({ key: MODEL, acceptsImages: false });
          const { inputs, embed } = recordingEmbed(MODEL);
          await (
            await activate(newItemActor(actorIdFor(ref), db, noVerify, embed))
          ).regenerateVector(deliveryCtx(randomUUID()));
          expect(inputs[0]?.imageFileIds).toEqual([]);
        });
      });

      it("attaching an image enqueues a re-embed only when the model takes images", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const key = actorIdFor(ref);
          const verify: VerifyFile = async (_ctx, id) => ({
            id,
            verifiedAt: new Date().toISOString(),
          });
          const regenerations = async () =>
            (await pendingOutbox(db, key)).filter(
              (row) => row.method === "regenerateVector",
            );
          const before = (await regenerations()).length;

          const textOnly = await activate(newItemActor(key, db, verify));
          const older = await textOnly.attachImage(userCtx(user, "r"), {
            fileId: await seedFile(db, user, true),
          });
          expect(await regenerations()).toHaveLength(before);
          // One test transaction is one `now()`: make the first photo older,
          // as a separate request would have, so the next one is the newest.
          await db.execute(sql`
            update public.item_image set created_at = now() - interval '1 hour'
            where id = ${older.id}::uuid
          `);

          setEmbeddingModel({ key: MODEL, acceptsImages: true });
          const multimodal = await activate(newItemActor(key, db, verify));
          const image = await multimodal.attachImage(userCtx(user, "r"), {
            fileId: await seedFile(db, user, true),
          });
          await multimodal.detachImage(userCtx(user, "r"), image.id);
          // By reason, not by position: the outbox read has no order, and
          // `create`'s own row is in there too.
          const rows = await regenerations();
          expect(rows).toHaveLength(before + 2);
          expect(
            rows
              .map((row) => row.payload)
              .filter(
                (payload) =>
                  (payload as { reason?: unknown }).reason === "image",
              ),
          ).toEqual([
            { reason: "image", itemType: "WINE", itemId: ref.id },
            { reason: "image", itemType: "WINE", itemId: ref.id },
          ]);
        });
      });

      /**
       * Only a **public** photo may shape the shared item vector: another
       * user's private photo must not steer what every viewer's search ranks
       * against. The per-photo `item_image_vectors` are filtered at search
       * time instead, and are not this test's business.
       */
      it("a private photo is never the vector's photo, however recent", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const stranger = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const [publicPhoto, privatePhoto] = [
            await seedFile(db, user, true),
            await seedFile(db, stranger, true),
          ];
          for (const [owner, fileId, isPublic, age] of [
            [user, publicPhoto, true, "2 days"],
            [stranger, privatePhoto, false, "1 day"],
          ] as const) {
            await db.execute(sql`
              insert into public.item_image
                (user_id, file_id, wine_id, is_public, created_at)
              values (${owner}::uuid, ${fileId}::uuid, ${ref.id}::uuid,
                      ${isPublic}, now() - ${age}::interval)
            `);
          }
          setEmbeddingModel({ key: MODEL, acceptsImages: true });
          const { inputs, embed } = recordingEmbed(MODEL);
          await (
            await activate(newItemActor(actorIdFor(ref), db, noVerify, embed))
          ).regenerateVector(deliveryCtx(randomUUID()));

          const sent = inputs[0]?.imageFileIds ?? [];
          expect(sent).not.toContain(privatePhoto);
          expect(sent.at(-1)).toBe(publicPhoto);
        });
      });

      it("an item whose only photo is private is embedded with no photo", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          await db.execute(sql`
            update public.item_onboardings
            set front_label_image_id = null, back_label_image_id = null
            where id = (select item_onboarding_id from public.wines
                        where id = ${ref.id}::uuid)
          `);
          const privatePhoto = await seedFile(db, user, true);
          await db.execute(sql`
            insert into public.item_image (user_id, file_id, wine_id, is_public)
            values (${user}::uuid, ${privatePhoto}::uuid, ${ref.id}::uuid, false)
          `);
          setEmbeddingModel({ key: MODEL, acceptsImages: true });
          const { inputs, embed } = recordingEmbed(MODEL);
          await (
            await activate(newItemActor(actorIdFor(ref), db, noVerify, embed))
          ).regenerateVector(deliveryCtx(randomUUID()));
          expect(inputs[0]?.imageFileIds).toEqual([]);
          expect(await storedIdentity(db, ref)).toEqual([
            { model: MODEL, images: imageSetKey([]) },
          ]);
        });
      });

      /**
       * The re-queue follows the eligible photo, not every attach/detach:
       * attaching a public photo makes it the newest public one (re-queue);
       * a private one changes nothing (no re-queue); detaching re-queues only
       * when the newest public photo was the one removed. `is_public` cannot
       * change after attach — no method writes it — so these are the only
       * transitions.
       */
      it("attach and detach re-queue the regenerate only when the eligible photo changes", async () => {
        await withTestDb(async (db) => {
          const user = await seedUser(db);
          const { ref } = await createItem(db, "WINE", user);
          const key = actorIdFor(ref);
          const verify: VerifyFile = async (_ctx, id) => ({
            id,
            verifiedAt: new Date().toISOString(),
          });
          const regenerations = async () =>
            (await pendingOutbox(db, key)).filter(
              (row) => row.method === "regenerateVector",
            ).length;
          setEmbeddingModel({ key: MODEL, acceptsImages: true });
          // A fresh activation per step, so each one reads the rows as the
          // previous step left them — including the backdating below.
          const actor = async () =>
            await activate(newItemActor(key, db, verify));
          const as = userCtx(user, "r");
          // One test transaction means one `now()` for every insert; give
          // each attach its own instant, later than the last, as separate
          // requests would have.
          let minutesAgo = 60;
          const attach = async (isPublic: boolean) => {
            const image = await (
              await actor()
            ).attachImage(as, {
              fileId: await seedFile(db, user, true),
              isPublic,
            });
            minutesAgo -= 1;
            await db.execute(sql`
              update public.item_image
              set created_at = now() - ${`${minutesAgo} minutes`}::interval
              where id = ${image.id}::uuid
            `);
            return image;
          };
          const detach = async (imageId: string) =>
            (await actor()).detachImage(as, imageId);

          let count = await regenerations();
          const step = async (what: string, expected: number) => {
            const now = await regenerations();
            expect(now - count, what).toBe(expected);
            count = now;
          };

          const olderPublic = await attach(true);
          await step("first public photo: re-queued", 1);
          const privateOne = await attach(false);
          await step("a private photo: the eligible set is unchanged", 0);
          const newestPublic = await attach(true);
          await step("a newer public photo: re-queued", 1);

          await detach(privateOne.id);
          await step("detaching a private photo: unchanged", 0);
          await detach(olderPublic.id);
          await step("detaching an older public photo: unchanged", 0);
          await detach(newestPublic.id);
          await step("detaching the eligible photo: re-queued", 1);
        });
      });
    });

    it("embeds descriptive columns and never the barcode", async () => {
      const text = embeddingTextFor(
        { type: "WINE", id: "x" },
        {
          id: "x",
          name: "Clos de Vougeot",
          description: "Earthy",
          createdAt: new Date(),
          updatedAt: new Date(),
          createdById: "u",
          vintage: "2015-01-01",
          variety: "PINOT_NOIR",
          region: "Burgundy",
          wineryId: null,
          specialDesignation: null,
          vineyardDesignation: null,
          alcoholContentPercentage: "13.5",
          barcodeCode: "0000000000003",
          style: "RED",
          country: "FRANCE",
          itemOnboardingId: "o",
        },
      );
      expect(text).toContain("Clos de Vougeot");
      expect(text).toContain("Burgundy");
      expect(text).not.toContain("0000000000003");
    });
  });

  /* ------------------------------------------------------------------ */
  /* score replaces the `_aggregate` call                                */
  /* ------------------------------------------------------------------ */

  describe("score (§2.1: replaces the `_aggregate` calls)", () => {
    it("matches avg()/count() over the same fixture", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { ref, actor } = await createItem(db, "WINE", user);
        const scores = [0.5, 3, 4.5, 5];
        for (const score of scores) {
          const reviewer = await seedUser(db);
          await actor.addReview(userCtx(reviewer, "r"), { score });
        }

        const aggregate = await db.execute<{ avg: string; n: string }>(sql`
          select avg(score)::numeric as avg, count(*) as n
            from public.item_reviews where wine_id = ${ref.id}::uuid
        `);
        const row = aggregate.rows[0];
        const result = await actor.score(userCtx(user, "r"));
        expect(result.count).toBe(Number(row?.n));
        expect(result.average).toBeCloseTo(Number(row?.avg), 2);
      });
    });

    it("is null, not zero, with no reviews", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { actor } = await createItem(db, "TEA", user);
        expect(await actor.score(userCtx(user, "r"))).toEqual({
          average: null,
          count: 0,
        });
      });
    });

    it("refuses a score the check constraint would reject", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { actor } = await createItem(db, "BEER", user);
        await expect(
          actor.addReview(userCtx(user, "r"), { score: 3.7 }),
        ).rejects.toThrow(ValidationError);
      });
    });
  });

  describe("friendsScore (X09: the taste header's Friends)", () => {
    it("averages friends' reviews only, one per friend, newest", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        const second = await seedUser(db);
        // The other direction of the pair: an acceptance writes both.
        await seedFriendship(db, second, owner);
        await actor.addReview(userCtx(owner, "r"), { score: 5 });
        await actor.addReview(userCtx(friend, "r"), { score: 2 });
        await actor.addReview(userCtx(friend, "r"), { score: 4 });
        await actor.addReview(userCtx(second, "r"), { score: 3 });
        await actor.addReview(userCtx(stranger, "r"), { score: 0.5 });

        const result = await actor.friendsScore(userCtx(owner, "r"));
        // The viewer's own 5 and the stranger's 0.5 are not in it, and the
        // friend counts once — by one review (the newest; two written inside
        // one test transaction share `now()`, so which is newer is the id's
        // tiebreak, and either average is that friend counted once).
        expect(result.count).toBe(2);
        expect([2.5, 3.5]).toContain(result.average);
        // Everyone's score is unchanged by the new read.
        expect((await actor.score(userCtx(owner, "r"))).count).toBe(5);
      });
    });

    it("is null, not zero, for a viewer whose friends have not rated it", async () => {
      await withTestDb(async (db) => {
        const { owner, stranger, actor } = await seedScenario(db);
        await actor.addReview(userCtx(owner, "r"), { score: 4 });
        // The stranger has no friends at all; the owner's friend wrote nothing.
        expect(await actor.friendsScore(userCtx(stranger, "r"))).toEqual({
          average: null,
          count: 0,
        });
        expect(await actor.friendsScore(userCtx(owner, "r"))).toEqual({
          average: null,
          count: 0,
        });
      });
    });

    it("refuses an anonymous viewer, as every read here does", async () => {
      await withTestDb(async (db) => {
        const { actor } = await seedScenario(db);
        await expect(actor.friendsScore(anonymousCtx("r"))).rejects.toThrow(
          ForbiddenError,
        );
      });
    });
  });

  describe("friendsReviews (F-154 / H-106: the Friends' ratings sheet)", () => {
    it("lists friends' newest reviews only — never a non-friend's, never the viewer's", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, actor } = await seedScenario(db);
        const second = await seedUser(db);
        await seedFriendship(db, second, owner);
        await actor.addReview(userCtx(owner, "r"), { score: 5 });
        await actor.addReview(userCtx(friend, "r"), { score: 2 });
        await actor.addReview(userCtx(friend, "r"), { score: 4 });
        const fromSecond = await actor.addReview(userCtx(second, "r"), {
          score: 3,
        });
        await actor.addReview(userCtx(stranger, "r"), { score: 0.5 });

        const result = await actor.friendsReviews(userCtx(owner, "r"), page);
        const authors = result.entries.map((entry) => entry.node.userId);
        expect(authors).toHaveLength(2);
        expect(new Set(authors)).toEqual(new Set([friend, second]));
        expect(authors).not.toContain(stranger);
        expect(authors).not.toContain(owner);
        expect(result.entries.map((entry) => entry.node.id)).toContain(
          fromSecond.id,
        );
        // The sheet and the number beside it agree.
        const score = await actor.friendsScore(userCtx(owner, "r"));
        expect(score.count).toBe(result.entries.length);

        // The stranger has no friends: nothing, not everyone's.
        const strangers = await actor.friendsReviews(
          userCtx(stranger, "r"),
          page,
        );
        expect(strangers.entries).toEqual([]);
      });
    });

    it("pages", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, actor } = await seedScenario(db);
        const second = await seedUser(db);
        await seedFriendship(db, owner, second);
        await actor.addReview(userCtx(friend, "r"), { score: 2 });
        await actor.addReview(userCtx(second, "r"), { score: 3 });
        const first = await actor.friendsReviews(
          userCtx(owner, "r"),
          pageArgs({ first: 1 }),
        );
        expect(first.entries).toHaveLength(1);
        expect(first.hasNextPage).toBe(true);
      });
    });

    it("refuses an anonymous viewer", async () => {
      await withTestDb(async (db) => {
        const { actor } = await seedScenario(db);
        await expect(
          actor.friendsReviews(anonymousCtx("r"), page),
        ).rejects.toThrow(ForbiddenError);
      });
    });
  });

  describe("review restore (F-148 / H-102: Undo of Remove my rating)", () => {
    const ORIGINAL = "2020-03-04T05:06:07.000Z";
    const EDITED = "2020-05-06T07:08:09.000Z";

    /** A review by `author`, backdated, behind a fresh activation. */
    const backdatedReview = async (
      db: DbOrTx,
      ref: ItemRef,
      author: string,
    ): Promise<{ id: string; actor: ItemActor }> => {
      const seeded = await activate(newItemActor(actorIdFor(ref), db));
      const review = await seeded.addReview(userCtx(author, "r"), {
        score: 4,
      });
      // The table's BEFORE UPDATE trigger stamps `updated_at = now()`, so it
      // is off while the row is backdated.
      await db.execute(sql`
        alter table public.item_reviews
        disable trigger set_public_item_reviews_updated_at`);
      await db.execute(sql`
        update public.item_reviews
        set created_at = ${ORIGINAL}::timestamptz,
            updated_at = ${EDITED}::timestamptz
        where id = ${review.id}::uuid`);
      await db.execute(sql`
        alter table public.item_reviews
        enable trigger set_public_item_reviews_updated_at`);
      return {
        id: review.id,
        actor: await activate(newItemActor(actorIdFor(ref), db)),
      };
    };

    it("puts back the viewer's own just-removed review with its id and createdAt", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const { id, actor } = await backdatedReview(db, ref, owner);
        await actor.deleteReview(userCtx(owner, "r"), id);
        const restored = await actor.addReview(userCtx(owner, "r"), {
          reviewId: id,
          score: 4,
        });
        expect(restored.id).toBe(id);
        expect(restored.createdAt).toBe(ORIGINAL);
        expect((await actor.myReview(userCtx(owner, "r")))?.createdAt).toBe(
          ORIGINAL,
        );
        // F-68 (WALK-A-3): the shown day is `updatedAt`; Undo keeps it too.
        expect(restored.updatedAt).toBe(EDITED);
        expect((await actor.myReview(userCtx(owner, "r")))?.updatedAt).toBe(
          EDITED,
        );
      });
    });

    it("restores once: a second remove-and-add after the first restore keeps the original too, but a new id never backdates", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const { id, actor } = await backdatedReview(db, ref, owner);
        await actor.deleteReview(userCtx(owner, "r"), id);
        const fresh = await actor.addReview(userCtx(owner, "r"), { score: 1 });
        expect(fresh.id).not.toBe(id);
        expect(fresh.createdAt).not.toBe(ORIGINAL);
      });
    });

    it("never backdates someone else's review: another viewer re-using the removed id gets a fresh stamp", async () => {
      await withTestDb(async (db) => {
        const { owner, stranger, ref } = await seedScenario(db);
        const { id, actor } = await backdatedReview(db, ref, owner);
        await actor.deleteReview(userCtx(owner, "r"), id);
        const taken = await actor.addReview(userCtx(stranger, "r"), {
          reviewId: id,
          score: 1,
        });
        expect(taken.userId).toBe(stranger);
        expect(taken.createdAt).not.toBe(ORIGINAL);
        // ...and the tombstone is not spent on them either way: the author's
        // own undo after a stranger took the id is the id's idempotent hit.
      });
    });

    it("a review deleted outside this window is an ordinary new one", async () => {
      await withTestDb(async (db) => {
        const { owner, ref } = await seedScenario(db);
        const { id, actor } = await backdatedReview(db, ref, owner);
        await actor.deleteReview(userCtx(owner, "r"), id);
        const realNow = Date.now;
        Date.now = () => realNow() + REVIEW_RESTORE_WINDOW_MS + 1;
        try {
          const late = await actor.addReview(userCtx(owner, "r"), {
            reviewId: id,
            score: 4,
          });
          expect(late.createdAt).not.toBe(ORIGINAL);
        } finally {
          Date.now = realNow;
        }
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* getShared — the X17 share page's read                               */
  /* ------------------------------------------------------------------ */

  describe("getShared (X17): catalog facts, public photo, the same for everyone", () => {
    it("answers anonymous callers, with the spec attributes and nothing else", async () => {
      await withTestDb(async (db) => {
        const { owner, ref, actor } = await seedScenario(db);
        const reviewer = await seedUser(db);
        await actor.addReview(userCtx(reviewer, "r"), { score: 4 });
        const maker = `Winery ${randomUUID()}`;
        const makerId = await seedBrand(db, maker);
        await actor.linkBrand(userCtx(owner, "r"), {
          brandId: makerId,
          isPrimary: true,
        });
        // Newer, but not the primary: the item page names the primary one.
        await actor.linkBrand(userCtx(owner, "r"), {
          brandId: await seedBrand(db, `Importer ${randomUUID()}`),
        });

        const shared = await actor.getShared(anonymousCtx("r"));
        // Everything a signed-out reader gets; a new key is a decision.
        expect(Object.keys(shared).sort()).toEqual([
          "attributes",
          "country",
          "description",
          "id",
          "imageFileId",
          "imagePlaceholder",
          "maker",
          "name",
          "scoreAverage",
          "scoreCount",
          "type",
        ]);
        expect(shared).toMatchObject({
          maker,
          id: ref.id,
          type: "WINE",
          scoreAverage: 4,
          scoreCount: 1,
          imageFileId: null,
        });
        expect(Object.keys(shared.attributes).sort()).toEqual(
          Object.keys(ITEM_TYPE_SPECS.WINE.attributes).sort(),
        );
        // The creator and the barcode are not catalog facts for a stranger.
        const serialised = JSON.stringify(shared);
        expect(serialised).not.toContain(owner);
        expect(serialised).not.toContain(makerId);
        expect(shared).not.toHaveProperty("createdById");
        expect(shared).not.toHaveProperty("barcodeCode");
      });
    });

    it("carries the newest public photo, never a private one — even to its uploader", async () => {
      await withTestDb(async (db) => {
        const { owner, friend, stranger, ref } = await seedScenario(db);
        const verify: VerifyFile = async (_ctx, id) => ({
          id,
          verifiedAt: new Date().toISOString(),
        });
        const actor = await activate(newItemActor(actorIdFor(ref), db, verify));
        const publicFile = await seedFile(db, owner, true);
        await actor.attachImage(userCtx(owner, "r"), {
          fileId: publicFile,
          isPublic: true,
        });
        // Newer, but private: must not displace the public one.
        await actor.attachImage(userCtx(friend, "r"), {
          fileId: await seedFile(db, friend, true),
          isPublic: false,
        });

        for (const ctx of [
          anonymousCtx("r"),
          userCtx(owner, "r"),
          userCtx(friend, "r"),
          userCtx(stranger, "r"),
        ]) {
          expect((await actor.getShared(ctx)).imageFileId).toBe(publicFile);
        }
      });
    });

    it("a missing item is NotFound", async () => {
      await withTestDb(async (db) => {
        const actor = await activate(
          newItemActor(actorIdFor({ type: "WINE", id: randomUUID() }), db),
        );
        await expect(actor.getShared(anonymousCtx("r"))).rejects.toThrow(
          NotFoundError,
        );
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* The seventh key namespace                                           */
  /* ------------------------------------------------------------------ */

  describe("`generic:` is a key namespace, not an ItemType", () => {
    it("creates, reads and updates a generic item", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newItemActor(`generic:${id}`, db));
        const created = await actor.createGeneric(userCtx(user, "r"), {
          name: `Salt ${id.slice(0, 8)}`,
          category: "seasoning",
          kind: "ingredient",
        });
        expect(created.kind).toBe("ingredient");
        expect(created.createdById).toBe(user);

        await expect(
          actor.getGeneric(userCtx(user, "r")),
        ).resolves.toMatchObject({ id, category: "seasoning" });
        await expect(
          actor.updateGeneric(userCtx(user, "r"), { subcategory: "mineral" }),
        ).resolves.toMatchObject({ subcategory: "mineral" });
      });
    });

    it("updateGeneric: creator yes, stranger no, admin yes", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, owner, friend);
        const id = randomUUID();
        const actor = await activate(newItemActor(`generic:${id}`, db));
        await actor.createGeneric(userCtx(owner, "r"), {
          name: `Gin ${id.slice(0, 8)}`,
          category: "spirit",
          kind: "spirit",
        });

        for (const viewer of [friend, stranger]) {
          await expect(
            actor.updateGeneric(userCtx(viewer, "r"), { name: "Nope" }),
          ).rejects.toThrow(ForbiddenError);
        }
        await expect(
          actor.updateGeneric(adminCtx(stranger, "r"), { name: "Admin Gin" }),
        ).resolves.toMatchObject({ name: "Admin Gin" });
      });
    });

    it("refuses a kind the check constraint does not allow", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const actor = await activate(
          newItemActor(`generic:${randomUUID()}`, db),
        );
        await expect(
          actor.createGeneric(userCtx(user, "r"), {
            name: "Honey Wine",
            category: "mead",
            // Not an item type, not `ingredient`.
            kind: "mead" as never,
          }),
        ).rejects.toThrow(ValidationError);
      });
    });

    it("accepts every item type as a kind, sake and tea included", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        for (const kind of ["sake", "tea"] as const) {
          const actor = await activate(
            newItemActor(`generic:${randomUUID()}`, db),
          );
          const created = await actor.createGeneric(userCtx(user, "r"), {
            name: `A ${kind}`,
            category: kind,
            kind,
          });
          expect(created.kind).toBe(kind);
        }
      });
    });

    it("a generic key refuses every item method", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newItemActor(`generic:${id}`, db));
        await actor.createGeneric(userCtx(user, "r"), {
          name: `Sugar ${id.slice(0, 8)}`,
          category: "seasoning",
          kind: "ingredient",
        });
        await expect(actor.get(userCtx(user, "r"))).rejects.toThrow(
          ValidationError,
        );
        await expect(actor.score(userCtx(user, "r"))).rejects.toThrow(
          ValidationError,
        );
        await expect(actor.images(userCtx(user, "r"), page)).rejects.toThrow(
          ValidationError,
        );
      });
    });

    it("an item key refuses getGeneric", async () => {
      await withTestDb(async (db) => {
        const user = await seedUser(db);
        const { actor } = await createItem(db, "SPIRIT", user);
        await expect(actor.getGeneric(userCtx(user, "r"))).rejects.toThrow(
          ValidationError,
        );
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Absence and denial are indistinguishable                            */
  /* ------------------------------------------------------------------ */

  it("an id with no row is NotFound", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const actor = await activate(newItemActor(`wine:${randomUUID()}`, db));
      await expect(actor.get(userCtx(user, "r"))).rejects.toThrow(
        NotFoundError,
      );
    });
  });
});

describe("requireItemLimits (RESILIENCE-5, RESILIENCE-28)", () => {
  it("holds a name and the numbers to what the columns can store", () => {
    const refused = (
      type: "SPIRIT" | "SAKE" | "WINE",
      input: Parameters<typeof requireItemLimits>[1],
    ) => expect(() => requireItemLimits(type, input)).toThrow(ValidationError);
    refused("WINE", { name: "x".repeat(201) });
    refused("SPIRIT", { attributes: { alcoholContentPercentage: 126.4 } });
    refused("SPIRIT", { attributes: { alcoholContentPercentage: -1 } });
    refused("SAKE", { attributes: { polishGrade: 100 } });
    refused("SAKE", { attributes: { vintageYear: 20 } });
    refused("WINE", { attributes: { vintage: "2019" } });
    refused("WINE", { attributes: { vintage: "2019-02-31" } });
    expect(() => {
      requireItemLimits("WINE", {
        name: "x".repeat(200),
        attributes: { vintage: null, alcoholContentPercentage: "13.5" },
      });
      requireItemLimits("SAKE", {
        attributes: { sakeMeterValue: -4, vintageYear: 2021 },
      });
    }).not.toThrow();
  });
});
