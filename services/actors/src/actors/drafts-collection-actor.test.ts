/**
 * `DraftsCollectionActor` — SV-B (L6, L30): the viewer's "Needs details"
 * drafts, per cellar and across all of them, and `Item.unconfirmedFields`.
 */
import { randomUUID } from "node:crypto";
import {
  ForbiddenError,
  NotFoundError,
  readDefaultsOf,
  userCtx,
} from "@cellar-assistant/contracts";
import { itemOnboardings } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import { seedPlace } from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import {
  catalogDrinksOf,
  DraftsCollectionActor,
  guessedFieldsOf,
  toFinishDrafts,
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
      // One match by name closeness alone (the duplicate check never ran) is
      // no "Is this it?" (FR-2): an open read that never lists.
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
      // FR-3 (F-1): one the duplicate check is sure of is "Is this it?", and
      // lists as WHICH_ONE so the bottle is not lost when the camera closes.
      const isThisIt = await seedOnboarding(db, {
        userId: viewer,
        status: "COMPLETED",
        defaults: {
          ...read,
          duplicateChecked: true,
          catalogCandidates: [
            { type: "WINE", id: randomUUID(), confidence: 0.92 },
          ],
        },
        rawDefaults: JSON.stringify({ labelItemType: "WINE" }),
        secondsAgo: 5,
      });
      // ... but not one it checked and is unsure of, nor a malformed one.
      for (const confidence of [0.85, "0.95"]) {
        await seedOnboarding(db, {
          userId: viewer,
          status: "COMPLETED",
          defaults: {
            ...read,
            duplicateChecked: true,
            catalogCandidates: [{ type: "WINE", id: randomUUID(), confidence }],
          },
        });
      }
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
        [isThisIt, "WHICH_ONE"],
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

  it("R-305: a failed read leaves once any session of its photo is filed, and is back with its Undo", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const image = await seedFile(db, viewer);
      const older = await seedOnboarding(db, {
        userId: viewer,
        status: "COMPLETED",
        frontLabelImageId: image,
        secondsAgo: 120,
      });
      const failed = await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: image,
        secondsAgo: 60,
      });
      const ctx = userCtx(viewer, "r");
      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const listed = async () => {
        const rows = await actor.toFinish(ctx, {});
        expect(await actor.toFinishCount(ctx, {})).toBe(rows.length);
        return rows.map((row) => row.id);
      };
      expect(await listed()).toEqual([failed]);
      const session = await activate(
        createActor(ItemOnboardingActor, older, db),
      );
      await session.closeAsMatched(ctx, {});
      expect(await listed()).toEqual([]);
      await session.reopenDraft(ctx);
      // R-315: one bottle, one entry, whichever way its draft came back.
      expect(await listed()).toEqual([older]);
      await session.discardDraft(ctx);
      expect(await listed()).toEqual([failed]);
    });
  });

  it("R-315: a failed back label's read stays out of To finish while its bottles' draft waits, and is back once that is deleted", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const stranger = await seedUser(db);
      const image = await seedFile(db, viewer);
      // The front's read failed first, then the back label's.
      const front = await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: image,
        secondsAgo: 120,
      });
      const back = await seedOnboarding(db, {
        userId: viewer,
        status: "FAILED",
        frontLabelImageId: image,
        secondsAgo: 60,
      });
      const ctx = userCtx(viewer, "r");
      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const listed = async () => {
        const rows = await actor.toFinish(ctx, {});
        expect(await actor.toFinishCount(ctx, {})).toBe(rows.length);
        return rows.map((row) => [row.id, row.status]);
      };
      expect(await listed()).toEqual([[back, "FAILED"]]);
      const session = await activate(
        createActor(ItemOnboardingActor, front, db),
      );
      const typed = {
        fields: { name: "Typed by hand" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED" as const,
        quantity: 2,
      };
      await expect(
        session.saveDraft(userCtx(stranger, "w"), typed),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await listed()).toEqual([[back, "FAILED"]]);
      await session.saveDraft(ctx, typed);
      expect(await listed()).toEqual([[front, "NEEDS_DETAILS"]]);
      await session.discardDraft(ctx);
      expect(await listed()).toEqual([[back, "FAILED"]]);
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

  it("toFinishMenuMatches: the viewer's own scans with pending matches, and toFinishCount counts them (L73, F-1)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const cellar = await seedCellar(db, viewer);
      const placeId = await seedPlace(db, { name: "Demo Bar", lng: 0, lat: 0 });
      const wine = await seedWine(
        db,
        viewer,
        await seedOnboarding(db, { userId: viewer, status: "CONFIRMED" }),
      );
      const scan = async (userId: string, place: string | null) => {
        const file = await seedFile(db, userId);
        const { rows } = await db.execute<{ id: string }>(sql`
          insert into public.menu_scans
            (user_id, original_image_id, place_id, processing_status)
          values (${userId}::uuid, ${file}::uuid, ${place}::uuid, 'completed')
          returning id
        `);
        return rows[0]?.id ?? "";
      };
      const suggest = async (
        scanId: string,
        acted: { accepted?: boolean; rejected?: boolean } = {},
        secondsAgo = 0,
      ) => {
        const item = await db.execute<{ id: string }>(sql`
          insert into public.place_menu_items
            (place_id, menu_scan_id, menu_item_name, detected_item_type)
          values (${placeId}::uuid, ${scanId}::uuid, 'Demo line', 'wine')
          returning id
        `);
        await db.execute(sql`
          insert into public.item_match_suggestions
            (place_menu_item_id, suggested_wine_id, confidence_score,
             accepted, rejected, created_at)
          values (${item.rows[0]?.id}::uuid, ${wine}::uuid, 0.7,
                  ${acted.accepted ?? null}::boolean,
                  ${acted.rejected ?? null}::boolean,
                  now() - make_interval(secs => ${secondsAgo}))
        `);
      };
      // Two pending at a place, one acted on; an older scan with one pending.
      const atBar = await scan(viewer, placeId);
      await suggest(atBar, {}, 30);
      await suggest(atBar, {}, 20);
      await suggest(atBar, { accepted: true }, 10);
      const older = await scan(viewer, null);
      await suggest(older, {}, 100);
      // Every suggestion answered: nothing to finish.
      const done = await scan(viewer, placeId);
      await suggest(done, { accepted: true });
      await suggest(done, { rejected: true });
      // Another person's scan never lists, at the same place.
      await suggest(await scan(other, placeId));
      // One draft beside them.
      await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        cellarId: cellar,
      });

      const actor = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      const rows = await actor.toFinishMenuMatches(ctx);
      expect(
        rows.map((row) => [
          row.menuScanId,
          row.placeId,
          row.placeName,
          row.count,
        ]),
      ).toEqual([
        [atBar, placeId, "Demo Bar", 2],
        [older, null, null, 1],
      ]);
      expect(Number.isNaN(Date.parse(rows[0]?.latestAt ?? ""))).toBe(false);
      // One draft and two scans; one cellar's count is its drafts alone.
      expect(await actor.toFinishCount(ctx, {})).toBe(3);
      expect(await actor.toFinishCount(ctx, { cellarId: cellar })).toBe(1);
      // The deprecated count agrees with its own list (drafts only).
      expect(await actor.needsDetailsCount(ctx, {})).toBe(1);
      // The other person sees their own scan alone, and can't read mine.
      const theirs = await activate(
        createActor(DraftsCollectionActor, other, db),
      );
      expect(
        (await theirs.toFinishMenuMatches(userCtx(other, "r"))).length,
      ).toBe(1);
      await expect(
        actor.toFinishMenuMatches(userCtx(other, "r")),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("a chosen kind ends UNKNOWN_KIND: saveDraft records it and the reason reads it (C-1, F-2)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const read = { name: "Demo Wine", fieldConfidence: { name: "sure" } };
      const id = await seedOnboarding(db, {
        userId: viewer,
        status: "NEEDS_DETAILS",
        defaults: read,
      });
      const drafts = await activate(
        createActor(DraftsCollectionActor, viewer, db),
      );
      const ctx = userCtx(viewer, "r");
      const reasonOf = async () =>
        (await drafts.toFinish(ctx, {})).find((row) => row.id === id)?.reason;
      expect(await reasonOf()).toBe("UNKNOWN_KIND");
      const onboarding = await activate(
        createActor(ItemOnboardingActor, id, db),
      );
      // Saving without a kind leaves the question open.
      await onboarding.saveDraft(userCtx(viewer, "w"), {
        fields: { name: "Demo Wine" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
      });
      expect(await reasonOf()).toBe("UNKNOWN_KIND");
      const saved = await onboarding.saveDraft(userCtx(viewer, "w"), {
        fields: { name: "Demo Wine" },
        confirmedFields: [],
        vintageAnswer: "UNANSWERED",
        itemType: "BEER",
      });
      expect(saved.itemType).toBe("BEER");
      expect(await reasonOf()).toBe("UNFINISHED");
      // The read the form sees is still the model's own, without the choice.
      expect(JSON.parse(readDefaultsOf(saved.defaults) ?? "{}")).toEqual(read);
    });
  });
});

