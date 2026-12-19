/**
 * The blurred stand-in a photo shows while it loads — a ThumbHash in
 * `item_image.placeholder`:
 *
 *  - **the encoder** turns real image bytes into a short `th:` value that
 *    decodes back to the photo's colour and shape, and throws on bytes that
 *    are not an image;
 *  - **attaching an image enqueues its placeholder**, in the attach
 *    transaction, whatever the embedding model;
 *  - **`FileActor.placeholder` encodes the stored object** through the
 *    binding, answers `null` (not an error) for bytes it cannot decode, and is
 *    system/admin only;
 *  - **`generatePlaceholder` writes one**, replaces a legacy plaiceholder data
 *    URL, skips a fresh ThumbHash without asking `FileActor`, and skips an
 *    undecodable image; it is system/admin only;
 *  - **the backfill** enqueues exactly the images without a ThumbHash, to the
 *    item that owns each, under a keyset cursor.
 */
import { randomUUID } from "node:crypto";
import type { Ctx, ItemRef } from "@cellar-assistant/contracts";
import {
  ForbiddenError,
  itemActorId,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { outbox } from "@cellar-assistant/db";
import { and, eq, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import sharp from "sharp";
import {
  thumbHashToApproximateAspectRatio,
  thumbHashToAverageRGBA,
} from "thumbhash";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import type { PlaceholderOf } from "../lib/file-placeholder.ts";
import type { VerifyFile } from "../lib/file-verification.ts";
import type { FilesBinding } from "../lib/files-binding.ts";
import {
  encodeImagePlaceholder,
  THUMBHASH_PREFIX,
} from "../lib/image-placeholder.ts";
import { seedItemImage, seedWine } from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  testDelivery,
  withTestDb,
} from "../lib/testing.ts";
import { FileActor } from "./file-actor.ts";
import { ItemActor } from "./item-actor.ts";
import { MaintenanceActor } from "./maintenance-actor.ts";

/** A 400×300 solid-colour JPEG, as a phone upload would arrive. */
const jpeg = (r: number, g: number, b: number): Promise<Uint8Array> =>
  sharp({
    create: { width: 400, height: 300, channels: 3, background: { r, g, b } },
  })
    .jpeg()
    .toBuffer()
    .then((buffer) => new Uint8Array(buffer));

const decodeStored = (stored: string): Uint8Array =>
  new Uint8Array(Buffer.from(stored.slice(THUMBHASH_PREFIX.length), "base64"));

const verified: VerifyFile = async (_ctx, id) => ({
  id,
  verifiedAt: new Date().toISOString(),
});

const noCall: PlaceholderOf = async () => {
  throw new Error("no FileActor.placeholder call expected");
};

const fileActorFor = (db: DbOrTx, fileId: string, bytes: Uint8Array) => {
  const readHead = vi.fn(async () => bytes);
  const binding: FilesBinding = {
    stat: vi.fn(async () => null),
    presignGetPublic: vi.fn(async () => "https://example.test/signed-get"),
    presignGetInternal: vi.fn(async () => "http://minio.example.test/get"),
    readHead,
    setMediaType: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  };
  const actor = new FileActor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(fileId),
    db,
    binding,
  );
  return { actor: activate(actor), readHead };
};

const actorFor = (
  db: DbOrTx,
  ref: ItemRef,
  placeholderOf: PlaceholderOf = noCall,
) =>
  activate(
    new ItemActor(
      new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
      new ActorId(itemActorId(ref)),
      db,
      verified,
      async () => {
        throw new Error("no document embedding in this test");
      },
      async () => {
        throw new Error("no image embedding in this test");
      },
      placeholderOf,
    ),
  );

const placeholderOf = async (db: DbOrTx, imageId: string) =>
  (
    await db.execute<{ placeholder: string | null }>(sql`
      select placeholder from public.item_image where id = ${imageId}::uuid
    `)
  ).rows[0]?.placeholder;

const system = (): Ctx => testDelivery("image-placeholder");

