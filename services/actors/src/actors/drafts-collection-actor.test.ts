/**
 * `DraftsCollectionActor` — SV-B (L6, L30): the viewer's "Needs details"
 * drafts, per cellar and across all of them, and `Item.unconfirmedFields`.
 */
import { randomUUID } from "node:crypto";
import {
  ForbiddenError,
  NotFoundError,
  userCtx,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import {
  DraftsCollectionActor,
  guessedFieldsOf,
} from "./drafts-collection-actor.ts";
import { ItemOnboardingActor } from "./item-onboarding-actor.ts";

const { skip } = await resolveTestDatabase();

const seedCellar = async (db: DbOrTx, createdById: string): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.cellars (id, name, created_by_id, privacy)
    values (${id}::uuid, 'Cellar', ${createdById}::uuid, 'PRIVATE'::permission_type)
  `);
  return id;
};

const seedOnboarding = async (
  db: DbOrTx,
  options: {
    userId: string;
    status: string;
    cellarId?: string | null;
    defaults?: unknown;
    rawDefaults?: string | null;
    confirmedFields?: readonly string[];
    frontLabelImageId?: string | null;
    /** Seconds before now it was created; later rows are smaller. */
    secondsAgo?: number;
  },
): Promise<string> => {
  const id = randomUUID();
  const confirmed = `{${(options.confirmedFields ?? []).join(",")}}`;
  const at = new Date(Date.now() - (options.secondsAgo ?? 0) * 1000);
  await db.execute(sql`
    insert into public.item_onboardings
      (id, user_id, item_type, status, cellar_id, defaults, raw_defaults,
       confirmed_fields, display_name, front_label_image_id, created_at, updated_at)
    values (${id}::uuid, ${options.userId}::uuid, 'WINE', ${options.status},
            ${options.cellarId ?? null}::uuid,
            ${options.defaults === undefined ? null : JSON.stringify(options.defaults)}::jsonb,
            ${options.rawDefaults ?? null},
            ${confirmed}::text[], 'Demo draft',
            ${options.frontLabelImageId ?? null}::uuid,
            ${at.toISOString()}::timestamptz, ${at.toISOString()}::timestamptz)
  `);
  return id;
};

const seedFile = async (db: DbOrTx, uploadedBy: string): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.files (id, key, uploaded_by, verified_at)
    values (${id}::uuid, ${`item-onboarding/${id}`}, ${uploadedBy}::uuid, now())
  `);
  return id;
};

const seedWine = async (
  db: DbOrTx,
  createdById: string,
  onboardingId: string,
): Promise<string> => {
  await db.execute(
    sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
  );
  const id = randomUUID();
  await db.execute(sql`
    insert into public.wines (id, name, created_by_id, vintage, style, item_onboarding_id)
    values (${id}::uuid, 'Demo Wine', ${createdById}::uuid, null, 'RED', ${onboardingId}::uuid)
  `);
  return id;
};

describe("guessedFieldsOf", () => {
  it("reads the fields the label read gave a confidence for", () => {
    expect(
      guessedFieldsOf({
        name: "x",
        fieldConfidence: { name: "sure", vintage: "check", bad: "92%" },
      }),
    ).toEqual(["name", "vintage"]);
    expect(guessedFieldsOf(null)).toEqual([]);
    expect(guessedFieldsOf({ name: "x" })).toEqual([]);
  });
});