describe.skipIf(skip)("what the drafts need (qa2 PR 2)", () => {
  afterAll(closeTestDb);

  /** A typed red wine of 2019 aimed at `cellarId`: ready. */
  const seedDraft = async (
    db: DbOrTx,
    userId: string,
    cellarId: string | null,
    over: Partial<typeof itemOnboardings.$inferInsert> & {
      name?: string;
      vintage?: string;
    } = {},
  ): Promise<string> => {
    const { name = "Hillside", vintage = "2019-01-01", ...rest } = over;
    const id = randomUUID();
    await db.insert(itemOnboardings).values({
      id,
      userId,
      cellarId,
      itemType: "WINE",
      status: "NEEDS_DETAILS",
      vintageAnswer: "VINTAGE",
      displayName: name,
      draftFields: { name, attributes: { style: "RED", vintage } },
      ...rest,
    });
    return id;
  };

  const seedCatalogWine = async (
    db: DbOrTx,
    createdById: string,
    name: string,
    vintage: string | null,
    maker?: string,
  ): Promise<string> => {
    await db.execute(
      sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
    );
    const from = await seedOnboarding(db, {
      userId: createdById,
      status: "CONFIRMED",
    });
    const id = randomUUID();
    await db.execute(sql`
      insert into public.wines
        (id, name, created_by_id, vintage, style, item_onboarding_id)
      values (${id}::uuid, ${name}, ${createdById}::uuid, ${vintage}::date,
              'RED', ${from}::uuid)
    `);
    if (maker !== undefined) {
      const brand = randomUUID();
      await db.execute(sql`
        insert into public.brands (id, name) values (${brand}::uuid, ${maker})
      `);
      await db.execute(sql`
        insert into public.item_brands (wine_id, brand_id, is_primary)
        values (${id}::uuid, ${brand}::uuid, true)
      `);
    }
    return id;
  };

  const actorFor = async (db: DbOrTx, viewer: string) =>
    await activate(createActor(DraftsCollectionActor, viewer, db));

  it("counts what is ready, where it goes and what the rest need", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const other = await seedUser(db);
      const home = await seedCellar(db, viewer);
      const lake = await seedCellar(db, viewer);
      const photo = await seedFile(db, viewer);
      const small = await seedDraft(db, viewer, lake, { quantity: 2 });
      const big = await seedDraft(db, viewer, home, {
        name: "Ridge",
        quantity: 6,
      });
      const loose = await seedDraft(db, viewer, null, {
        name: "Loose",
        noCellar: true,
        quantity: 4,
      });
      const noCellar = await seedDraft(db, viewer, null);
      const noYear = await seedDraft(db, viewer, home, {
        vintageAnswer: "UNANSWERED",
      });
      const failed = await seedDraft(db, viewer, home, {
        status: "FAILED",
        frontLabelImageId: photo,
        draftFields: null,
      });
      await seedDraft(db, other, await seedCellar(db, other));

      const actor = await actorFor(db, viewer);
      const ctx = userCtx(viewer, "r");
      const summary = await actor.toFinishSummary(ctx);
      expect(summary).toEqual({
        total: 6,
        readyDrinks: 3,
        // The one in no cellar adds a drink and no bottle (D7).
        readyBottles: 8,
        newDrinks: 3,
        cellars: [
          { cellarId: home, bottles: 6 },
          { cellarId: lake, bottles: 2 },
        ],
        needs: [
          { need: "PHOTO", count: 1 },
          { need: "NO_YEAR", count: 1 },
          { need: "NO_CELLAR", count: 1 },
        ],
      });
      expect(
        summary.readyDrinks +
          summary.needs.reduce((sum, { count }) => sum + count, 0),
      ).toBe(summary.total);

      const listed = async (args: Parameters<typeof actor.toFinish>[1]) =>
        (await actor.toFinish(ctx, args)).map(({ id }) => id).sort();
      expect(await listed({ ready: true })).toEqual([small, big, loose].sort());
      expect(await listed({ ready: false })).toEqual(
        [noCellar, noYear, failed].sort(),
      );
      expect(await listed({ needs: ["NO_YEAR", "PHOTO"] })).toEqual(
        [noYear, failed].sort(),
      );
      expect(await listed({ needs: ["NO_YEAR"], ready: true })).toEqual([]);
      expect(await listed({ needs: [] })).toEqual([]);
      expect(await listed({ ready: true, cellarId: home })).toEqual([big]);
      expect(await listed({})).toHaveLength(6);
    });
  });

  it("nobody else's drafts are counted, and nobody else may ask", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const stranger = await seedUser(db);
      await seedDraft(db, viewer, await seedCellar(db, viewer));
      const theirs = await actorFor(db, stranger);
      expect(await theirs.toFinishSummary(userCtx(stranger, "r"))).toEqual({
        total: 0,
        readyDrinks: 0,
        readyBottles: 0,
        newDrinks: 0,
        cellars: [],
        needs: [],
      });
      const own = await actorFor(db, viewer);
      await expect(own.toFinishSummary(userCtx(stranger, "r"))).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  it("a draft for a cellar its owner was removed from needs a cellar", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const host = await seedUser(db);
      const shared = await seedCellar(db, host);
      await db.execute(sql`
        insert into public.cellar_owners (cellar_id, user_id)
        values (${shared}::uuid, ${viewer}::uuid)
      `);
      await seedDraft(db, viewer, shared);
      const actor = await actorFor(db, viewer);
      const ctx = userCtx(viewer, "r");
      expect((await actor.toFinishSummary(ctx)).readyBottles).toBe(1);

      await db.execute(
        sql`delete from public.cellar_owners where cellar_id = ${shared}::uuid`,
      );
      expect(await actor.toFinishSummary(ctx)).toMatchObject({
        total: 1,
        readyDrinks: 0,
        readyBottles: 0,
        needs: [{ need: "NO_CELLAR", count: 1 }],
      });
      // The row still says where it was going, as it did before.
      expect(await actor.toFinish(ctx, { needs: ["NO_CELLAR"] })).toMatchObject(
        [{ cellarId: shared, need: "NO_CELLAR" }],
      );
    });
  });

  it("a drink the catalog has, or an earlier draft makes, is not new (D9)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const home = await seedCellar(db, viewer);
      const NV = {
        vintageAnswer: "NON_VINTAGE",
        draftFields: { name: "House Brut", attributes: { style: "RED" } },
      } as const;
      const known = await seedCatalogWine(
        db,
        viewer,
        "Chateau  Demo",
        "2019-01-01",
      );
      await seedCatalogWine(db, viewer, "Chateau Demo", "2018-01-01");
      await seedCatalogWine(db, viewer, "Chateau Demo Reserve", "2019-01-01");
      const brut = await seedCatalogWine(db, viewer, "House Brut", null);
      await seedCatalogWine(db, viewer, "Twice", "2019-01-01");
      await seedCatalogWine(db, viewer, "Twice", "2019-01-01");

      const same = await seedDraft(db, viewer, home, { name: "château demo" });
      const noYear = await seedDraft(db, viewer, home, NV);
      // New: another year, two drafts of one drink, and a name held twice.
      await seedDraft(db, viewer, home, {
        name: "Chateau Demo",
        vintage: "2020-01-01",
      });
      await seedDraft(db, viewer, home, { name: "Both" });
      await seedDraft(db, viewer, home, { name: "BOTH " });
      await seedDraft(db, viewer, home, { name: "Twice" });

      expect(
        [
          ...(await catalogDrinksOf(db, await toFinishDrafts(db, viewer))),
        ].sort(),
      ).toEqual(
        [
          [same, { type: "WINE", id: known }],
          [noYear, { type: "WINE", id: brut }],
        ].sort(),
      );
      const actor = await actorFor(db, viewer);
      expect(await actor.toFinishSummary(userCtx(viewer, "r"))).toMatchObject({
        readyDrinks: 6,
        readyBottles: 6,
        newDrinks: 3,
      });
    });
  });

  /** A ready draft of "Reserve" 2019, its maker and its answer given. */
  const reserve = (brandName: string | null, noneOfThese = false) => ({
    name: "Reserve",
    draftFields: {
      name: "Reserve",
      brandName,
      attributes: { style: "RED", vintage: "2019-01-01" },
    },
    ...(noneOfThese ? { defaults: { catalogCandidates: [] } } : {}),
    // The read that answer was given to named its kind.
    ...(noneOfThese ? { rawDefaults: '{"labelItemType":"WINE"}' } : {}),
  });

  it.each([
    ["two makers", ["Demo Estate", "Other Estate"], 2],
    ["the same maker twice", ["Château Demo", "chateau  demo"], 1],
    ["one maker spelled two ways", ["Bodega Demo", "Bodegas Démo"], 1],
    ["a word for a maker twice", ["Bodega", "Bodega"], 2],
    ["one maker missing", ["Demo Estate", null], 2],
    ["both unnamed", [null, null], 1],
  ] as const)("LB20: one name and year, %s", async (_case, makers, drinks) => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const home = await seedCellar(db, viewer);
      for (const maker of makers) {
        await seedDraft(db, viewer, home, reserve(maker));
      }
      const actor = await actorFor(db, viewer);
      expect(await actor.toFinishSummary(userCtx(viewer, "r"))).toMatchObject({
        readyDrinks: 2,
        newDrinks: drinks,
      });
    });
  });

  it("LB20: a catalog drink counts only when its maker agrees", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const home = await seedCellar(db, viewer);
      const theirs = `Demo ${randomUUID()}`;
      const held = await seedCatalogWine(
        db,
        viewer,
        "Reserve",
        "2019-01-01",
        theirs,
      );
      const same = await seedDraft(
        db,
        viewer,
        home,
        reserve(`Bodegas ${theirs.toUpperCase()}`),
      );
      await seedDraft(db, viewer, home, reserve("Other Estate"));
      await seedDraft(db, viewer, home, reserve(null));
      expect([
        ...(await catalogDrinksOf(db, await toFinishDrafts(db, viewer))),
      ]).toEqual([[same, { type: "WINE", id: held }]]);
      const actor = await actorFor(db, viewer);
      expect(
        (await actor.toFinishSummary(userCtx(viewer, "r"))).newDrinks,
      ).toBe(2);
    });
  });

  it('LB20: after "None of these" only a drink of the same batch counts', async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const home = await seedCellar(db, viewer);
      const held = await seedCatalogWine(db, viewer, "Reserve", "2019-01-01");
      const first = await seedDraft(db, viewer, home, reserve(null, true));
      const actor = await actorFor(db, viewer);
      const newDrinks = async () =>
        (await actor.toFinishSummary(userCtx(viewer, "r"))).newDrinks;
      expect(await newDrinks()).toBe(1);
      const second = await seedDraft(db, viewer, home, reserve(null, true));
      expect(await newDrinks()).toBe(1);

      const drafts = await toFinishDrafts(db, viewer);
      expect((await catalogDrinksOf(db, drafts)).size).toBe(0);
      // The first one's drink is in the catalog, beside the one refused.
      const made = await seedCatalogWine(db, viewer, "Reserve", "2019-01-01");
      expect(held).not.toBe(made);
      expect((await catalogDrinksOf(db, drafts, [made])).get(second)).toEqual({
        type: "WINE",
        id: made,
      });
      expect((await catalogDrinksOf(db, drafts)).has(first)).toBe(false);
    });
  });
});
