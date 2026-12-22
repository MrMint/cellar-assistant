/**
 * `FriendsCollectionActor` — C3 (§2.2, §1.5, §1.7).
 *
 * Three things worth pinning: the both-directions read that B4's outcome note
 * requires does **not** list a friend twice once both rows exist; a friendship
 * mid-handshake (only one row written, the outbox not yet delivered) is already
 * visible from both sides; and request direction is computed relative to the
 * viewer rather than stored.
 */
import { randomUUID } from "node:crypto";
import {
  type ActivityFilter,
  type FeedAuthors,
  ForbiddenError,
  type FriendsFeedFilter,
  pageArgs,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { canSeeCellar, canSeeTierList } from "@cellar-assistant/policy";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import {
  seedCellar,
  seedCellarItem,
  seedCheckIn,
  seedFriendship,
  seedItemReview,
  seedPlace,
  seedRecipe,
  seedTierList,
  seedTierListPlace,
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
import { FriendsCollectionActor } from "./friends-collection-actor.ts";

const { skip } = await resolveTestDatabase();

const seedRequest = async (
  db: DbOrTx,
  requesterId: string,
  recipientId: string,
): Promise<string> => {
  const { rows } = await db.execute<{ id: string }>(sql`
    insert into public.friend_requests (user_id, friend_id, status)
    values (${requesterId}::uuid, ${recipientId}::uuid, 'PENDING')
    returning id
  `);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no request id");
  return id;
};

const friendsOf = async (db: DbOrTx, viewerId: string) => {
  const actor = await activate(
    createActor(FriendsCollectionActor, viewerId, db),
  );
  const page = await actor.friends(
    userCtx(viewerId, "r"),
    pageArgs({ first: 50 }),
  );
  return page.entries.map((entry) => entry.node);
};

describe.skipIf(skip)("FriendsCollectionActor", () => {
  afterAll(closeTestDb);

  it("lists a settled friendship once, from both sides", async () => {
    await withTestDb(async (db) => {
      const alice = await seedUser(db);
      const bob = await seedUser(db);
      // §1.7's steady state: both rows exist.
      await seedFriendship(db, alice, bob);
      await seedFriendship(db, bob, alice);

      const forAlice = await friendsOf(db, alice);
      const forBob = await friendsOf(db, bob);
      expect(forAlice.map((f) => f.userId)).toEqual([bob]);
      expect(forBob.map((f) => f.userId)).toEqual([alice]);
      expect(forAlice[0]?.since).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  it("shows a friendship mid-handshake from both sides (B4)", async () => {
    await withTestDb(async (db) => {
      const alice = await seedUser(db);
      const bob = await seedUser(db);
      // Only the recipient's row is written until the outbox delivers
      // `confirmFriendship`; a one-directional read would drop Bob for Alice.
      await seedFriendship(db, alice, bob);
      expect((await friendsOf(db, alice)).map((f) => f.userId)).toEqual([bob]);
      expect((await friendsOf(db, bob)).map((f) => f.userId)).toEqual([alice]);
    });
  });

  it("computes request direction relative to the viewer", async () => {
    await withTestDb(async (db) => {
      const alice = await seedUser(db);
      const bob = await seedUser(db);
      const carol = await seedUser(db);
      const outgoing = await seedRequest(db, alice, bob);
      const incoming = await seedRequest(db, carol, alice);

      const actor = await activate(
        createActor(FriendsCollectionActor, alice, db),
      );
      const ctx = userCtx(alice, "r");
      const out = await actor.requests(
        ctx,
        "OUTGOING",
        pageArgs({ first: 20 }),
      );
      const inc = await actor.requests(
        ctx,
        "INCOMING",
        pageArgs({ first: 20 }),
      );
      const all = await actor.requests(ctx, "ALL", pageArgs({ first: 20 }));

      expect(out.entries.map((e) => e.node.id)).toEqual([outgoing]);
      expect(out.entries[0]?.node).toMatchObject({
        direction: "OUTGOING",
        otherUserId: bob,
        status: "PENDING",
      });
      expect(inc.entries.map((e) => e.node.id)).toEqual([incoming]);
      expect(inc.entries[0]?.node).toMatchObject({
        direction: "INCOMING",
        otherUserId: carol,
      });
      expect(all.entries.map((e) => e.node.id).sort()).toEqual(
        [outgoing, incoming].sort(),
      );
    });
  });

  it("refuses a caller who is not the viewer it is keyed by", async () => {
    await withTestDb(async (db) => {
      const alice = await seedUser(db);
      const bob = await seedUser(db);
      await seedFriendship(db, alice, bob);
      const actor = await activate(
        createActor(FriendsCollectionActor, alice, db),
      );
      await actor.friends(userCtx(alice, "r"), pageArgs({ first: 5 }));
      await expect(
        actor.friends(userCtx(bob, "r"), pageArgs({ first: 5 })),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        actor.requests(userCtx(bob, "r"), "ALL", pageArgs({ first: 5 })),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  /**
   * UI parity G31. The old feed trusted a client-built `$userIds` and read a
   * friend's PRIVATE tier list (name included). Whose activity, and which
   * rows, are decided here — these pin each kind against its policy function.
   */
  describe("recentActivity", () => {
    const ALL: ActivityFilter = { kinds: [], limit: 6 };

    const activityOf = async (
      db: DbOrTx,
      viewerId: string,
      filter: ActivityFilter = ALL,
    ) => {
      const actor = await activate(
        createActor(FriendsCollectionActor, viewerId, db),
      );
      const entries = await actor.recentActivity(
        userCtx(viewerId, "r"),
        filter,
      );
      return { actor, entries };
    };

    /** Rows in one transaction share `now()`; give each its own instant. */
    const stamp = async (
      db: DbOrTx,
      table: "item_reviews" | "tier_list_items" | "cellar_items",
      where: ReturnType<typeof sql>,
      minutesAgo: number,
    ) => {
      await db.execute(sql`
        update ${sql.identifier("public")}.${sql.identifier(table)}
        set created_at = now() - make_interval(mins => ${minutesAgo})
        where ${where}
      `);
    };

    it("X27: a friend ranking their own place under review is not in the viewer's feed — and is in the friend's own", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const pending = await seedPlace(db, {
          name: "Friend's pending bar",
          lng: 0,
          lat: 0,
          reviewStatus: "pending",
          createdBy: friend,
        });
        const list = await seedTierList(db, {
          createdById: friend,
          privacy: "PUBLIC",
        });
        await seedTierListPlace(db, list, pending);

        const { entries } = await activityOf(db, viewer);
        expect(entries.map((e) => e.placeId)).not.toContain(pending);
        const own = await activityOf(db, friend);
        expect(own.entries.map((e) => e.placeId)).toContain(pending);
      });
    });

    it("CHECKED_IN (X02): the viewer's and friends' logs, one entry per occasion, a stranger's never", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, viewer, "Logged");

        // A table's round the friend logged for themself and the viewer: one
        // occasion, two rows — it must appear once.
        const round = await seedCheckIn(db, { userId: friend, item: wine });
        await seedCheckIn(db, {
          userId: viewer,
          item: wine,
          createdById: friend,
          groupId: round,
        });
        const mine = await seedCheckIn(db, { userId: viewer, item: wine });
        const theirs = await seedCheckIn(db, { userId: stranger, item: wine });

        const { entries } = await activityOf(db, viewer, {
          kinds: ["CHECKED_IN"],
          limit: 6,
        });
        const ids = entries.map((e) => e.id);
        expect(ids.sort()).toEqual([round, mine].sort());
        expect(ids).not.toContain(theirs);
        const roundEntry = entries.find((e) => e.id === round);
        expect(roundEntry?.kind).toBe("CHECKED_IN");
        expect(roundEntry?.userId).toBe(friend);
        expect(roundEntry?.checkIn?.companionIds).toEqual([viewer]);
        expect(roundEntry?.item).toEqual(wine);
      });
    });

    it("CHECKED_IN (ux-c L08): a friend's Made-it log shows only when the viewer may see its recipe", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const open = await seedRecipe(db, {
          name: "Feed spritz",
          createdById: friend,
        });
        const secret = await seedRecipe(db, {
          name: "Friend's private shrub",
          createdById: friend,
          privacy: "PRIVATE",
        });
        const gone = await seedRecipe(db, {
          name: "Deleted daiquiri",
          createdById: friend,
        });
        const recipeLog = async (recipeId: string): Promise<string> => {
          const id = randomUUID();
          await db.execute(sql`
            insert into public.check_ins
              (id, group_id, user_id, created_by_id, recipe_id)
            values (${id}::uuid, ${id}::uuid, ${friend}::uuid,
                    ${friend}::uuid, ${recipeId}::uuid)
          `);
          return id;
        };
        const openLog = await recipeLog(open);
        const secretLog = await recipeLog(secret);
        const goneLog = await recipeLog(gone);
        await db.execute(
          sql`delete from public.recipes where id = ${gone}::uuid`,
        );

        const { entries } = await activityOf(db, viewer, {
          kinds: ["CHECKED_IN"],
          limit: 6,
        });
        const ids = entries.map((e) => e.id);
        expect(ids.sort()).toEqual([openLog, goneLog].sort());
        expect(ids).not.toContain(secretLog);
        const made = entries.find((e) => e.id === openLog);
        expect(made?.item).toBeNull();
        expect(made?.checkIn?.recipe).toEqual({ id: open });
        // L44: the recipe went; the log stays, naming nothing.
        const orphan = entries.find((e) => e.id === goneLog);
        expect(orphan?.checkIn).toMatchObject({ item: null, recipe: null });

        // The friend's profile log follows the same rule.
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const logs = await actor.profileLogs(
          userCtx(viewer, "r"),
          { profileOf: friend },
          pageArgs({ first: 10 }),
        );
        expect(logs.entries.map((e) => e.node.id).sort()).toEqual(
          [openLog, goneLog].sort(),
        );
      });
    });

    it("CHECKED_IN (X02 x X27): a friend's log at their own place under review names no place", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, friend, "Logged at a pending bar");
        const pending = await seedPlace(db, {
          name: "Friend's pending bar",
          lng: 0,
          lat: 0,
          reviewStatus: "pending",
          createdBy: friend,
        });
        const id = await seedCheckIn(db, { userId: friend, item: wine });
        await db.execute(
          sql`update public.check_ins set place_id = ${pending}::uuid where id = ${id}::uuid`,
        );

        const { entries } = await activityOf(db, viewer, {
          kinds: ["CHECKED_IN"],
          limit: 6,
        });
        const entry = entries.find((e) => e.id === id);
        expect(entry?.checkIn).toBeDefined();
        expect(entry?.checkIn?.placeId).toBeNull();
        const own = await activityOf(db, friend, {
          kinds: ["CHECKED_IN"],
          limit: 6,
        });
        expect(own.entries.find((e) => e.id === id)?.checkIn?.placeId).toBe(
          pending,
        );
      });
    });

    it("tier-list entries: the viewer's and friends' lists exactly as canSeeTierList admits them", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const place = await seedPlace(db, { name: "P", lng: 0, lat: 0 });

        const friendLists = {
          PRIVATE: await seedTierList(db, {
            createdById: friend,
            privacy: "PRIVATE",
            name: "friend secret list",
          }),
          FRIENDS: await seedTierList(db, {
            createdById: friend,
            privacy: "FRIENDS",
          }),
          PUBLIC: await seedTierList(db, {
            createdById: friend,
            privacy: "PUBLIC",
          }),
        } as const;
        const ownPrivate = await seedTierList(db, {
          createdById: viewer,
          privacy: "PRIVATE",
        });
        const strangerPublic = await seedTierList(db, {
          createdById: stranger,
          privacy: "PUBLIC",
        });
        for (const id of [...Object.values(friendLists), ownPrivate]) {
          await seedTierListPlace(db, id, place);
        }
        await seedTierListPlace(db, strangerPublic, place);

        const { actor, entries } = await activityOf(db, viewer);
        const listIds = entries.map((e) => e.tierListItem?.tierListId);
        for (const privacy of ["PRIVATE", "FRIENDS", "PUBLIC"] as const) {
          const policy = canSeeTierList(userCtx(viewer, "r"), {
            createdById: friend,
            privacy,
            viewerIsFriendOfCreator: true,
          });
          expect(listIds.includes(friendLists[privacy]), privacy).toBe(policy);
        }
        expect(listIds).toContain(ownPrivate);
        // A stranger's PUBLIC list is visible, but not their activity.
        expect(listIds).not.toContain(strangerPublic);
        for (const entry of entries) {
          expect(entry.kind).toBe("TIER_LISTED");
          expect(entry.placeId).toBe(place);
          expect(entry.item).toBeNull();
          expect(entry.rank).toBe(1);
        }
        // One authorised turn, however many kinds.
        expect(actor.queryCount).toBe(1);

        // The friend's own view of the same rows is untouched by any of this.
        const fromFriend = await activityOf(db, friend);
        expect(
          fromFriend.entries.map((e) => e.tierListItem?.tierListId),
        ).toContain(friendLists.PRIVATE);
      });
    });

    it("reviews: the viewer's and friends', never a stranger's, newest first and capped per kind", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        // The other direction: friendships are read both ways.
        await seedFriendship(db, friend, viewer);
        const wine = await seedWine(db, viewer);
        await seedItemReview(db, viewer, wine, 4);
        await seedItemReview(db, friend, wine, 3.5);
        await seedItemReview(db, stranger, wine, 2);
        await stamp(db, "item_reviews", sql`user_id = ${viewer}::uuid`, 30);
        await stamp(db, "item_reviews", sql`user_id = ${friend}::uuid`, 10);

        const { entries } = await activityOf(db, viewer);
        expect(entries.map((e) => [e.kind, e.userId, e.review?.score])).toEqual(
          [
            ["REVIEWED", friend, 3.5],
            ["REVIEWED", viewer, 4],
          ],
        );
        expect(entries[0]?.item).toEqual(wine);
        expect(entries[0]?.review?.itemType).toBe("WINE");

        const capped = await activityOf(db, viewer, {
          kinds: ["REVIEWED"],
          limit: 1,
        });
        expect(capped.entries.map((e) => e.userId)).toEqual([friend]);
      });
    });

    it("bottles: added by the viewer or a friend, in a cellar canSeeCellar admits", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, viewer);

        const friendCellars = {
          PRIVATE: await seedCellar(db, {
            createdById: friend,
            privacy: "PRIVATE",
          }),
          FRIENDS: await seedCellar(db, {
            createdById: friend,
            privacy: "FRIENDS",
          }),
          PUBLIC: await seedCellar(db, {
            createdById: friend,
            privacy: "PUBLIC",
          }),
        } as const;
        for (const cellar of Object.values(friendCellars)) {
          await seedCellarItem(db, cellar, friend, wine);
        }
        // The viewer co-owns a stranger's PRIVATE cellar: their own adds show,
        // the stranger's do not (not a friend).
        const shared = await seedCellar(db, {
          createdById: stranger,
          privacy: "PRIVATE",
          coOwnerIds: [viewer],
        });
        const mine = await seedCellarItem(db, shared, viewer, wine);
        await seedCellarItem(db, shared, stranger, wine);

        const { entries } = await activityOf(db, viewer, {
          kinds: ["ADDED"],
          limit: 6,
        });
        const cellarIds = entries.map((e) => e.cellarId);
        for (const privacy of ["PRIVATE", "FRIENDS", "PUBLIC"] as const) {
          const policy = canSeeCellar(userCtx(viewer, "r"), {
            createdById: friend,
            privacy,
            coOwnerIds: [],
            viewerIsFriendOfCreator: true,
          });
          expect(cellarIds.includes(friendCellars[privacy]), privacy).toBe(
            policy,
          );
        }
        expect(entries.filter((e) => e.cellarId === shared)).toEqual([
          expect.objectContaining({
            kind: "ADDED",
            userId: viewer,
            cellarItemId: mine,
            item: wine,
          }),
        ]);
      });
    });

    it("merges the kinds newest first, filters by kind and ranks within the list", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const wine = await seedWine(db, viewer);
        const cellar = await seedCellar(db, { createdById: viewer });
        await seedCellarItem(db, cellar, viewer, wine);
        await seedItemReview(db, viewer, wine, 5);
        const list = await seedTierList(db, { createdById: viewer });
        const top = await seedPlace(db, { name: "Top", lng: 0, lat: 0 });
        const next = await seedPlace(db, { name: "Next", lng: 0, lat: 0 });
        const lower = await seedPlace(db, { name: "Lower", lng: 0, lat: 0 });
        await seedTierListPlace(db, list, top, 5, 0);
        await seedTierListPlace(db, list, next, 5, 1);
        await seedTierListPlace(db, list, lower, 2, 0);
        await stamp(db, "cellar_items", sql`true`, 50);
        await stamp(db, "item_reviews", sql`true`, 40);
        await stamp(db, "tier_list_items", sql`place_id = ${top}::uuid`, 30);
        await stamp(db, "tier_list_items", sql`place_id = ${next}::uuid`, 20);
        await stamp(db, "tier_list_items", sql`place_id = ${lower}::uuid`, 10);

        const { entries } = await activityOf(db, viewer);
        expect(entries.map((e) => [e.kind, e.placeId, e.rank])).toEqual([
          ["TIER_LISTED", lower, 3],
          ["TIER_LISTED", next, 2],
          ["TIER_LISTED", top, 1],
          ["REVIEWED", null, null],
          ["ADDED", null, null],
        ]);

        const onlyTwo = await activityOf(db, viewer, {
          kinds: ["ADDED", "REVIEWED"],
          limit: 6,
        });
        expect(onlyTwo.entries.map((e) => e.kind)).toEqual([
          "REVIEWED",
          "ADDED",
        ]);
      });
    });

    it("refuses a malformed filter and another viewer's key before reading", async () => {
      await withTestDb(async (db) => {
        const alice = await seedUser(db);
        const bob = await seedUser(db);
        const actor = await activate(
          createActor(FriendsCollectionActor, alice, db),
        );
        const ctx = userCtx(alice, "r");
        for (const bad of [
          { kinds: ["SHARED"], limit: 6 },
          { kinds: [], limit: 0 },
          { kinds: [], limit: 21 },
          { kinds: [], limit: 2.5 },
          { limit: 6 },
        ]) {
          await expect(
            actor.recentActivity(ctx, bad as unknown as ActivityFilter),
            JSON.stringify(bad),
          ).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(
          actor.recentActivity(userCtx(bob, "r"), ALL),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(actor.queryCount).toBe(0);
      });
    });
  });

  /**
   * X10: Home's Friends section. Friends only, every kind's rule kept, and
   * paged for real — a cursor names one point in the merged order, so no
   * page skips or repeats a row however the kinds interleave.
   */
  describe("friendsFeed", () => {
    const feedPage = async (
      actor: FriendsCollectionActor,
      viewer: string,
      first: number,
      after: string | null = null,
      kinds: FriendsFeedFilter["kinds"] = [],
    ) =>
      await actor.friendsFeed(
        userCtx(viewer, "r"),
        { kinds },
        pageArgs({ first, after }),
      );

    it("lists friends' activity, never the viewer's own or a stranger's", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, viewer, "Feed wine");
        await seedItemReview(db, friend, wine, 4);
        await seedItemReview(db, viewer, wine, 3);
        await seedItemReview(db, stranger, wine, 2);
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const page = await feedPage(actor, viewer, 10);
        expect(page.entries.map((e) => e.node.userId)).toEqual([friend]);
        expect(page.hasNextPage).toBe(false);
      });
    });

    it("keeps canSeeTierList and canSeeCellar: a friend's PRIVATE list or cellar never reaches the feed", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const place = await seedPlace(db, { name: "P", lng: 0, lat: 0 });
        const wine = await seedWine(db, friend, "Feed privacy wine");
        type Privacy = "PRIVATE" | "FRIENDS" | "PUBLIC";
        const lists = {} as Record<Privacy, string>;
        const cellars = {} as Record<Privacy, string>;
        for (const privacy of ["PRIVATE", "FRIENDS", "PUBLIC"] as const) {
          const list = await seedTierList(db, {
            createdById: friend,
            privacy,
          });
          await seedTierListPlace(db, list, place);
          lists[privacy] = list;
          const cellar = await seedCellar(db, {
            createdById: friend,
            privacy,
          });
          await seedCellarItem(db, cellar, friend, wine);
          cellars[privacy] = cellar;
        }
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const { entries } = await feedPage(actor, viewer, 20);
        const listIds = entries.map((e) => e.node.tierListItem?.tierListId);
        const cellarIds = entries.map((e) => e.node.cellarId);
        for (const privacy of ["PRIVATE", "FRIENDS", "PUBLIC"] as const) {
          const ctx = userCtx(viewer, "r");
          expect(listIds.includes(lists[privacy]), `list ${privacy}`).toBe(
            canSeeTierList(ctx, {
              createdById: friend,
              privacy,
              viewerIsFriendOfCreator: true,
            }),
          );
          expect(
            cellarIds.includes(cellars[privacy]),
            `cellar ${privacy}`,
          ).toBe(
            canSeeCellar(ctx, {
              createdById: friend,
              privacy,
              coOwnerIds: [],
              viewerIsFriendOfCreator: true,
            }),
          );
        }
        // The two PRIVATE rows exist; the feed just never names them.
        expect(listIds).not.toContain(lists.PRIVATE);
        expect(cellarIds).not.toContain(cellars.PRIVATE);
      });
    });

    it("is empty without friends, and refuses another viewer", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const other = await seedUser(db);
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        expect((await feedPage(actor, viewer, 5)).entries).toEqual([]);
        await expect(
          actor.friendsFeed(
            userCtx(other, "r"),
            { kinds: [] },
            pageArgs({ first: 5 }),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          actor.friendsFeed(
            userCtx(viewer, "r"),
            { kinds: ["SHARED"] } as unknown as FriendsFeedFilter,
            pageArgs({ first: 5 }),
          ),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          feedPage(actor, viewer, 5, "offset:3"),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });

    it("narrows to one person and one day: never past who the viewer may see (H5-29)", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        type Wine = Awaited<ReturnType<typeof seedWine>>;
        const wines: Wine[] = [];
        for (const name of ["Day a", "Day b", "Day c", "Day d"]) {
          wines.push(await seedWine(db, viewer, name));
        }
        const [a, b, c, d] = wines as [Wine, Wine, Wine, Wine];
        // The day is [2026-12-07T08:00Z, 2026-12-08T08:00Z): a local day.
        const at = async (user: string, wine: Wine, iso: string) => {
          await seedItemReview(db, user, wine, 4);
          await db.execute(sql`
            update public.item_reviews set created_at = ${iso}::timestamptz
            where user_id = ${user}::uuid and wine_id = ${wine.id}::uuid
          `);
        };
        await at(friend, a, "2026-12-07T09:00:00.000Z"); // in
        await at(friend, b, "2026-12-07T07:59:59.999Z"); // the day before
        await at(friend, c, "2026-12-08T08:00:00.000Z"); // `until`: out
        await at(viewer, d, "2026-12-07T12:00:00.000Z"); // someone else
        await at(stranger, d, "2026-12-07T12:00:00.000Z");
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const during = {
          from: "2026-12-07T08:00:00.000Z",
          until: "2026-12-08T08:00:00.000Z",
        };
        const read = (filter: Partial<FriendsFeedFilter>, first = 10) =>
          actor.friendsFeed(
            userCtx(viewer, "r"),
            { kinds: [], ...filter },
            pageArgs({ first }),
          );
        const day = await read({ authors: "ALL", authorId: friend, during });
        expect(day.entries.map((e) => e.node.item?.id)).toEqual([a.id]);
        expect(day.hasNextPage).toBe(false);
        // The viewer's own day, under ALL.
        const mine = await read({ authors: "ALL", authorId: viewer, during });
        expect(mine.entries.map((e) => e.node.userId)).toEqual([viewer]);
        // A stranger's id, or the viewer's under FRIENDS, reads nothing.
        for (const filter of [
          { authors: "ALL" as const, authorId: stranger, during },
          { authorId: viewer },
        ]) {
          expect((await read(filter)).entries).toEqual([]);
        }
        // A day with more rows than the page pages on inside the day.
        await at(friend, d, "2026-12-07T10:00:00.000Z");
        const first = await read({ authorId: friend, during }, 1);
        expect(first.entries.map((e) => e.node.item?.id)).toEqual([d.id]);
        expect(first.hasNextPage).toBe(true);
        const rest = await actor.friendsFeed(
          userCtx(viewer, "r"),
          { kinds: [], authorId: friend, during },
          pageArgs({ first: 1, after: first.entries[0]?.cursor ?? null }),
        );
        expect(rest.entries.map((e) => e.node.item?.id)).toEqual([a.id]);
        expect(rest.hasNextPage).toBe(false);
        // Malformed narrowings are refused before any read.
        for (const bad of [
          { kinds: [], authorId: "not-a-uuid" },
          { kinds: [], during: { from: during.until, until: during.from } },
          {
            kinds: [],
            during: { from: "2026-12-01T00:00:00.000Z", until: during.until },
          },
          { kinds: [], during: { from: "yesterday", until: during.until } },
        ]) {
          await expect(
            actor.friendsFeed(
              userCtx(viewer, "r"),
              bad as unknown as FriendsFeedFilter,
              pageArgs({ first: 5 }),
            ),
            JSON.stringify(bad),
          ).rejects.toBeInstanceOf(ValidationError);
        }
      });
    });

    it("walks every row exactly once across pages, kinds interleaved and tied", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const cellar = await seedCellar(db, {
          createdById: friend,
          privacy: "FRIENDS",
        });
        const wines = [];
        for (let i = 0; i < 4; i += 1) {
          wines.push(await seedWine(db, friend, `Paged ${i}`));
        }
        // Two kinds at the very same instant, and two rows of one kind at
        // another, so the cursor has to break ties on kind and on id.
        const tied = "2026-10-01T12:00:00.000Z";
        const tiedPair = "2026-10-01T11:00:00.000Z";
        for (const [i, wine] of wines.entries()) {
          await seedCellarItem(db, cellar, friend, wine);
          await seedCheckIn(db, {
            userId: friend,
            item: wine,
            createdAt: i < 2 ? tiedPair : `2026-10-0${2 + i}T09:00:00.000Z`,
          });
        }
        await db.execute(sql`
          update public.cellar_items set created_at = ${tied}::timestamptz
          where cellar_id = ${cellar}::uuid
        `);
        const firstWine = wines[0];
        if (firstWine === undefined) throw new Error("no wine seeded");
        await seedCheckIn(db, {
          userId: friend,
          item: firstWine,
          createdAt: tied,
        });

        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const everything = await feedPage(actor, viewer, 50);
        const all = everything.entries.map(
          (e) => `${e.node.kind}:${e.node.id}`,
        );
        expect(all).toHaveLength(9);

        const walked: string[] = [];
        let after: string | null = null;
        for (let pages = 0; pages < 20; pages += 1) {
          const page = await feedPage(actor, viewer, 2, after);
          walked.push(
            ...page.entries.map((e) => `${e.node.kind}:${e.node.id}`),
          );
          if (!page.hasNextPage) break;
          after = page.entries.at(-1)?.cursor ?? null;
        }
        expect(walked).toEqual(all);
        // Newest first, ties by kind A→Z.
        const ats = everything.entries.map((e) => e.node.occurredAt);
        expect([...ats].sort().reverse()).toEqual(ats);
      });
    });

    it("keeps the kind filter across pages", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, friend, "Only logs");
        await seedItemReview(db, friend, wine, 4);
        await seedCheckIn(db, { userId: friend, item: wine });
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const page = await feedPage(actor, viewer, 5, null, ["CHECKED_IN"]);
        expect(page.entries.map((e) => e.node.kind)).toEqual(["CHECKED_IN"]);
      });
    });

    it("a shared round counts for each drinker the viewer may see (HOME-6)", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, viewer, "Shared round");
        const round = await seedCheckIn(db, { userId: friend, item: wine });
        const mine = await seedCheckIn(db, {
          userId: viewer,
          item: wine,
          createdById: friend,
          groupId: round,
        });
        await seedCheckIn(db, {
          userId: stranger,
          item: wine,
          createdById: friend,
          groupId: round,
        });
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const ids = async (filter: Partial<FriendsFeedFilter>) =>
          (
            await actor.friendsFeed(
              userCtx(viewer, "r"),
              { kinds: ["CHECKED_IN"], ...filter },
              pageArgs({ first: 10 }),
            )
          ).entries.map((e) => e.node.id);
        // The stranger's row of the round never appears.
        expect((await ids({ authors: "ALL" })).sort()).toEqual(
          [round, mine].sort(),
        );
        expect(await ids({ authors: "VIEWER" })).toEqual([mine]);
        expect(await ids({ authors: "ALL", authorId: viewer })).toEqual([mine]);
        expect(await ids({ authors: "ALL", authorId: friend })).toEqual([
          round,
        ]);
      });
    });

    it("REVIEWED alone brings the starred check-ins, never a stranger's (HOME-8)", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const wine = await seedWine(db, viewer, "Starred");
        await seedItemReview(db, friend, wine, 4);
        const starred = await seedCheckIn(db, { userId: friend, item: wine });
        await seedCheckIn(db, { userId: friend, item: wine });
        const theirs = await seedCheckIn(db, { userId: stranger, item: wine });
        await db.execute(sql`
          update public.check_ins set score = 4
          where id in (${starred}::uuid, ${theirs}::uuid)
        `);
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const { entries } = await feedPage(actor, viewer, 10, null, [
          "REVIEWED",
        ]);
        expect(entries.map((e) => e.node.kind).sort()).toEqual([
          "CHECKED_IN",
          "REVIEWED",
        ]);
        expect(entries.map((e) => e.node.id)).toContain(starred);
      });
    });

    /*
     * MC-feed (L28): `authors` picks whose rows. `ALL` is the viewer's and
     * their friends' in one keyset page, `VIEWER` the viewer's alone; a
     * friend's PRIVATE rows and a stranger's rows stay out of every one.
     */
    const authoredPage = async (
      actor: FriendsCollectionActor,
      viewer: string,
      authors: FeedAuthors,
      first = 20,
      after: string | null = null,
    ) =>
      await actor.friendsFeed(
        userCtx(viewer, "r"),
        { kinds: [], authors },
        pageArgs({ first, after }),
      );

    const seedMixed = async (db: DbOrTx) => {
      const viewer = await seedUser(db);
      const friend = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, viewer, friend);
      const wine = await seedWine(db, viewer, "Mixed feed wine");
      await seedItemReview(db, viewer, wine, 3);
      await seedItemReview(db, friend, wine, 4);
      await seedItemReview(db, stranger, wine, 2);
      const friendPrivate = await seedCellar(db, {
        createdById: friend,
        privacy: "PRIVATE",
      });
      await seedCellarItem(db, friendPrivate, friend, wine);
      const strangerPublic = await seedCellar(db, {
        createdById: stranger,
        privacy: "PUBLIC",
      });
      await seedCellarItem(db, strangerPublic, stranger, wine);
      const actor = await activate(
        createActor(FriendsCollectionActor, viewer, db),
      );
      return { viewer, friend, stranger, friendPrivate, actor };
    };

    it("ALL merges the viewer's rows with their friends', never a stranger's or a friend's PRIVATE row", async () => {
      await withTestDb(async (db) => {
        const { viewer, friend, stranger, friendPrivate, actor } =
          await seedMixed(db);
        const { entries } = await authoredPage(actor, viewer, "ALL");
        const authors = new Set(entries.map((e) => e.node.userId));
        expect(authors).toEqual(new Set([viewer, friend]));
        expect(authors.has(stranger)).toBe(false);
        expect(entries.map((e) => e.node.cellarId)).not.toContain(
          friendPrivate,
        );
      });
    });

    it("VIEWER is the viewer's rows alone; FRIENDS (and no authors) never the viewer's", async () => {
      await withTestDb(async (db) => {
        const { viewer, friend, actor } = await seedMixed(db);
        const mine = await authoredPage(actor, viewer, "VIEWER");
        expect(mine.entries.map((e) => e.node.userId)).toEqual([viewer]);
        const theirs = await authoredPage(actor, viewer, "FRIENDS");
        expect(theirs.entries.map((e) => e.node.userId)).toEqual([friend]);
        const byDefault = await feedPage(actor, viewer, 20);
        expect(byDefault.entries.map((e) => e.node.userId)).toEqual([friend]);
      });
    });

    it("keeps the viewer's own rows with no friends: the empty short-circuit is FRIENDS only", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const wine = await seedWine(db, viewer, "Alone wine");
        await seedItemReview(db, viewer, wine, 5);
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        for (const authors of ["ALL", "VIEWER"] as const) {
          const page = await authoredPage(actor, viewer, authors);
          expect(
            page.entries.map((e) => e.node.userId),
            authors,
          ).toEqual([viewer]);
        }
        expect((await authoredPage(actor, viewer, "FRIENDS")).entries).toEqual(
          [],
        );
      });
    });

    it("ALL walks both authors' rows exactly once across pages", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const tied = "2026-10-01T12:00:00.000Z";
        for (let i = 0; i < 3; i += 1) {
          const wine = await seedWine(db, viewer, `Walk ${i}`);
          for (const who of [viewer, friend]) {
            await seedCheckIn(db, {
              userId: who,
              item: wine,
              createdAt: i === 0 ? tied : `2026-10-0${2 + i}T09:00:00.000Z`,
            });
          }
        }
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const everything = await authoredPage(actor, viewer, "ALL", 50);
        const all = everything.entries.map((e) => e.node.id);
        expect(all).toHaveLength(6);
        const walked: string[] = [];
        let after: string | null = null;
        for (let pages = 0; pages < 20; pages += 1) {
          const page = await authoredPage(actor, viewer, "ALL", 2, after);
          walked.push(...page.entries.map((e) => e.node.id));
          if (!page.hasNextPage) break;
          after = page.entries.at(-1)?.cursor ?? null;
        }
        expect(walked).toEqual(all);
      });
    });

    it("refuses an authors value it does not know", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        await expect(
          actor.friendsFeed(
            userCtx(viewer, "r"),
            { kinds: [], authors: "EVERYONE" } as unknown as FriendsFeedFilter,
            pageArgs({ first: 5 }),
          ),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });
  });
});