describe.skipIf(skip)("DraftsCollectionActor (SV-B)", () => {
  afterAll(closeTestDb);

  it("lists and counts the viewer's NEEDS_DETAILS drafts, per cellar and in all", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const reds = await seedCellar(db, viewer);
      const whites = await seedCellar(db, viewer);
      const a = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        cellarId: reds,
      });
      const b = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        cellarId: whites,
      });
      const c = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
      });
      // Not drafts: another status, and another person's draft at my cellar.
      await seedOnboarding(db, {
        userId: viewer,
        status: "START",
        cellarId: reds,
      });
      await seedOnboarding(db, {
        userId: other,
        status: "NEEDS_DETAILS",
        cellarId: reds,
      });

      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      const all = await actor.needsDetails(ctx, {});
      expect(new Set(all.map((d) => d.id))).toEqual(new Set([a, b, c]));
      expect(all.every((d) => d.status === "NEEDS_DETAILS")).toBe(true);
      expect(await actor.needsDetailsCount(ctx, {})).toBe(3);
      expect(
        (await actor.needsDetails(ctx, { cellarId: reds })).map((d) => d.id),
      ).toEqual([a]);
      expect(await actor.needsDetailsCount(ctx, { cellarId: reds })).toBe(1);
      expect(
        await actor.needsDetailsCount(ctx, { cellarId: whites.toUpperCase() }),
      ).toBe(1);
    });
  });

  it("toFinish: one reason per row, the list and the count agree, and nothing else lists (MC-tofinish)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const cellar = await seedCellar(db, viewer);
      const read = { name: "Demo Wine", fieldConfidence: { name: "sure" } };

      // L25: a saved draft with no stronger reason is UNFINISHED.
      const plain = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        cellarId: cellar,
        secondsAgo: 50,
      });
      // A read that named a kind is still just unfinished.
      const kindKnown = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: read,
        rawDefaults: JSON.stringify({ labelItemType: "WINE" }),
        secondsAgo: 40,
      });
      // L26: a read with no kind is UNKNOWN_KIND.
      const kindUnknown = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: read,
        secondsAgo: 30,
      });
      // An empty read is not a read.
      const emptyRead = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: {},
        secondsAgo: 20,
      });
      // L26: a failed read with its photo, never retried, is FAILED_PHOTO.
      const failedPhoto = await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: await seedFile(db, viewer),
        secondsAgo: 10,
      });
      // ... and one the viewer retried from the same image is not listed.
      const retried = await seedFile(db, viewer);
      await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: retried,
        secondsAgo: 300,
      });
      await seedOnboarding(db, {
        userId: viewer,
        status: "CONFIRMED",
        frontLabelImageId: retried,
        secondsAgo: 200,
      });
      // ... nor an abandoned capture with no photo.
      await seedOnboarding(db, { userId: viewer, status: "FAILED" });
      // MC-whichone (H-44): a read that matched several items is WHICH_ONE —
      // ahead of UNKNOWN_KIND (this read named no kind), since picking one
      // answers the kind too.
      const several = {
        ...read,
        catalogCandidates: [
          { type: "WINE", id: randomUUID(), confidence: 0.9 },
          { type: "WINE", id: randomUUID(), confidence: 0.8 },
        ],
      };
      const whichDraft = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: several,
        secondsAgo: 8,
      });
      // ... and a capture read left at "Which one?" lists with no Finish later.
      const whichRead = await seedOnboarding(db, {
        userId: viewer,
        status: "COMPLETED",
        defaults: several,
        rawDefaults: JSON.stringify({ labelItemType: "WINE" }),
        secondsAgo: 6,
      });
      // One match is the sure path, not a question; an open read never lists.
      await seedOnboarding(db, {
        userId: viewer,
        status: "COMPLETED",
        defaults: {
          ...read,
          catalogCandidates: [
            { type: "WINE", id: randomUUID(), confidence: 1 },
          ],
        },
      });
      // "None of these" (`[]`) leaves the draft to the other reasons.
      const answeredNone = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: { ...read, catalogCandidates: [] },
        rawDefaults: JSON.stringify({ labelItemType: "WINE" }),
        secondsAgo: 4,
      });
      // Not To finish: open, closed or deleted sessions.
      for (const status of ["START", "COMPLETED", "CONFIRMED", "DISCARDED"]) {
        await seedOnboarding(db, { userId: viewer, status, cellarId: cellar });
      }
      // Another person's rows never list, at my cellar or with a photo.
      await seedOnboarding(db, {
        userId: other,
        status: "NEEDS_DETAILS",
        cellarId: cellar,
      });
      await seedOnboarding(db, {
        userId: other,
        status: "FAILED",
        frontLabelImageId: await seedFile(db, other),
      });

      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      const rows = await actor.toFinish(ctx, {});
      expect(rows.map((row) => [row.id, row.reason])).toEqual([
        [answeredNone, "UNFINISHED"],
        [whichRead, "WHICH_ONE"],
        [whichDraft, "WHICH_ONE"],
        [failedPhoto, "FAILED_PHOTO"],
        [emptyRead, "UNFINISHED"],
        [kindUnknown, "UNKNOWN_KIND"],
        [kindKnown, "UNFINISHED"],
        [plain, "UNFINISHED"],
      ]);
      expect(await actor.toFinishCount(ctx, {})).toBe(rows.length);
      // L27: the old names answer the same rows and the same count.
      expect((await actor.needsDetails(ctx, {})).map((row) => row.id)).toEqual(
        rows.map((row) => row.id),
      );
      expect(await actor.needsDetailsCount(ctx, {})).toBe(rows.length);
      // One cellar: the rows aimed at it, and the count agrees.
      const one = await actor.toFinish(ctx, { cellarId: cellar });
      expect(one.map((row) => row.id)).toEqual([plain]);
      expect(await actor.toFinishCount(ctx, { cellarId: cellar })).toBe(1);
    });
  });

  it("a later row of someone else's for the same image does not hide mine (L26)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const image = await seedFile(db, viewer);
      const failed = await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: image,
        secondsAgo: 60,
      });
      await seedOnboarding(db, {
        userId: other,
        status: "CONFIRMED",
        frontLabelImageId: image,
      });
      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      expect((await actor.toFinish(ctx, {})).map((row) => row.id)).toEqual([
        failed,
      ]);
      expect(await actor.toFinishCount(ctx, {})).toBe(1);
    });
  });

  it("resuming a To finish row is its owner's alone: a stranger's write answers NotFound and changes nothing", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const stranger = await seedUser(db);
      const drafts = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      await seedOnboarding(db, { userId: viewer, status: "NEEDS_DETAILS" });
      await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: await seedFile(db, viewer),
      });
      const before = await drafts.toFinish(ctx, {});
      expect(before.length).toBe(2);
      for (const row of before) {
        const onboarding = await activate(
          createActor(ItemOnboardingActor, row.id, db),
        );
        const as = userCtx(stranger, "w");
        for (const call of [
          () => onboarding.get(as),
          () =>
            onboarding.saveDraft(as, {
              fields: {},
              confirmedFields: [],
              vintageAnswer: "UNANSWERED",
            }),
          () => onboarding.confirm(as, { name: "Not yours" }),
          () => onboarding.discardDraft(as),
        ]) {
          await expect(call()).rejects.toBeInstanceOf(NotFoundError);
        }
      }
      const after = await drafts.toFinish(ctx, {});
      expect(after.map((row) => [row.id, row.status, row.updatedAt])).toEqual(
        before.map((row) => [row.id, row.status, row.updatedAt]),
      );
      // ... and the stranger's own list is empty.
      const theirs = await activate(
        createActor(DraftsCollectionActor, stranger, db),
      );
      expect(await theirs.toFinish(userCtx(stranger, "r"), {})).toEqual([]);
    });
  });

  it("lists every draft it counts, past 200 (F-73)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      await db.execute(sql`
        insert into public.item_onboardings
          (id, user_id, item_type, status, display_name)
        select gen_random_uuid(), ${viewer}::uuid, 'WINE', 'NEEDS_DETAILS',
               'Demo draft ' || n
        from generate_series(1, 205) as n
      `);
      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      const count = await actor.needsDetailsCount(ctx, {});
      expect(count).toBe(205);
      expect((await actor.needsDetails(ctx, {})).length).toBe(count);
    });
  });

  it("refuses a caller who is not the viewer it is keyed by, before reading", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      await seedOnboarding(db, { userId: viewer, status: "NEEDS_DETAILS" });
      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      for (const call of [
        () => actor.toFinish(userCtx(other, "r"), {}),
        () => actor.toFinishCount(userCtx(other, "r"), {}),
        () => actor.needsDetails(userCtx(other, "r"), {}),
        () => actor.needsDetailsCount(userCtx(other, "r"), {}),
        () => actor.unconfirmedFields(userCtx(other, "r"), []),
      ]) {
        await expect(call()).rejects.toBeInstanceOf(ForbiddenError);
      }
      expect(actor.queryCount).toBe(0);
    });
  });

  it("unconfirmedFields: guesses the creator never touched, and nothing for anyone else", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const onboarding = await seedOnboarding(db, {
        userId: viewer,
        status: "CONFIRMED",
        defaults: {
          name: "Demo Wine",
          fieldConfidence: { name: "sure", vintage: "check", style: "likely" },
        },
        confirmedFields: ["name"],
      });
      const wine = await seedWine(db, viewer, onboarding);
      const plain = await seedWine(
        db,
        viewer,
        await seedOnboarding(db, { userId: viewer, status: "CONFIRMED" }),
      );

      const mine = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      expect(
        await mine.unconfirmedFields(userCtx(viewer, "r"), [
          { type: "WINE", id: wine },
          { type: "WINE", id: plain },
          { type: "BEER", id: randomUUID() },
        ]),
      ).toEqual([["style", "vintage"], [], []]);

      // Someone else asking about my wine learns nothing.
      const theirs = await activate(
        createActor(DraftsCollectionActor, other, db),
      );
      expect(
        await theirs.unconfirmedFields(userCtx(other, "r"), [
          { type: "WINE", id: wine },
        ]),
      ).toEqual([[]]);
    });
  });

  it("unconfirmedBottleCount: the viewer's bottles, open or sealed, with a guess never checked (F-76)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const mine = await seedCellar(db, viewer);
      const theirs = await seedCellar(db, other);
      const guessed = { fieldConfidence: { name: "sure", country: "check" } };
      const bottle = async (
        cellarId: string,
        wineId: string,
        extra: { open?: boolean; empty?: boolean } = {},
      ) => {
        await db.execute(sql`
          insert into public.cellar_items (cellar_id, created_by, wine_id, open_at, empty_at)
          values (${cellarId}::uuid, ${viewer}::uuid, ${wineId}::uuid,
                  ${extra.open === true ? new Date().toISOString() : null}::timestamptz,
                  ${extra.empty === true ? new Date().toISOString() : null}::timestamptz)
        `);
      };
      // A wine with a guess left: a sealed bottle, an open one, an empty one.
      const open = await seedOnboarding(db, {
        userId: viewer,
        status: "CONFIRMED",
        defaults: guessed,
        confirmedFields: ["name"],
      });
      const unchecked = await seedWine(db, viewer, open);
      await bottle(mine, unchecked);
      await bottle(mine, unchecked, { open: true });
      await bottle(mine, unchecked, { empty: true });
      // Every guess confirmed: nothing to check.
      const done = await seedOnboarding(db, {
        userId: viewer,
        status: "CONFIRMED",
        defaults: guessed,
        confirmedFields: ["name", "country"],
      });
      await bottle(mine, await seedWine(db, viewer, done));
      // Another person's wine in my cellar, and my wine in their cellar.
      const theirsRead = await seedOnboarding(db, {
        userId: other,
        status: "CONFIRMED",
        defaults: guessed,
      });
      await bottle(mine, await seedWine(db, other, theirsRead));
      await bottle(theirs, unchecked);

      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      expect(await actor.unconfirmedBottleCount(userCtx(viewer, "r"))).toBe(2);
      await expect(
        actor.unconfirmedBottleCount(userCtx(other, "r")),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});
