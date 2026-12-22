/**
 * `PlaceActor` and a place under review (X27 / D28): concealment, and the
 * creator's controls — `editUnshared`, `deleteUnshared`, `acceptSuggestion`,
 * `dismissSuggestions`.
 *
 * D28's rule is "creator-only, with no existence oracle". The concealment
 * block is the oracle check in the house shape (`concealment.test.ts` names
 * the pattern): for each method a stranger can reach, a stranger's answer for
 * a real pending place and for an id that names nothing are the *same* error,
 * and the creator (and an admin) are served.
 */
import type { Ctx } from "@cellar-assistant/contracts";
import {
  adminCtx,
  anonymousCtx,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  pageArgs,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  files,
  menuScans,
  outbox,
  placeGooglePhotos,
  places,
  userPlaceInteractions,
} from "@cellar-assistant/db";
import { and, eq } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import {
  type FileReferentsChanged,
  recordingFileReferentsChanged,
} from "../lib/file-verification.ts";
import { seedTierList, seedTierListPlace } from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { PlaceActor } from "./place-actor.ts";

const daprClient = (): DaprClient =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

/**
 * This file's own city (H-56): a test holds its places' geocell locks until it
 * ends, so two files at one spot can deadlock. Keep it over 1 degree from the
 * other place tests'.
 */
const DENVER = { lng: -104.9903, lat: 39.7392 };

let seq = 0;
const fixtureName = (): string => {
  seq += 1;
  return `X27 Unshared ${Date.now().toString(36)}-${seq}`;
};

const placeActor = (
  db: DbOrTx,
  id: string,
  told: FileReferentsChanged = recordingFileReferentsChanged(),
) =>
  activate(
    new PlaceActor(
      daprClient(),
      new ActorId(id),
      db,
      undefined,
      undefined,
      undefined,
      told,
    ),
  );

/** A user place, created the production way (pending, review queued). */
const createPlace = async (
  db: DbOrTx,
  creator: string,
  location = DENVER,
): Promise<string> => {
  const id = crypto.randomUUID();
  await (
    await placeActor(db, id)
  ).create(userCtx(creator, "r-create"), {
    name: fixtureName(),
    categories: ["wine_bar"],
    location,
    createdById: creator,
  });
  return id;
};

/** Force a review outcome directly — this file is not about the review. */
const setStatus = async (
  db: DbOrTx,
  id: string,
  patch: Partial<typeof places.$inferInsert>,
): Promise<void> => {
  await db.update(places).set(patch).where(eq(places.id, id));
};

const reviewRows = (db: DbOrTx, id: string) =>
  db
    .select({ id: outbox.id, payload: outbox.payload })
    .from(outbox)
    .where(
      and(eq(outbox.targetActor, "PlaceReviewActor"), eq(outbox.targetId, id)),
    );

/** The error a call ends in, or null. */
const failure = async (call: () => Promise<unknown>): Promise<unknown> =>
  call().then(
    () => null,
    (error: unknown) => error,
  );

const { skip } = await resolveTestDatabase();
afterAll(closeTestDb);