describe.skipIf(skip)(
  "FriendsCollectionActor — a friend's profile pages past 20 (leftovers 6)",
  () => {
    afterAll(closeTestDb);

    it("walks tier lists and cellars past the first 20 with `after`, each once", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, viewer, friend);
        const lists: string[] = [];
        const cellars: string[] = [];
        for (let index = 0; index < 25; index += 1) {
          lists.push(
            await seedTierList(db, {
              createdById: friend,
              privacy: "FRIENDS",
              name: `List ${index}`,
            }),
          );
          cellars.push(
            await seedCellar(db, {
              createdById: friend,
              privacy: "FRIENDS",
              name: `Cellar ${index}`,
            }),
          );
        }
        const actor = await activate(
          createActor(FriendsCollectionActor, viewer, db),
        );
        const ctx = userCtx(viewer, "r");
        const filter = { profileOf: friend };

        for (const read of [
          (page: ReturnType<typeof pageArgs>) =>
            actor.profileTierLists(ctx, filter, page),
          (page: ReturnType<typeof pageArgs>) =>
            actor.profileCellars(ctx, filter, page),
        ]) {
          const first = await read(pageArgs({ first: 20 }));
          expect(first.entries).toHaveLength(20);
          expect(first.hasNextPage).toBe(true);
          expect(first.totalCount).toBe(25);
          const after = first.entries.at(-1)?.cursor ?? null;
          const rest = await read(pageArgs({ first: 20, after }));
          expect(rest.entries).toHaveLength(5);
          expect(rest.hasNextPage).toBe(false);
          const seen = [...first.entries, ...rest.entries].map((e) => e.node);
          expect(new Set(seen).size).toBe(25);
        }
        const all = await actor.profileTierLists(
          ctx,
          filter,
          pageArgs({ first: 20 }),
        );
        expect(lists).toEqual(
          expect.arrayContaining(all.entries.map((e) => e.node)),
        );
        const someCellars = await actor.profileCellars(
          ctx,
          filter,
          pageArgs({ first: 20 }),
        );
        expect(cellars).toEqual(
          expect.arrayContaining(someCellars.entries.map((e) => e.node)),
        );
      });
    });
  },
);