describe("encodeImagePlaceholder", () => {
  it("encodes a photo as a short th: value that keeps its colour and shape", async () => {
    const stored = await encodeImagePlaceholder(await jpeg(200, 40, 40));
    expect(stored.startsWith(THUMBHASH_PREFIX)).toBe(true);
    // The whole point over a plaiceholder data URL: tens of bytes, not hundreds.
    expect(stored.length).toBeLessThan(60);

    const hash = decodeStored(stored);
    const { r, g, b } = thumbHashToAverageRGBA(hash);
    expect(r).toBeGreaterThan(0.6);
    expect(g).toBeLessThan(0.3);
    expect(b).toBeLessThan(0.3);
    // Approximate by design (it is quantised): 4:3 comes back as 1.4.
    const aspect = thumbHashToApproximateAspectRatio(hash);
    expect(aspect).toBeGreaterThan(1.2);
    expect(aspect).toBeLessThan(1.5);
  });

  it("throws on bytes that are not an image", async () => {
    await expect(
      encodeImagePlaceholder(new TextEncoder().encode("<Error/>")),
    ).rejects.toThrow();
  });
});

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("ItemActor — image placeholders", () => {
  afterAll(closeTestDb);

  it("attachImage enqueues the new image's placeholder in the attach transaction", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const fileId = randomUUID();
      await db.execute(sql`
        insert into public.files (id, key, uploaded_by, verified_at)
        values (${fileId}::uuid, ${`item-image/${fileId}`}, ${user}::uuid, now())
      `);

      const image = await (
        await actorFor(db, wine)
      ).attachImage(userCtx(user, "r"), { fileId });
      const rows = await db
        .select({ payload: outbox.payload })
        .from(outbox)
        .where(
          and(
            eq(outbox.targetActor, "ItemActor"),
            eq(outbox.targetId, itemActorId(wine)),
            eq(outbox.method, "generatePlaceholder"),
          ),
        );
      expect(rows).toEqual([{ payload: { imageId: image.id } }]);
    });
  });

  it("generatePlaceholder writes a ThumbHash, replaces a legacy one, and skips a fresh one without a download", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const { imageId, fileId } = await seedItemImage(db, wine, user);
      await db.execute(sql`
        update public.item_image set placeholder = 'png;base64,AAAA'
        where id = ${imageId}::uuid
      `);
      const encoded = await encodeImagePlaceholder(await jpeg(40, 40, 200));
      const asked: string[] = [];
      const loader: PlaceholderOf = async (_ctx, id) => {
        asked.push(id);
        return { placeholder: encoded, reason: "encoded" };
      };

      expect(
        await (
          await actorFor(db, wine, loader)
        ).generatePlaceholder(system(), {
          imageId,
        }),
      ).toMatchObject({ imageId, skipped: false, reason: "legacy replaced" });
      expect(asked).toEqual([fileId]);
      const stored = await placeholderOf(db, imageId);
      expect(stored).toBe(encoded);

      // A redelivery: fresh, so no second download.
      expect(
        await (
          await actorFor(db, wine)
        ).generatePlaceholder(system(), {
          imageId,
        }),
      ).toMatchObject({ skipped: true, reason: "placeholder is fresh" });
    });
  });

  it("generatePlaceholder skips bytes it cannot decode, and an image no longer on the item", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const { imageId } = await seedItemImage(db, wine, user);
      const garbage: PlaceholderOf = async () => ({
        placeholder: null,
        reason: "image could not be decoded: unsupported image format",
      });

      const result = await (
        await actorFor(db, wine, garbage)
      ).generatePlaceholder(system(), { imageId });
      expect(result.skipped).toBe(true);
      expect(result.reason).toMatch(/could not be decoded/);
      expect(await placeholderOf(db, imageId)).toBeNull();

      expect(
        await (
          await actorFor(db, wine)
        ).generatePlaceholder(system(), {
          imageId: randomUUID(),
        }),
      ).toMatchObject({ skipped: true, reason: "image is not on this item" });
    });
  });

  it("FileActor.placeholder encodes the stored object, answers null for bytes it cannot decode, and is system/admin only", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const { fileId } = await seedItemImage(db, wine, user);

      const photo = fileActorFor(db, fileId, await jpeg(40, 200, 40));
      const result = await (await photo.actor).placeholder(system());
      expect(result.placeholder?.startsWith(THUMBHASH_PREFIX)).toBe(true);
      expect(
        thumbHashToAverageRGBA(decodeStored(result.placeholder ?? "")).g,
      ).toBeGreaterThan(0.6);
      expect(photo.readHead).toHaveBeenCalledWith(
        `item-image/${fileId}`,
        expect.any(Number),
      );

      const junk = fileActorFor(
        db,
        fileId,
        new TextEncoder().encode("<Error/>"),
      );
      expect(await (await junk.actor).placeholder(system())).toMatchObject({
        placeholder: null,
        reason: expect.stringMatching(/could not be decoded/),
      });

      await expect(
        (await photo.actor).placeholder(userCtx(user, "r")),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("generatePlaceholder is system/admin only", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const { imageId } = await seedItemImage(db, wine, user);
      await expect(
        (await actorFor(db, wine)).generatePlaceholder(userCtx(user, "r"), {
          imageId,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("the backfill enqueues each image without a ThumbHash to its own item, under a keyset", async () => {
    await withTestDb(async (db) => {
      const user = await seedUser(db);
      const wine = await seedWine(db, user, "Placeholder Wine");
      const missing = await seedItemImage(db, wine, user);
      const legacy = await seedItemImage(db, wine, user);
      const fresh = await seedItemImage(db, wine, user);
      await db.execute(sql`
        update public.item_image set placeholder = 'png;base64,AAAA'
        where id = ${legacy.imageId}::uuid
      `);
      await db.execute(sql`
        update public.item_image set placeholder = 'th:AAAA'
        where id = ${fresh.imageId}::uuid
      `);

      const maintenance = await activate(
        createActor(MaintenanceActor, "singleton", db),
      );
      const SYSTEM = systemCtx("placeholder-backfill-test");
      await expect(
        maintenance.backfillImagePlaceholders(userCtx(user, "r")),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        maintenance.backfillImagePlaceholders(SYSTEM, { after: "nope" }),
      ).rejects.toBeInstanceOf(ValidationError);

      // Walk the whole table one image at a time, as the operator would.
      const scheduled: string[] = [];
      let after: string | null = null;
      for (let page = 0; page < 10_000; page += 1) {
        const result = await maintenance.backfillImagePlaceholders(SYSTEM, {
          limit: 1,
          ...(after === null ? {} : { after }),
        });
        if (result.images === 0) break;
        after = result.nextAfter;
        if (after === null) break;
        scheduled.push(after);
      }
      expect(scheduled).toEqual(
        expect.arrayContaining([missing.imageId, legacy.imageId]),
      );
      expect(scheduled).not.toContain(fresh.imageId);

      const rows = await db
        .select({ targetId: outbox.targetId, payload: outbox.payload })
        .from(outbox)
        .where(eq(outbox.method, "generatePlaceholder"));
      const mine = rows.filter((row) =>
        [missing.imageId, legacy.imageId, fresh.imageId].includes(
          (row.payload as { imageId: string }).imageId,
        ),
      );
      expect(mine).toHaveLength(2);
      for (const row of mine) expect(row.targetId).toBe(itemActorId(wine));
    });
  });
});