describe.skipIf(skip)("PlaceActor — places under review (X27)", () => {
  /* ---------------------------------------------------------------------- */
  /* Concealment                                                             */
  /* ---------------------------------------------------------------------- */

  const READS: readonly [
    string,
    (a: PlaceActor, ctx: Ctx) => Promise<unknown>,
  ][] = [
    ["get", (a, ctx) => a.get(ctx)],
    ["enrichment", (a, ctx) => a.enrichment(ctx)],
    ["photos", (a, ctx) => a.photos(ctx)],
    ["menus", (a, ctx) => a.menus(ctx)],
    ["brands", (a, ctx) => a.brands(ctx)],
    ["menuItems", (a, ctx) => a.menuItems(ctx, pageArgs({ first: 5 }))],
    ["recordAccess", (a, ctx) => a.recordAccess(ctx)],
    [
      "linkBrand",
      (a, ctx) =>
        a.linkBrand(ctx, {
          brandId: crypto.randomUUID(),
          relationshipType: "serves",
        }),
    ],
    ["enrichFromGoogle", (a, ctx) => a.enrichFromGoogle(ctx)],
    [
      "editUnshared",
      (a, ctx) =>
        a.editUnshared(ctx, {
          name: fixtureName(),
          categories: ["bar"],
          location: DENVER,
        }),
    ],
    ["deleteUnshared", (a, ctx) => a.deleteUnshared(ctx)],
    [
      "acceptSuggestion",
      (a, ctx) => a.acceptSuggestion(ctx, { category: "bar" }),
    ],
    ["dismissSuggestions", (a, ctx) => a.dismissSuggestions(ctx)],
  ];

  for (const status of ["pending", "rejected"] as const) {
    it.each(READS)(
      `%s: a stranger, a friend-of-nobody and an anonymous caller get the same NotFound for a ${status} place as for an id that names nothing`,
      async (_name, call) => {
        await withTestDb(async (db) => {
          const creator = await seedUser(db);
          const stranger = await seedUser(db);
          const id = await createPlace(db, creator);
          await setStatus(db, id, { reviewStatus: status });
          const absent = crypto.randomUUID();

          for (const ctx of [
            userCtx(stranger, "r-stranger"),
            anonymousCtx("r-anon"),
          ]) {
            const real = await failure(async () =>
              call(await placeActor(db, id), ctx),
            );
            const none = await failure(async () =>
              call(await placeActor(db, absent), ctx),
            );
            expect(real).toBeInstanceOf(NotFoundError);
            expect(none).toBeInstanceOf(NotFoundError);
            expect(String((real as Error).message).replace(id, "<id>")).toBe(
              String((none as Error).message).replace(absent, "<id>"),
            );
          }
        });
      },
    );
  }

  it("the creator and an admin see a pending place; the creator sees its review fields", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const admin = await seedUser(db);
      const id = await createPlace(db, creator);
      const mine = await (await placeActor(db, id)).get(userCtx(creator, "r"));
      expect(mine.reviewStatus).toBe("pending");
      const repaired = await (
        await placeActor(db, id)
      ).get(adminCtx(admin, "r-admin"));
      expect(repaired.id).toBe(id);
    });
  });

  it("an approved place is catalog data again — and its suggestions stay the creator's", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const stranger = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, {
        reviewStatus: "approved",
        suggestedCategories: ["cocktail_bar"],
        suggestedDescription: "A suggestion.",
      });
      const theirs = await (
        await placeActor(db, id)
      ).get(userCtx(stranger, "r"));
      expect(theirs.reviewStatus).toBe("approved");
      expect(theirs.suggestedCategories).toEqual([]);
      expect(theirs.suggestedDescription).toBeNull();
      const mine = await (await placeActor(db, id)).get(userCtx(creator, "r"));
      expect(mine.suggestedCategories).toEqual(["cocktail_bar"]);
    });
  });

  it("the creator's controls on an *approved* place: a stranger is told Forbidden, not NotFound — its existence is no secret", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const stranger = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, { reviewStatus: "approved" });
      await expect(
        (await placeActor(db, id)).dismissSuggestions(userCtx(stranger, "r")),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  /* ---------------------------------------------------------------------- */
  /* editUnshared                                                            */
  /* ---------------------------------------------------------------------- */

  it("edit: a rejected place goes back to pending, its verdict and suggestions cleared, with a fresh review queued", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, {
        reviewStatus: "rejected",
        rejectionReason: "Couldn't confirm this is a venue.",
        suggestedCategories: ["bar"],
        suggestedDescription: "Old suggestion.",
        reviewedAt: new Date(),
        confidence: "0.20",
      });
      const before = await reviewRows(db, id);

      const name = fixtureName();
      const edited = await (
        await placeActor(db, id)
      ).editUnshared(userCtx(creator, "r-edit"), {
        name,
        categories: ["cocktail_bar"],
        location: DENVER,
        streetAddress: "1 Market St",
        website: "example.com",
      });
      expect(edited).toMatchObject({
        name,
        categories: ["cocktail_bar"],
        streetAddress: "1 Market St",
        website: "https://example.com/",
        reviewStatus: "pending",
        rejectionReason: null,
        suggestedCategories: [],
        suggestedDescription: null,
        reviewedAt: null,
        confidence: 0.5,
      });

      const after = await reviewRows(db, id);
      expect(after).toHaveLength(before.length + 1);
      const [row] = await db
        .select({ requested: places.reviewRequestedAt })
        .from(places)
        .where(eq(places.id, id));
      expect(
        after.map((r) => (r.payload as { submittedAt: string }).submittedAt),
      ).toContain(row?.requested?.toISOString());
    });
  });

  it("edit: an approved place is shared and not editable here; the creator's input is validated like a creation's", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const ctx = userCtx(creator, "r");
      const id = await createPlace(db, creator);
      await expect(
        (await placeActor(db, id)).editUnshared(ctx, {
          name: "x",
          categories: ["bar"],
          location: DENVER,
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        (await placeActor(db, id)).editUnshared(ctx, {
          name: fixtureName(),
          categories: [],
          location: DENVER,
        }),
      ).rejects.toBeInstanceOf(ValidationError);

      await setStatus(db, id, { reviewStatus: "approved" });
      await expect(
        (await placeActor(db, id)).editUnshared(ctx, {
          name: fixtureName(),
          categories: ["bar"],
          location: DENVER,
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("create and edit refuse a point outside the place's stated country (place-country.ts)", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const ctx = userCtx(creator, "r");
      // Erie, PA, with latitude and longitude swapped: a point in Antarctica.
      const swapped = { lng: 42.128226, lat: -80.105079 };
      const refused = crypto.randomUUID();
      await expect(
        (await placeActor(db, refused)).create(userCtx(creator, "r-c"), {
          name: fixtureName(),
          categories: ["wine_bar"],
          location: swapped,
          countryCode: "us",
          createdById: creator,
        }),
      ).rejects.toThrow(/in Antarctica, not US/);
      expect(
        await db.select().from(places).where(eq(places.id, refused)),
      ).toEqual([]);

      const id = await createPlace(db, creator);
      await expect(
        (await placeActor(db, id)).editUnshared(ctx, {
          name: fixtureName(),
          categories: ["bar"],
          location: { lng: 76.898213, lat: 40.315403 },
          countryCode: "US",
        }),
      ).rejects.toThrow(/outside US/);

      // The same point with no stated country, or the right one, is fine.
      const edited = await (
        await placeActor(db, id)
      ).editUnshared(ctx, {
        name: fixtureName(),
        categories: ["bar"],
        location: { lng: -76.898213, lat: 40.315403 },
        countryCode: "US",
      });
      expect(edited.countryCode).toBe("US");
    });
  });

  it("edit: moving onto one of the creator's own places is a duplicate; onto a stranger's pending place it is not", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const stranger = await seedUser(db);
      const elsewhere = {
        lng: DENVER.lng + 0.05,
        lat: DENVER.lat,
      };
      const mine = await createPlace(db, creator, elsewhere);
      const [mineRow] = await db
        .select({ name: places.name })
        .from(places)
        .where(eq(places.id, mine));
      const theirs = await createPlace(db, stranger, DENVER);
      const [theirRow] = await db
        .select({ name: places.name })
        .from(places)
        .where(eq(places.id, theirs));

      const moving = await createPlace(db, creator, {
        lng: DENVER.lng + 0.1,
        lat: DENVER.lat,
      });
      await expect(
        (await placeActor(db, moving)).editUnshared(userCtx(creator, "r1"), {
          name: mineRow?.name ?? "",
          categories: ["bar"],
          location: elsewhere,
        }),
      ).rejects.toThrow(new RegExp(`it is place ${mine}`));

      const edited = await (
        await placeActor(db, moving)
      ).editUnshared(userCtx(creator, "r2"), {
        name: theirRow?.name ?? "",
        categories: ["bar"],
        location: DENVER,
      });
      expect(edited.reviewStatus).toBe("pending");
    });
  });

  /* ---------------------------------------------------------------------- */
  /* deleteUnshared                                                          */
  /* ---------------------------------------------------------------------- */

  it("C2: delete tells FileActor about every photo file the cascade took, after it commits", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, { reviewStatus: "rejected" });
      const fileIds: string[] = [];
      for (const [index, name] of ["p0", "p1"].entries()) {
        const [file] = await db
          .insert(files)
          .values({ key: `place-photo/${crypto.randomUUID()}` })
          .returning({ id: files.id });
        if (file === undefined) throw new Error("no file row");
        fileIds.push(file.id);
        await db.insert(placeGooglePhotos).values({
          placeId: id,
          googlePhotoName: `places/x/photos/${name}`,
          storageFileId: file.id,
          attributions: [],
          displayOrder: index,
        });
      }
      const told = recordingFileReferentsChanged();
      const actor = await placeActor(db, id, told);

      // A refused delete commits nothing, so it tells nobody.
      const stranger = await seedUser(db);
      await expect(
        actor.deleteUnshared(userCtx(stranger, "r")),
      ).rejects.toThrow();
      expect(told.calls).toEqual([]);

      await actor.deleteUnshared(userCtx(creator, "r"));
      expect([...told.calls].sort()).toEqual([...fileIds].sort());
      expect(
        await db
          .select()
          .from(placeGooglePhotos)
          .where(eq(placeGooglePhotos.placeId, id)),
      ).toEqual([]);
    });
  });

  it("F-5: delete tells every photo file though one telling fails, throws once, and queues each revoke", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, { reviewStatus: "rejected" });
      const fileIds: string[] = [];
      for (const [index, name] of ["p0", "p1"].entries()) {
        const [file] = await db
          .insert(files)
          .values({ key: `place-photo/${crypto.randomUUID()}` })
          .returning({ id: files.id });
        if (file === undefined) throw new Error("no file row");
        fileIds.push(file.id);
        await db.insert(placeGooglePhotos).values({
          placeId: id,
          googlePhotoName: `places/x/photos/${name}`,
          storageFileId: file.id,
          attributions: [],
          displayOrder: index,
        });
      }
      const told: string[] = [];
      const failFirst: FileReferentsChanged = async (_ctx, fileId) => {
        told.push(fileId);
        if (told.length === 1) throw new Error("FileActor unreachable");
      };
      const actor = await placeActor(db, id, failFirst);

      await expect(actor.deleteUnshared(userCtx(creator, "r"))).rejects.toThrow(
        "FileActor unreachable",
      );
      expect([...told].sort()).toEqual([...fileIds].sort());
      expect(await db.select().from(places).where(eq(places.id, id))).toEqual(
        [],
      );
      const queued = await db
        .select({ targetId: outbox.targetId })
        .from(outbox)
        .where(
          and(
            eq(outbox.targetActor, "FileActor"),
            eq(outbox.method, "referentsChanged"),
          ),
        );
      expect(queued.map((row) => row.targetId).sort()).toEqual(
        [...fileIds].sort(),
      );
    });
  });

  it("delete: the creator deletes their rejected place, and their own saved row goes with it", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, { reviewStatus: "rejected" });
      await db
        .insert(userPlaceInteractions)
        .values({ userId: creator, placeId: id, wantToVisit: true });

      const actor = await placeActor(db, id);
      expect(await actor.deleteUnshared(userCtx(creator, "r"))).toEqual({
        placeId: id,
      });
      expect(await db.select().from(places).where(eq(places.id, id))).toEqual(
        [],
      );
      expect(
        await db
          .select()
          .from(userPlaceInteractions)
          .where(eq(userPlaceInteractions.placeId, id)),
      ).toEqual([]);
      // The activation forgets it too.
      await expect(actor.get(userCtx(creator, "r2"))).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });
  });

  it("delete: a shared place cannot be deleted; nor one a tier list or a menu scan still points at", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const ctx = userCtx(creator, "r");

      const shared = await createPlace(db, creator);
      await setStatus(db, shared, { reviewStatus: "approved" });
      await expect(
        (await placeActor(db, shared)).deleteUnshared(ctx),
      ).rejects.toBeInstanceOf(ConflictError);

      const listed = await createPlace(db, creator, {
        lng: DENVER.lng + 0.05,
        lat: DENVER.lat,
      });
      const tierListId = await seedTierList(db, {
        createdById: creator,
        privacy: "PRIVATE",
      });
      await seedTierListPlace(db, tierListId, listed);
      await expect(
        (await placeActor(db, listed)).deleteUnshared(ctx),
      ).rejects.toThrow(/tier lists/);

      const scanned = await createPlace(db, creator, {
        lng: DENVER.lng + 0.1,
        lat: DENVER.lat,
      });
      const fileId = crypto.randomUUID();
      await db.insert(files).values({
        id: fileId,
        bucket: "cellar-files",
        key: `menu-scan/${fileId}`,
        uploadedBy: creator,
      });
      await db.insert(menuScans).values({
        userId: creator,
        placeId: scanned,
        originalImageId: fileId,
      });
      await expect(
        (await placeActor(db, scanned)).deleteUnshared(ctx),
      ).rejects.toThrow(/menu scan/);
    });
  });

  /* ---------------------------------------------------------------------- */
  /* Suggestions                                                             */
  /* ---------------------------------------------------------------------- */

  it("accepting a suggested category adds it and uses it up; one that was not offered is refused", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, {
        reviewStatus: "approved",
        suggestedCategories: ["cocktail_bar", "restaurant"],
      });
      const ctx = userCtx(creator, "r");

      const after = await (
        await placeActor(db, id)
      ).acceptSuggestion(ctx, {
        category: "cocktail_bar",
      });
      expect(after.categories).toEqual(["wine_bar", "cocktail_bar"]);
      expect(after.suggestedCategories).toEqual(["restaurant"]);

      await expect(
        (await placeActor(db, id)).acceptSuggestion(ctx, {
          category: "brewery",
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it("accepting the suggested description fills an empty one — and never overwrites the creator's words", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const ctx = userCtx(creator, "r");
      const empty = await createPlace(db, creator);
      await setStatus(db, empty, {
        reviewStatus: "approved",
        suggestedDescription: "A snug natural-wine bar.",
      });
      const filled = await (
        await placeActor(db, empty)
      ).acceptSuggestion(ctx, {
        description: true,
      });
      expect(filled.description).toBe("A snug natural-wine bar.");
      expect(filled.suggestedDescription).toBeNull();

      const own = await createPlace(db, creator, {
        lng: DENVER.lng + 0.05,
        lat: DENVER.lat,
      });
      await setStatus(db, own, {
        description: "Ours.",
        suggestedDescription: "Theirs.",
      });
      const kept = await (
        await placeActor(db, own)
      ).acceptSuggestion(ctx, {
        description: true,
      });
      expect(kept.description).toBe("Ours.");

      await expect(
        (await placeActor(db, own)).acceptSuggestion(ctx, {
          description: true,
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it("dismissing clears every remaining suggestion, and is idempotent", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const id = await createPlace(db, creator);
      await setStatus(db, id, {
        suggestedCategories: ["bar"],
        suggestedDescription: "x",
      });
      const ctx = userCtx(creator, "r");
      for (const _ of [0, 1]) {
        const after = await (await placeActor(db, id)).dismissSuggestions(ctx);
        expect(after.suggestedCategories).toEqual([]);
        expect(after.suggestedDescription).toBeNull();
      }
    });
  });

  /* ---------------------------------------------------------------------- */
  /* Creation                                                                */
  /* ---------------------------------------------------------------------- */

  it("create: a replay converges only on the same creator's row — anyone else's id is refused", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const other = await seedUser(db);
      const id = await createPlace(db, creator);
      const again = await (
        await placeActor(db, id)
      ).create(userCtx(creator, "r"), {
        name: fixtureName(),
        categories: ["bar"],
        location: DENVER,
        createdById: creator,
      });
      expect(again.id).toBe(id);
      await expect(
        (await placeActor(db, id)).create(userCtx(other, "r"), {
          name: fixtureName(),
          categories: ["bar"],
          location: DENVER,
          createdById: other,
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("system-only methods check the caller before the row: a user is Forbidden whether or not the place exists", async () => {
    await withTestDb(async (db) => {
      const creator = await seedUser(db);
      const stranger = await seedUser(db);
      const id = await createPlace(db, creator);
      for (const target of [id, crypto.randomUUID()]) {
        await expect(
          (await placeActor(db, target)).refreshFromSource(
            userCtx(stranger, "r"),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          (await placeActor(db, target)).applyReview(userCtx(stranger, "r"), {
            submittedAt: new Date().toISOString(),
            review: { approved: true, confidenceAdjustment: 0, flags: [] },
          }),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      // The delivery itself is fine with a missing place.
      expect(
        await (
          await placeActor(db, crypto.randomUUID())
        ).applyReview(systemCtx("outbox:x"), {
          submittedAt: new Date().toISOString(),
          review: { approved: true, confidenceAdjustment: 0, flags: [] },
        }),
      ).toMatchObject({ status: "skipped", reason: "gone" });
    });
  });
});