describe.skipIf(skip)(
  "FriendsCollectionActor — latest activity and mutual friends (F-51, F-94)",
  () => {
    afterAll(closeTestDb);

    const actorOf = (db: DbOrTx, viewer: string) =>
      activate(createActor(FriendsCollectionActor, viewer, db));

    const ago = async (
      db: DbOrTx,
      table: "item_reviews" | "tier_list_items" | "cellar_items",
      where: ReturnType<typeof sql>,
      minutesAgo: number,
    ) => {
      await db.execute(sql`
        update ${sql.identifier("public")}.${sql.identifier(table)}
        set created_at = now() - make_interval(mins => ${minutesAgo})
        where ${where}
      `);
    };

    it("F-51: each friend's newest entry the viewer may see, aligned, and null for a stranger", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const ana = await seedUser(db);
        const ben = await seedUser(db);
        const cai = await seedUser(db);
        const stranger = await seedUser(db);
        for (const friend of [ana, ben, cai]) {
          await seedFriendship(db, viewer, friend);
        }
        const wine = await seedWine(db, ana, "F-51 wine");

        // Ana: a review, then a bottle in a PUBLIC cellar — the bottle wins.
        await seedItemReview(db, ana, wine, 4);
        await ago(db, "item_reviews", sql`user_id = ${ana}::uuid`, 30);
        const anaCellar = await seedCellar(db, {
          createdById: ana,
          privacy: "PUBLIC",
        });
        const anaBottle = await seedCellarItem(db, anaCellar, ana, wine);
        await ago(db, "cellar_items", sql`id = ${anaBottle}::uuid`, 10);

        // Ben: a review, then a bottle in a PRIVATE cellar — the review wins.
        await seedItemReview(db, ben, wine, 3);
        await ago(db, "item_reviews", sql`user_id = ${ben}::uuid`, 60);
        const benCellar = await seedCellar(db, {
          createdById: ben,
          privacy: "PRIVATE",
        });
        const benBottle = await seedCellarItem(db, benCellar, ben, wine);
        await ago(db, "cellar_items", sql`id = ${benBottle}::uuid`, 1);

        // Cai: only an entry on a PRIVATE list — nothing to show.
        const place = await seedPlace(db, { name: "P", lng: 0, lat: 0 });
        const caiList = await seedTierList(db, {
          createdById: cai,
          privacy: "PRIVATE",
        });
        await seedTierListPlace(db, caiList, place);

        // A stranger's activity is never read, though the id is asked for.
        await seedItemReview(db, stranger, wine, 5);

        const actor = await actorOf(db, viewer);
        const latest = await actor.latestActivity(userCtx(viewer, "r"), {
          latestOf: [ana, ben, cai, stranger],
        });
        expect(latest.map((entry) => entry?.kind ?? null)).toEqual([
          "ADDED",
          "REVIEWED",
          null,
          null,
        ]);
        expect(latest[0]?.cellarItemId).toBe(anaBottle);
        expect(latest[0]?.userId).toBe(ana);
        expect(latest[1]?.userId).toBe(ben);
        expect(actor.queryCount).toBe(1);
      });
    });

    it("F-51: refuses another viewer, a malformed id list and more than a page", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const other = await seedUser(db);
        const actor = await actorOf(db, viewer);
        await expect(
          actor.latestActivity(userCtx(other, "r"), { latestOf: [] }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          actor.latestActivity(userCtx(viewer, "r"), {
            latestOf: ["not-a-uuid"],
          }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.latestActivity(userCtx(viewer, "r"), {
            latestOf: Array.from({ length: 101 }, () => randomUUID()),
          }),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(
          await actor.latestActivity(userCtx(viewer, "r"), { latestOf: [] }),
        ).toEqual([]);
      });
    });

    it("F-94: counts the viewer's own friends who are the other's friends, for a non-friend, first by name", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const target = await seedUser(db);
        const zed = await seedUser(db, { displayName: "Zed F94" });
        const amy = await seedUser(db, { displayName: "Amy F94" });
        const onlyTargets = await seedUser(db);
        const onlyMine = await seedUser(db);
        for (const mutual of [zed, amy]) {
          await seedFriendship(db, viewer, mutual);
          await seedFriendship(db, mutual, viewer);
        }
        await seedFriendship(db, viewer, onlyMine);
        // Both directions of the target's side, one mid-handshake.
        await seedFriendship(db, target, zed);
        await seedFriendship(db, amy, target);
        await seedFriendship(db, target, onlyTargets);

        const actor = await actorOf(db, viewer);
        const ctx = userCtx(viewer, "r");
        expect(await actor.mutualFriends(ctx, { mutualWith: target })).toEqual({
          count: 2,
          firstUserId: amy,
        });
        // The target's friends the viewer does not know are never named.
        const none = { count: 0, firstUserId: null };
        const nobody = await seedUser(db);
        expect(await actor.mutualFriends(ctx, { mutualWith: nobody })).toEqual(
          none,
        );
        // Yourself, an id that names nobody and a malformed one: one answer.
        expect(await actor.mutualFriends(ctx, { mutualWith: viewer })).toEqual(
          none,
        );
        expect(
          await actor.mutualFriends(ctx, { mutualWith: randomUUID() }),
        ).toEqual(none);
        expect(
          await actor.mutualFriends(ctx, { mutualWith: "not-a-uuid" }),
        ).toEqual(none);
        await expect(
          actor.mutualFriends(userCtx(target, "r"), { mutualWith: viewer }),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    });
  },
);
