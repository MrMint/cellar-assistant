/**
 * `CheckInsCollectionActor` — C3 (§2.2, §1.6).
 *
 * The acceptance criterion this file exists for: **author / friend-of-author /
 * stranger, decided by `canSeeCheckIn`**, which §1.6 settled as this surface's
 * rule and told C3 to leave alone. The test asserts the SQL predicate and the
 * policy function agree row by row, so the transcription cannot drift.
 *
 * It also pins the deliberate asymmetry with `CellarActor.checkIns`: a
 * friend-of-the-drinker sees the check-in *here*, on the item, and gets nothing
 * from the cellar-scoped surface for the same PRIVATE cellar (B1's oracle).
 */
import {
  adminCtx,
  anonymousCtx,
  ForbiddenError,
  pageArgs,
  userCtx,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { canSeeCheckIn } from "@cellar-assistant/policy";
import { afterAll, describe, expect, it } from "vitest";
import {
  seedCellar,
  seedCellarItem,
  seedCheckIn,
  seedFriendship,
  seedWine,
} from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { CheckInsCollectionActor } from "./check-ins-collection-actor.ts";

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("CheckInsCollectionActor", () => {
  afterAll(closeTestDb);

  it("uses canSeeCheckIn: author, friend-of-author, stranger", async () => {
    await withTestDb(async (db) => {
      const drinker = await seedUser(db);
      const friendOfDrinker = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, drinker, friendOfDrinker);

      // A PRIVATE cellar belonging to someone else entirely, so the only way
      // to see the check-in is the author/friend-of-author branch.
      const cellarOwner = await seedUser(db);
      const wine = await seedWine(db, cellarOwner, "Chateau CheckIn");
      const cellarId = await seedCellar(db, {
        createdById: cellarOwner,
        privacy: "PRIVATE",
      });
      const cellarItemId = await seedCellarItem(
        db,
        cellarId,
        cellarOwner,
        wine,
      );
      const checkInId = await seedCheckIn(db, {
        userId: drinker,
        item: wine,
        cellarItemId,
      });

      const seenBy = async (viewerId: string): Promise<string[]> => {
        const actor = await activate(
          createActor(CheckInsCollectionActor, viewerId, db),
        );
        const page = await actor.list(
          userCtx(viewerId, "r"),
          wine,
          pageArgs({ first: 20 }),
        );
        return page.entries.map((entry) => entry.node.id);
      };

      const cases = [
        ["author", drinker, true],
        ["friend-of-author", friendOfDrinker, true],
        ["stranger", stranger, false],
      ] as const;

      for (const [label, viewerId, expected] of cases) {
        const ids = await seenBy(viewerId);
        expect(ids.includes(checkInId), label).toBe(expected);

        // …and the SQL agrees with the policy function it transcribes.
        const policy = canSeeCheckIn(userCtx(viewerId, "r"), {
          userId: drinker,
          cellar: {
            createdById: cellarOwner,
            privacy: "PRIVATE",
            coOwnerIds: [],
            viewerIsFriendOfCreator: false,
          },
          viewerIsFriendOfCheckInUser: viewerId === friendOfDrinker,
        });
        expect(policy, `${label} / policy`).toBe(expected);
      }
    });
  });

  it("also passes anyone who can see the cellar (co-owner branch)", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const coOwner = await seedUser(db);
      const drinker = await seedUser(db);
      const wine = await seedWine(db, owner, "Shared bottle");
      const cellarId = await seedCellar(db, {
        createdById: owner,
        privacy: "PRIVATE",
        coOwnerIds: [coOwner],
      });
      const cellarItemId = await seedCellarItem(db, cellarId, owner, wine);
      const checkInId = await seedCheckIn(db, {
        userId: drinker,
        item: wine,
        cellarItemId,
      });

      const actor = await activate(
        createActor(CheckInsCollectionActor, coOwner, db),
      );
      const page = await actor.list(
        userCtx(coOwner, "r"),
        wine,
        pageArgs({ first: 20 }),
      );
      // §1.6: "inside a cellar you can see, you see every check-in including a
      // co-owner's, friend or not. The cellar is the unit of sharing."
      expect(page.entries.map((e) => e.node.id)).toContain(checkInId);
      expect(page.entries[0]?.node.item).toEqual(wine);
    });
  });

  it("X02: a bottle-less log is the drinker's, their companions' and their friends' — nobody else's", async () => {
    await withTestDb(async (db) => {
      const drinker = await seedUser(db);
      const friendOfDrinker = await seedUser(db);
      const companion = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, drinker, friendOfDrinker);
      const wine = await seedWine(db, drinker, "No Bottle");
      const lead = await seedCheckIn(db, { userId: drinker, item: wine });
      // The companion's own row in the same occasion, written by the drinker.
      await seedCheckIn(db, {
        userId: companion,
        item: wine,
        createdById: drinker,
        groupId: lead,
      });

      const seenBy = async (viewerId: string) => {
        const actor = await activate(
          createActor(CheckInsCollectionActor, viewerId, db),
        );
        return (
          await actor.list(
            userCtx(viewerId, "r"),
            wine,
            pageArgs({ first: 20 }),
          )
        ).entries.map((entry) => entry.node);
      };

      const cases = [
        ["drinker", drinker, true, false, false],
        ["companion", companion, true, false, true],
        ["friend-of-drinker", friendOfDrinker, true, true, false],
        ["stranger", stranger, false, false, false],
      ] as const;
      for (const [
        label,
        viewerId,
        expected,
        friendFlag,
        companionFlag,
      ] of cases) {
        const ids = (await seenBy(viewerId)).map((node) => node.id);
        expect(ids.includes(lead), label).toBe(expected);
        expect(
          canSeeCheckIn(userCtx(viewerId, "r"), {
            userId: drinker,
            cellar: null,
            viewerIsFriendOfCheckInUser: friendFlag,
            viewerIsCompanion: companionFlag,
          }),
          `${label} / policy`,
        ).toBe(expected);
      }

      const [entry] = (await seenBy(drinker)).filter(
        (node) => node.id === lead,
      );
      expect(entry?.companionIds).toEqual([companion]);
      expect(entry?.fromCellar).toBe(false);
    });
  });

  it("D8: scope MINE is 'Your log' — only entries about the viewer", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const friend = await seedUser(db);
      await seedFriendship(db, me, friend);
      const wine = await seedWine(db, me, "Mine and theirs");
      const mine = await seedCheckIn(db, { userId: me, item: wine });
      await seedCheckIn(db, { userId: friend, item: wine });

      const actor = await activate(
        createActor(CheckInsCollectionActor, me, db),
      );
      const all = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
      );
      expect(all.totalCount).toBe(2);
      const yours = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
        "MINE",
      );
      expect(yours.totalCount).toBe(1);
      expect(yours.entries.map((e) => e.node.id)).toEqual([mine]);
    });
  });

  it("H5-155: scope FRIENDS holds only entries by the viewer's friends", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const friend = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, me, friend);
      const wine = await seedWine(db, me, "Friends only");
      await seedCheckIn(db, { userId: me, item: wine });
      const theirs = await seedCheckIn(db, { userId: friend, item: wine });
      // A stranger's entry from a PUBLIC cellar is visible under ALL, and
      // still not a friend's.
      const open = await seedCellar(db, {
        createdById: stranger,
        privacy: "PUBLIC",
      });
      const bottle = await seedCellarItem(db, open, stranger, wine);
      await seedCheckIn(db, {
        userId: stranger,
        item: wine,
        cellarItemId: bottle,
      });

      const actor = await activate(
        createActor(CheckInsCollectionActor, me, db),
      );
      const all = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
      );
      expect(all.totalCount).toBe(3);
      const friends = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
        "FRIENDS",
      );
      expect(friends.totalCount).toBe(1);
      expect(friends.entries.map((e) => e.node.id)).toEqual([theirs]);

      // The wrong viewer: the stranger is nobody's friend here, so their
      // FRIENDS page is empty — my entry and my friend's never leak to it.
      const strangers = await activate(
        createActor(CheckInsCollectionActor, stranger, db),
      );
      const none = await strangers.list(
        userCtx(stranger, "r"),
        wine,
        pageArgs({ first: 20 }),
        "FRIENDS",
      );
      expect(none.totalCount).toBe(0);
      expect(none.entries).toEqual([]);
    });
  });

  it("H5-155: FRIENDS narrows ALL, never widens it", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const friend = await seedUser(db);
      await seedFriendship(db, me, friend);
      const wine = await seedWine(db, me, "Policy holds");
      const shut = await seedCellar(db, {
        createdById: friend,
        privacy: "PRIVATE",
      });
      const bottle = await seedCellarItem(db, shut, friend, wine);
      await seedCheckIn(db, {
        userId: friend,
        item: wine,
        cellarItemId: bottle,
      });

      const actor = await activate(
        createActor(CheckInsCollectionActor, me, db),
      );
      const all = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
      );
      const friends = await actor.list(
        userCtx(me, "r"),
        wine,
        pageArgs({ first: 20 }),
        "FRIENDS",
      );
      // canSeeCheckIn admits a friend-of-the-drinker even from a PRIVATE
      // cellar; FRIENDS shows exactly those rows of ALL and no others.
      expect(all.totalCount).toBe(1);
      expect(friends.totalCount).toBe(1);
      expect(friends.entries.map((e) => e.node.id)).toEqual(
        all.entries.map((e) => e.node.id),
      );
    });
  });

  it("H5-155: FRIENDS is empty for an anonymous viewer", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const wine = await seedWine(db, me, "Anon");
      await seedCheckIn(db, { userId: me, item: wine });
      const actor = await activate(
        createActor(CheckInsCollectionActor, me, db),
      );
      await expect(
        actor.list(anonymousCtx("r"), wine, pageArgs({ first: 20 }), "FRIENDS"),
      ).rejects.toThrow();
    });
  });

  it("from a bottle: the drinker's own view says so, a friend's does not", async () => {
    await withTestDb(async (db) => {
      const drinker = await seedUser(db);
      const friend = await seedUser(db);
      await seedFriendship(db, drinker, friend);
      const wine = await seedWine(db, drinker, "Bottled");
      const cellarId = await seedCellar(db, { createdById: drinker });
      const cellarItemId = await seedCellarItem(db, cellarId, drinker, wine);
      const id = await seedCheckIn(db, {
        userId: drinker,
        item: wine,
        cellarItemId,
      });
      const fromCellarFor = async (viewerId: string) => {
        const actor = await activate(
          createActor(CheckInsCollectionActor, viewerId, db),
        );
        const page = await actor.list(
          userCtx(viewerId, "r"),
          wine,
          pageArgs({ first: 5 }),
        );
        return page.entries.find((e) => e.node.id === id)?.node.fromCellar;
      };
      expect(await fromCellarFor(drinker)).toBe(true);
      expect(await fromCellarFor(friend)).toBe(false);
    });
  });

  it("X02: a PUBLIC cellar admits the entry, never what the drinker said", async () => {
    await withTestDb(async (db) => {
      const drinker = await seedUser(db);
      const friend = await seedUser(db);
      const companion = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, drinker, friend);
      const wine = await seedWine(db, drinker, "On Show");
      const cellarId = await seedCellar(db, {
        createdById: drinker,
        privacy: "PUBLIC",
      });
      const cellarItemId = await seedCellarItem(db, cellarId, drinker, wine);
      const id = await seedCheckIn(db, {
        userId: drinker,
        item: wine,
        cellarItemId,
      });
      await seedCheckIn(db, {
        userId: companion,
        item: wine,
        cellarItemId,
        createdById: drinker,
        groupId: id,
      });
      await db.execute(sql`
        update public.check_ins
        set score = 4, note = 'at the corner bar with Sam', tags = '{cherry}'
        where id = ${id}::uuid
      `);
      const entryFor = async (viewerId: string) => {
        const actor = await activate(
          createActor(CheckInsCollectionActor, viewerId, db),
        );
        const page = await actor.list(
          userCtx(viewerId, "r"),
          wine,
          pageArgs({ first: 5 }),
        );
        return page.entries.find((e) => e.node.id === id)?.node;
      };

      for (const viewerId of [drinker, friend, companion]) {
        expect(await entryFor(viewerId)).toMatchObject({
          score: 4,
          note: "at the corner bar with Sam",
          tags: ["cherry"],
        });
      }
      const seen = await entryFor(stranger);
      // The stranger sees that it was drunk, and when, and by whom…
      expect(seen?.userId).toBe(drinker);
      // …and none of what was said, nor who else was there.
      expect(seen).toMatchObject({
        score: null,
        note: null,
        tags: [],
        placeId: null,
        photoFileId: null,
        companionIds: [],
      });
    });
  });

  it("refuses an anonymous or mis-addressed caller on a warm activation", async () => {
    await withTestDb(async (db) => {
      const drinker = await seedUser(db);
      const wine = await seedWine(db, drinker, "Warm");
      const cellarId = await seedCellar(db, { createdById: drinker });
      const cellarItemId = await seedCellarItem(db, cellarId, drinker, wine);
      await seedCheckIn(db, { userId: drinker, item: wine, cellarItemId });

      const actor = await activate(
        createActor(CheckInsCollectionActor, drinker, db),
      );
      const warm = await actor.list(
        userCtx(drinker, "r"),
        wine,
        pageArgs({ first: 5 }),
      );
      expect(warm.entries).toHaveLength(1);

      for (const ctx of [
        anonymousCtx("r"),
        userCtx(await seedUser(db), "r"),
        // An admin may not address somebody else's collection either (C2).
        adminCtx(await seedUser(db), "r"),
      ]) {
        await expect(
          actor.list(ctx, wine, pageArgs({ first: 5 })),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      expect(actor.queryCount).toBe(1);
    });
  });
});
