/**
 * `CellarsCollectionActor` — C3 (§2.2, §1.5, §1.6).
 *
 * Three things: the §1.6 owner / friend / stranger trio (plus the co-owner
 * branch a cellar has and a tier list does not), the keyset page-walk, and the
 * two rules C1 and C2 paid for — authorization on **every** turn of a warm
 * activation, and a viewer-keyed actor refusing a caller who is not that
 * viewer.
 */
import { randomUUID } from "node:crypto";
import {
  BOTTLE_SEARCH_RESULT_CAP,
  CELLAR_ITEM_SORTS,
  ForbiddenError,
  type ItemRef,
  NotFoundError,
  type PermissionType,
  pageArgs,
  ValidationError,
  type ViewerItemGroupsArgs,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { canSeeCellar } from "@cellar-assistant/policy";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import type { EmbedQuery } from "../lib/embedding-client.ts";
import {
  seedCellarItem,
  seedCheckIn,
  seedItemOfType,
  seedItemReview,
  seedItemVector,
  seedBeer as seedNamedBeer,
  seedWine as seedNamedWine,
  seedCellar as seedOwnedCellar,
  seedPlace,
  seedWine,
  unitVector,
} from "../lib/search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { CellarActor } from "./cellar-actor.ts";
import { CellarsCollectionActor } from "./cellars-collection-actor.ts";

const { skip } = await resolveTestDatabase();

const userCtx = (viewerId: string | null) => ({
  viewerId,
  kind: "user" as const,
  requestId: `req-${Math.random()}`,
});

const seedCellar = async (
  db: DbOrTx,
  createdById: string,
  privacy: PermissionType,
  name = "c",
): Promise<string> => {
  const { rows } = await db.execute<{ id: string }>(sql`
    insert into public.cellars (name, created_by_id, privacy)
    values (${name}, ${createdById}::uuid, ${privacy}::permission_type)
    returning id
  `);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no cellar id");
  return id;
};

/** What an actor's constructor takes before its embedder. */
const actorArgs = (id: string, db: DbOrTx) =>
  [
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(id),
    db,
  ] as const;

const befriend = async (db: DbOrTx, a: string, b: string): Promise<void> => {
  await db.execute(sql`
    insert into public.friends (user_id, friend_id)
    values (${a}::uuid, ${b}::uuid) on conflict do nothing
  `);
};

const listIds = async (
  db: DbOrTx,
  viewerId: string,
  first = 50,
): Promise<string[]> => {
  const actor = await activate(
    createActor(CellarsCollectionActor, viewerId, db),
  );
  const page = await actor.list(userCtx(viewerId), pageArgs({ first }));
  return page.entries.map((entry) => entry.node);
};

describe.skipIf(skip)("CellarsCollectionActor", () => {
  afterAll(closeTestDb);

  it("matches canSeeCellar for owner, co-owner, friend and stranger", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const friend = await seedUser(db);
      const coOwner = await seedUser(db);
      const stranger = await seedUser(db);
      await befriend(db, owner, friend);

      const priv = await seedCellar(db, owner, "PRIVATE");
      const friends = await seedCellar(db, owner, "FRIENDS");
      const pub = await seedCellar(db, owner, "PUBLIC");
      await db.execute(sql`
        insert into public.cellar_owners (user_id, cellar_id)
        values (${coOwner}::uuid, ${priv}::uuid)
      `);

      const seen = {
        owner: await listIds(db, owner),
        friend: await listIds(db, friend),
        coOwner: await listIds(db, coOwner),
        stranger: await listIds(db, stranger),
      };

      expect(seen.owner).toEqual(expect.arrayContaining([priv, friends, pub]));
      expect(seen.friend).toEqual(expect.arrayContaining([friends, pub]));
      expect(seen.friend).not.toContain(priv);
      expect(seen.coOwner).toContain(priv);
      expect(seen.stranger).toContain(pub);
      expect(seen.stranger).not.toContain(priv);
      expect(seen.stranger).not.toContain(friends);

      // The SQL is a transcription of the policy function; assert the two
      // agree rather than trusting the transcription by eye.
      for (const [cellarId, privacy] of [
        [priv, "PRIVATE"],
        [friends, "FRIENDS"],
        [pub, "PUBLIC"],
      ] as const) {
        for (const [who, viewerId, isFriendOfOwner, coOwnerIds] of [
          ["owner", owner, false, []],
          ["friend", friend, true, []],
          ["coOwner", coOwner, false, [coOwner]],
          ["stranger", stranger, false, []],
        ] as const) {
          const policy = canSeeCellar(userCtx(viewerId), {
            createdById: owner,
            privacy,
            coOwnerIds: cellarId === priv ? [...coOwnerIds] : [],
            viewerIsFriendOfCreator: isFriendOfOwner,
          });
          expect(
            seen[who as keyof typeof seen].includes(cellarId),
            `${who} / ${privacy}`,
          ).toBe(policy);
        }
      }
    });
  });

  it("answers under a per-section key, for that key's viewer only", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const other = await seedUser(db);
      const mine = await seedCellar(db, owner, "PRIVATE", "mine");
      const sectioned = await activate(
        createActor(CellarsCollectionActor, `${owner}.MINE`, db),
      );
      const page = await sectioned.list(
        userCtx(owner),
        pageArgs({ first: 5 }),
        "MINE",
      );
      expect(page.entries.map((entry) => entry.node)).toEqual([mine]);
      await expect(
        sectioned.list(userCtx(other), pageArgs({ first: 5 }), "MINE"),
      ).rejects.toThrow(/may only be called by that viewer/);
      const unknown = await activate(
        createActor(CellarsCollectionActor, `${owner}.EVERYONE`, db),
      );
      await expect(
        unknown.list(userCtx(owner), pageArgs({ first: 5 }), "MINE"),
      ).rejects.toThrow(/may only be called by that viewer/);
    });
  });

  it("pages by keyset and never re-reads a row", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const ids: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        ids.push(await seedCellar(db, owner, "PRIVATE", `c${index}`));
      }
      const actor = await activate(
        createActor(CellarsCollectionActor, owner, db),
      );
      const ctx = userCtx(owner);

      const first = await actor.list(ctx, pageArgs({ first: 2 }));
      expect(first.entries).toHaveLength(2);
      expect(first.hasNextPage).toBe(true);

      const second = await actor.list(
        ctx,
        pageArgs({ first: 2, after: first.entries[1]?.cursor }),
      );
      const third = await actor.list(
        ctx,
        pageArgs({ first: 2, after: second.entries[1]?.cursor }),
      );

      const walked = [
        ...first.entries,
        ...second.entries,
        ...third.entries,
      ].map((entry) => entry.node);
      expect(new Set(walked).size).toBe(5);
      expect([...walked].sort()).toEqual([...ids].sort());
      expect(third.hasNextPage).toBe(false);

      // §1.1/§1.3: a collection actor holds nothing, so every turn queries.
      expect(actor.queryCount).toBe(3);
    });
  });

  /**
   * Decision D13: yours first, then everyone else's, each by most recent
   * activity — not by creation. Timestamps are written explicitly, because
   * every row in one test transaction would otherwise share one `now()`.
   */
  it("orders your cellars first, each group by most recent activity (D13)", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const stranger = await seedUser(db);
      const at = (day: number) =>
        `2026-01-${String(day).padStart(2, "0")}T12:00:00Z`;
      const created = async (
        by: string,
        privacy: PermissionType,
        day: number,
      ): Promise<string> => {
        const id = await seedCellar(db, by, privacy);
        await db.execute(sql`
          update public.cellars set created_at = ${at(day)}::timestamptz
          where id = ${id}::uuid
        `);
        return id;
      };
      const { rows: wineRows } = await db.execute<{ id: string }>(sql`
        insert into public.item_onboardings (user_id, item_type)
        values (${me}::uuid, 'WINE') returning id
      `);
      await db.execute(
        sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
      );
      const { rows: wines } = await db.execute<{ id: string }>(sql`
        insert into public.wines (name, created_by_id, vintage, style, item_onboarding_id)
        values ('w', ${me}::uuid, '2020-01-01', 'RED', ${wineRows[0]?.id}::uuid)
        returning id
      `);
      const wine = wines[0]?.id ?? "";

      // Created newest-first: c (day 5), b (day 3), a (day 1).
      const a = await created(me, "PRIVATE", 1);
      const b = await created(me, "PRIVATE", 3);
      const c = await created(me, "PRIVATE", 5);
      // A stranger's PUBLIC cellar with the newest activity of all.
      const theirs = await created(stranger, "PUBLIC", 9);

      // `a` got a bottle on day 7 — the newest activity of mine. The
      // `updated_at` trigger is BEFORE UPDATE, so values given on insert stick.
      const bottleOn = async (cellarId: string, day: number) => {
        const { rows } = await db.execute<{ id: string }>(sql`
          insert into public.cellar_items (cellar_id, created_by, wine_id, created_at, updated_at)
          values (${cellarId}::uuid, ${me}::uuid, ${wine}::uuid,
                  ${at(day)}::timestamptz, ${at(day)}::timestamptz)
          returning id
        `);
        return rows[0]?.id ?? "";
      };
      await bottleOn(a, 7);
      // `b`'s bottle is old (day 2), but it had a check-in on day 6.
      const bBottle = await bottleOn(b, 2);
      const checkInId = randomUUID();
      await db.execute(sql`
        insert into public.check_ins
          (id, user_id, created_by_id, group_id, cellar_item_id, wine_id, created_at)
        values (${checkInId}::uuid, ${me}::uuid, ${me}::uuid, ${checkInId}::uuid,
                ${bBottle}::uuid, ${wine}::uuid, ${at(6)}::timestamptz)
      `);

      // a (7) > b (6) > c (5, created), then the stranger's despite day 9.
      expect(await listIds(db, me)).toEqual([a, b, c, theirs]);

      // The keyset cursor walks the same order a page at a time.
      const actor = await activate(createActor(CellarsCollectionActor, me, db));
      const ctx = userCtx(me);
      const walked: string[] = [];
      let after: string | undefined;
      for (let turn = 0; turn < 4; turn += 1) {
        const page = await actor.list(ctx, pageArgs({ first: 1, after }));
        walked.push(...page.entries.map((entry) => entry.node));
        after = page.entries.at(-1)?.cursor;
      }
      expect(walked).toEqual([a, b, c, theirs]);
    });
  });

  it("splits the visible set into Yours / From friends / Discover (D2)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const friend = await seedUser(db);
      const stranger = await seedUser(db);
      await befriend(db, viewer, friend);
      await befriend(db, friend, viewer);

      const minePrivate = await seedCellar(db, viewer, "PRIVATE");
      const minePublic = await seedCellar(db, viewer, "PUBLIC");
      const coOwned = await seedCellar(db, stranger, "PRIVATE");
      await db.execute(sql`
        insert into public.cellar_owners (user_id, cellar_id)
        values (${viewer}::uuid, ${coOwned}::uuid)
      `);
      const friendsFriends = await seedCellar(db, friend, "FRIENDS");
      const friendsPublic = await seedCellar(db, friend, "PUBLIC");
      const friendsPrivate = await seedCellar(db, friend, "PRIVATE");
      const strangersPublic = await seedCellar(db, stranger, "PUBLIC");
      const strangersFriends = await seedCellar(db, stranger, "FRIENDS");

      const actor = await activate(
        createActor(CellarsCollectionActor, viewer, db),
      );
      const section = async (
        which: "MINE" | "FRIENDS" | "DISCOVER" | null,
      ): Promise<{ ids: string[]; total: number | null }> => {
        const page = await actor.list(
          userCtx(viewer),
          pageArgs({ first: 50 }),
          which,
        );
        return {
          ids: page.entries.map((entry) => entry.node),
          total: page.totalCount,
        };
      };

      const mine = await section("MINE");
      const friends = await section("FRIENDS");
      const discover = await section("DISCOVER");
      const all = await section(null);

      expect(new Set(mine.ids)).toEqual(
        new Set([minePrivate, minePublic, coOwned]),
      );
      expect(new Set(friends.ids)).toEqual(
        new Set([friendsFriends, friendsPublic]),
      );
      // A stranger's PUBLIC cellar is Discover, never Yours.
      expect(discover.ids).toEqual([strangersPublic]);
      expect(mine.ids).not.toContain(strangersPublic);

      // A partition of the visible set: nothing twice, nothing lost, nothing
      // the viewer could not already see.
      const union = [...mine.ids, ...friends.ids, ...discover.ids];
      expect(new Set(union).size).toBe(union.length);
      expect(new Set(union)).toEqual(new Set(all.ids));
      expect(union).not.toContain(friendsPrivate);
      expect(union).not.toContain(strangersFriends);

      // The count is the section's, not the whole set's.
      expect(mine.total).toBe(3);
      expect(friends.total).toBe(2);
      expect(discover.total).toBe(1);
    });
  });

  it("refuses a section it does not know", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const actor = await activate(
        createActor(CellarsCollectionActor, viewer, db),
      );
      await expect(
        actor.list(
          userCtx(viewer),
          pageArgs({ first: 5 }),
          "EVERYONE" as unknown as "MINE",
        ),
      ).rejects.toThrow(/not a collection section/);
    });
  });

  it("authorizes on every turn of a warm activation (§1.5, C1)", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      await seedCellar(db, owner, "PRIVATE");
      const actor = await activate(
        createActor(CellarsCollectionActor, owner, db),
      );

      // Warm it with a call that is allowed.
      const warm = await actor.list(userCtx(owner), pageArgs({ first: 10 }));
      expect(warm.entries.length).toBeGreaterThan(0);

      // The same, warm activation, a different caller. C1's bug was that this
      // came back with a full result set.
      await expect(
        actor.list(userCtx(null), pageArgs({ first: 10 })),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        actor.list(userCtx(await seedUser(db)), pageArgs({ first: 10 })),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect(actor.queryCount).toBe(1);
    });
  });

  it("refuses a caller who is not the viewer it is keyed by (C2)", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const other = await seedUser(db);
      await seedCellar(db, owner, "PUBLIC");
      const actor = await activate(
        createActor(CellarsCollectionActor, owner, db),
      );
      // Including an admin: §1.6's bypass is about seeing rows a policy hides,
      // not about becoming somebody else.
      for (const kind of ["user", "admin"] as const) {
        await expect(
          actor.list(
            { viewerId: other, kind, requestId: "r" },
            pageArgs({ first: 5 }),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      expect(actor.queryCount).toBe(0);
    });
  });

  /**
   * UI parity BUG 2 / G36. `/search` summed `list`'s page, which is every
   * cellar the viewer may *see*. The old page counted cellars the viewer
   * created or co-owns, and distinct items in them — so a stranger's PUBLIC
   * cellar and a friend's FRIENDS cellar, both of which `list` returns, must
   * contribute nothing here.
   */
  describe("stats", () => {
    const seedWine = async (db: DbOrTx, by: string): Promise<string> => {
      await db.execute(
        sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
      );
      const { rows: onboarding } = await db.execute<{ id: string }>(sql`
        insert into public.item_onboardings (user_id, item_type)
        values (${by}::uuid, 'WINE') returning id
      `);
      const { rows } = await db.execute<{ id: string }>(sql`
        insert into public.wines (name, created_by_id, vintage, style, item_onboarding_id)
        values ('w', ${by}::uuid, '2020-01-01', 'RED', ${onboarding[0]?.id}::uuid)
        returning id
      `);
      return rows[0]?.id ?? "";
    };
    const seedBeer = async (db: DbOrTx, by: string): Promise<string> => {
      const { rows: onboarding } = await db.execute<{ id: string }>(sql`
        insert into public.item_onboardings (user_id, item_type)
        values (${by}::uuid, 'BEER') returning id
      `);
      const { rows } = await db.execute<{ id: string }>(sql`
        insert into public.beers (name, created_by_id, item_onboarding_id)
        values ('b', ${by}::uuid, ${onboarding[0]?.id}::uuid) returning id
      `);
      return rows[0]?.id ?? "";
    };
    const bottle = async (
      db: DbOrTx,
      cellarId: string,
      by: string,
      column: "wine_id" | "beer_id",
      itemId: string,
      empty = false,
    ): Promise<void> => {
      await db.execute(sql`
        insert into public.cellar_items (cellar_id, created_by, ${sql.identifier(column)}, empty_at)
        values (${cellarId}::uuid, ${by}::uuid, ${itemId}::uuid,
                ${empty ? sql`now()` : sql`null`})
      `);
    };
    const statsOf = async (db: DbOrTx, viewerId: string) =>
      (await activate(createActor(CellarsCollectionActor, viewerId, db))).stats(
        userCtx(viewerId),
      );

    it("counts own and co-owned cellars, and the bottles still in them, only (D13)", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await befriend(db, me, friend);

        const mine = await seedCellar(db, me, "PRIVATE");
        const coOwned = await seedCellar(db, friend, "PRIVATE");
        await db.execute(sql`
          insert into public.cellar_owners (cellar_id, user_id)
          values (${coOwned}::uuid, ${me}::uuid)
        `);
        const friends = await seedCellar(db, friend, "FRIENDS");
        const strangers = await seedCellar(db, stranger, "PUBLIC");

        const wineA = await seedWine(db, me);
        const wineB = await seedWine(db, me);
        const beer = await seedBeer(db, me);
        // wineA twice in one cellar and once in another: three bottles.
        await bottle(db, mine, me, "wine_id", wineA);
        await bottle(db, mine, me, "wine_id", wineA);
        await bottle(db, coOwned, friend, "wine_id", wineA);
        // A finished bottle is no longer in the cellar: it counts nothing.
        await bottle(db, coOwned, friend, "wine_id", wineB, true);
        await bottle(db, mine, me, "beer_id", beer);
        // Open is opened or poured from, as `CellarDto.openCount` has it; the
        // finished bottle is neither, though it was opened.
        await db.execute(sql`
          update public.cellar_items set open_at = now()
          where wine_id = ${wineB}::uuid
             or id = (select id from public.cellar_items
                      where wine_id = ${wineA}::uuid limit 1)
        `);
        await db.execute(sql`
          update public.cellar_items set percentage_remaining = 60
          where beer_id = ${beer}::uuid
        `);
        // Visible to me, but not mine: must not count.
        const elsewhere = await seedWine(db, friend);
        await bottle(db, friends, friend, "wine_id", elsewhere);
        await bottle(
          db,
          strangers,
          stranger,
          "beer_id",
          await seedBeer(db, stranger),
        );

        // `list` does see all four; that is exactly why stats cannot sum it.
        expect(await listIds(db, me)).toHaveLength(4);

        expect(await statsOf(db, me)).toEqual({
          cellarCount: 2,
          itemCounts: {
            total: 4,
            byType: { WINE: 3, BEER: 1, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
          },
          openCounts: {
            total: 2,
            byType: { WINE: 1, BEER: 1, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
          },
        });

        // A user with nothing of their own counts nothing — not the public
        // cellars around them.
        const newcomer = await seedUser(db);
        expect(await statsOf(db, newcomer)).toEqual({
          cellarCount: 0,
          itemCounts: {
            total: 0,
            byType: { WINE: 0, BEER: 0, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
          },
          openCounts: {
            total: 0,
            byType: { WINE: 0, BEER: 0, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
          },
        });
      });
    });

    it("answers only the viewer it is keyed by", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const other = await seedUser(db);
        const actor = await activate(
          createActor(CellarsCollectionActor, me, db),
        );
        await expect(actor.stats(userCtx(other))).rejects.toThrow(
          ForbiddenError,
        );
        await expect(actor.stats(userCtx(null))).rejects.toThrow(
          ForbiddenError,
        );
      });
    });
  });

  /**
   * X12 — universal search's "Your bottles": your own and co-owned cellars
   * only, open bottles only, by name, one hit per item per cellar.
   */
  describe("findBottles", () => {
    const find = async (
      db: DbOrTx,
      viewerId: string,
      term: string,
      limit?: number,
    ) =>
      (
        await activate(createActor(CellarsCollectionActor, viewerId, db))
      ).findBottles(userCtx(viewerId), { term, limit });

    it("finds your open bottles by name, grouped per cellar, and nobody else's", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const friend = await seedUser(db);
        await befriend(db, me, friend);
        const bar = await seedOwnedCellar(db, {
          createdById: me,
          name: "Bar Cart",
        });
        const shared = await seedOwnedCellar(db, {
          createdById: friend,
          name: "Shared",
          coOwnerIds: [me],
        });
        const friends = await seedOwnedCellar(db, {
          createdById: friend,
          privacy: "FRIENDS",
          name: "Friend's",
        });
        const lagavulin = await seedNamedWine(db, me, "Lagavulin 16");
        const other = await seedNamedWine(db, me, "Lagavulin 8");
        const unrelated = await seedNamedBeer(db, me, "Duvel");

        const first = await seedCellarItem(db, bar, me, lagavulin);
        const second = await seedCellarItem(db, bar, me, lagavulin);
        await seedCellarItem(db, shared, friend, lagavulin);
        const finished = await seedCellarItem(db, bar, me, other);
        await db.execute(sql`
          update public.cellar_items set empty_at = now() where id = ${finished}::uuid
        `);
        await seedCellarItem(db, bar, me, unrelated);
        // A friend's cellar is visible to me, but its bottles are not mine.
        await seedCellarItem(db, friends, friend, lagavulin);

        const result = await find(db, me, "lagavulin");
        expect(result.totalCount).toBe(2);
        expect(
          result.hits.map((hit) => [
            hit.cellarName,
            hit.itemName,
            hit.bottleCount,
          ]),
        ).toEqual([
          ["Bar Cart", "Lagavulin 16", 2],
          ["Shared", "Lagavulin 16", 1],
        ]);
        // One of Bar Cart's two (`now()` ties inside the test's transaction).
        expect([first, second]).toContain(result.hits[0]?.cellarItemId);
        expect(result.hits[0]?.item).toEqual(lagavulin);
      });
    });

    it("puts the exact name first, finds a typo, and counts past the limit", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const cellar = await seedOwnedCellar(db, { createdById: me });
        for (const name of ["Duvel Tripel Hop", "Duvel", "Laphroaig 10"]) {
          await seedCellarItem(
            db,
            cellar,
            me,
            await seedNamedBeer(db, me, name),
          );
        }
        const duvel = await find(db, me, "duvel", 1);
        expect(duvel.hits.map((hit) => hit.itemName)).toEqual(["Duvel"]);
        expect(duvel.totalCount).toBe(2);
        const typo = await find(db, me, "laphroig");
        expect(typo.hits.map((hit) => hit.itemName)).toEqual(["Laphroaig 10"]);
        // `%` is a character, not a wildcard.
        expect((await find(db, me, "%")).hits).toEqual([]);
      });
    });

    it("prefers a bottle already opened as the one a tap opens", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const cellar = await seedOwnedCellar(db, { createdById: me });
        const wine = await seedNamedWine(db, me, "Barolo");
        await seedCellarItem(db, cellar, me, wine);
        const opened = await seedCellarItem(db, cellar, me, wine);
        await db.execute(sql`
          update public.cellar_items set open_at = now() where id = ${opened}::uuid
        `);
        const result = await find(db, me, "barolo");
        expect(result.hits[0]?.cellarItemId).toBe(opened);
        expect(result.hits[0]?.bottleCount).toBe(2);
      });
    });

    it("L12: ignores accents, in the name and in the term", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const cellarId = await seedOwnedCellar(db, { createdById: me });
        const accented = await seedNamedWine(db, me, "Château Pétrus");
        const plain = await seedNamedWine(db, me, "Cotes du Rhone");
        const one = await seedCellarItem(db, cellarId, me, accented);
        const two = await seedCellarItem(db, cellarId, me, plain);
        const ids = async (term: string) =>
          (await find(db, me, term)).hits.map((hit) => hit.cellarItemId);
        expect(await ids("chateau")).toEqual([one]);
        expect(await ids("côtes")).toEqual([two]);
      });
    });

    it("refuses another viewer, a blank term and an out-of-range limit", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const other = await seedUser(db);
        const actor = await activate(
          createActor(CellarsCollectionActor, me, db),
        );
        await expect(
          actor.findBottles(userCtx(other), { term: "x" }),
        ).rejects.toThrow(ForbiddenError);
        await expect(find(db, me, "  ")).rejects.toThrow(ValidationError);
        await expect(
          find(db, me, "x", BOTTLE_SEARCH_RESULT_CAP + 1),
        ).rejects.toThrow(ValidationError);
      });
    });
  });

  /**
   * UI parity G9 — "Located in". The old query listed every cellar holding a
   * bottle, whoever's; this must list exactly the ones `canSeeCellar` admits,
   * and only for bottles still in them.
   */
  describe("containing", () => {
    const bottle = async (
      db: DbOrTx,
      cellarId: string,
      by: string,
      wineId: string,
      empty = false,
    ): Promise<void> => {
      await db.execute(sql`
        insert into public.cellar_items (cellar_id, created_by, wine_id, empty_at)
        values (${cellarId}::uuid, ${by}::uuid, ${wineId}::uuid,
                ${empty ? sql`now()` : sql`null`})
      `);
    };
    const seedWineRow = async (db: DbOrTx, by: string): Promise<string> => {
      await db.execute(
        sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
      );
      const { rows: onboarding } = await db.execute<{ id: string }>(sql`
        insert into public.item_onboardings (user_id, item_type)
        values (${by}::uuid, 'WINE') returning id
      `);
      const { rows } = await db.execute<{ id: string }>(sql`
        insert into public.wines (name, created_by_id, vintage, style, item_onboarding_id)
        values ('w', ${by}::uuid, '2020-01-01', 'RED', ${onboarding[0]?.id}::uuid)
        returning id
      `);
      return rows[0]?.id ?? "";
    };

    it("lists visible cellars holding a live bottle, by name, matching canSeeCellar", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await befriend(db, owner, friend);
        const wine = await seedWineRow(db, owner);
        const other = await seedWineRow(db, owner);

        const cellars = {
          PRIVATE: await seedCellar(db, owner, "PRIVATE", "b private"),
          FRIENDS: await seedCellar(db, owner, "FRIENDS", "c friends"),
          PUBLIC: await seedCellar(db, owner, "PUBLIC", "a public"),
        } as const;
        for (const id of Object.values(cellars)) {
          await bottle(db, id, owner, wine);
        }
        // Two bottles in one cellar: still one cellar.
        await bottle(db, cellars.PUBLIC, owner, wine);
        // Only an emptied bottle: not "located in" any more.
        const emptied = await seedCellar(db, owner, "PUBLIC", "d emptied");
        await bottle(db, emptied, owner, wine, true);

        for (const [who, viewerId, isFriend] of [
          ["owner", owner, false],
          ["friend", friend, true],
          ["stranger", stranger, false],
        ] as const) {
          const actor = await activate(
            createActor(CellarsCollectionActor, viewerId, db),
          );
          const [forWine, forOther] = await actor.containing(
            userCtx(viewerId),
            [
              { type: "WINE", id: wine },
              { type: "WINE", id: other },
            ],
          );
          const expected = (["PUBLIC", "PRIVATE", "FRIENDS"] as const)
            .filter((privacy) =>
              canSeeCellar(userCtx(viewerId), {
                createdById: owner,
                privacy,
                coOwnerIds: [],
                viewerIsFriendOfCreator: isFriend,
              }),
            )
            .map((privacy) => cellars[privacy]);
          // `expected` is already in name order: a, b, c.
          expect(forWine?.nodes, who).toEqual(expected);
          expect(forWine?.totalCount, who).toBe(expected.length);
          expect(forOther).toEqual({ nodes: [], totalCount: 0 });
          expect(actor.queryCount).toBe(1);
        }
      });
    });

    /**
     * X09 "Your bottles": only cellars the viewer created or co-owns —
     * never a friend's or a stranger's, however visible — and a finished
     * bottle's cellar only when asked for.
     */
    it("ownContaining: your own and co-owned cellars only, by name", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const friend = await seedUser(db);
        await befriend(db, me, friend);
        const wine = await seedWineRow(db, me);

        const mine = await seedCellar(db, me, "PRIVATE", "b mine");
        const coOwned = await seedCellar(db, friend, "PRIVATE", "a shared");
        await db.execute(sql`
          insert into public.cellar_owners (cellar_id, user_id)
          values (${coOwned}::uuid, ${me}::uuid)
        `);
        const friendsPublic = await seedCellar(
          db,
          friend,
          "PUBLIC",
          "c theirs",
        );
        const finishedOnly = await seedCellar(db, me, "PRIVATE", "d finished");
        await bottle(db, mine, me, wine);
        await bottle(db, coOwned, friend, wine);
        await bottle(db, friendsPublic, friend, wine);
        await bottle(db, finishedOnly, me, wine, true);

        const actor = await activate(
          createActor(CellarsCollectionActor, me, db),
        );
        const [live] = await actor.ownContaining(userCtx(me), [
          { type: "WINE", id: wine },
        ]);
        expect(live).toEqual({ nodes: [coOwned, mine], totalCount: 2 });

        const [all] = await actor.ownContaining(
          userCtx(me),
          [{ type: "WINE", id: wine }],
          true,
        );
        expect(all).toEqual({
          nodes: [coOwned, mine, finishedOnly],
          totalCount: 3,
        });
        // The friend sees their own two — never "b mine", which they may not.
        const theirs = await activate(
          createActor(CellarsCollectionActor, friend, db),
        );
        const [forFriend] = await theirs.ownContaining(userCtx(friend), [
          { type: "WINE", id: wine },
        ]);
        expect(forFriend?.nodes).toEqual([coOwned, friendsPublic]);
      });
    });

    it("refuses another viewer before reading", async () => {
      await withTestDb(async (db) => {
        const me = await seedUser(db);
        const other = await seedUser(db);
        const actor = await activate(
          createActor(CellarsCollectionActor, me, db),
        );
        await expect(
          actor.ownContaining(userCtx(other), [
            { type: "WINE", id: "00000000-0000-4000-8000-000000000001" },
          ]),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          actor.containing(userCtx(other), [
            { type: "WINE", id: "00000000-0000-4000-8000-000000000001" },
          ]),
        ).rejects.toThrow(ForbiddenError);
        expect(actor.queryCount).toBe(0);
      });
    });
  });

  /** X10: Home's Continue shelf. */
  describe("openBottles", () => {
    it("lists open, unfinished bottles in cellars the viewer created or co-owns, newest opened first", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const friend = await seedUser(db);
        await befriend(db, viewer, friend);
        await befriend(db, friend, viewer);
        const mine = await seedCellar(db, viewer, "PRIVATE");
        const coOwned = await seedCellar(db, friend, "PRIVATE");
        await db.execute(sql`
          insert into public.cellar_owners (cellar_id, user_id)
          values (${coOwned}::uuid, ${viewer}::uuid)
        `);
        const friends = await seedCellar(db, friend, "FRIENDS");
        const wine = await seedWine(db, viewer, "Open wine");

        const bottle = async (
          cellar: string,
          state: { open?: string; empty?: string },
        ) => {
          const id = await seedCellarItem(db, cellar, viewer, wine);
          await db.execute(sql`
            update public.cellar_items
            set open_at = ${state.open ?? null}::timestamptz,
                empty_at = ${state.empty ?? null}::timestamptz,
                percentage_remaining = 40
            where id = ${id}::uuid
          `);
          return id;
        };
        const older = await bottle(mine, { open: "2026-09-01T10:00:00Z" });
        const newer = await bottle(coOwned, { open: "2026-09-20T10:00:00Z" });
        await bottle(mine, {});
        await bottle(mine, {
          open: "2026-09-25T10:00:00Z",
          empty: "2026-09-26T10:00:00Z",
        });
        await bottle(friends, { open: "2026-09-28T10:00:00Z" });

        const actor = await activate(
          createActor(CellarsCollectionActor, viewer, db),
        );
        const page = await actor.openBottles(
          userCtx(viewer),
          pageArgs({ first: 10 }),
        );
        expect(page.entries.map((e) => e.node.id)).toEqual([newer, older]);
        expect(page.totalCount).toBe(2);
        expect(page.entries[0]?.node).toMatchObject({
          cellarId: coOwned,
          item: wine,
          percentageRemaining: 40,
          emptyAt: null,
        });

        // Keyset paging: one at a time, the same two in the same order.
        const first = await actor.openBottles(
          userCtx(viewer),
          pageArgs({ first: 1 }),
        );
        expect(first.hasNextPage).toBe(true);
        const second = await actor.openBottles(
          userCtx(viewer),
          pageArgs({ first: 1, after: first.entries[0]?.cursor ?? null }),
        );
        expect(second.entries.map((e) => e.node.id)).toEqual([older]);
        expect(second.hasNextPage).toBe(false);

        await expect(
          actor.openBottles(userCtx(friend), pageArgs({ first: 5 })),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    });
  });

  /* ---------------------------------------------------------------------- */
  /* qa2: All bottles and Drink tonight                                      */
  /* ---------------------------------------------------------------------- */

  /**
   * Me, with a cellar of my own and one I co-own; a friend whose cellar I can
   * see, and a stranger whose private one I cannot.
   */
  const seedPeople = async (db: DbOrTx) => {
    const [me, partner, friend, stranger] = [
      await seedUser(db),
      await seedUser(db),
      await seedUser(db),
      await seedUser(db),
    ];
    await befriend(db, me, friend);
    await befriend(db, friend, me);
    const mine = await seedOwnedCellar(db, { createdById: me });
    const shared = await seedOwnedCellar(db, {
      createdById: partner,
      coOwnerIds: [me],
    });
    const theirs = await seedOwnedCellar(db, {
      createdById: friend,
      privacy: "FRIENDS",
    });
    const hidden = await seedOwnedCellar(db, { createdById: stranger });
    return { me, partner, friend, stranger, mine, shared, theirs, hidden };
  };

  type Bottle = {
    readonly added?: string;
    readonly open?: string;
    readonly empty?: string;
    readonly left?: number;
    readonly until?: string;
    readonly acquired?: string;
    readonly location?: string;
  };
  const putIn = async (
    db: DbOrTx,
    cellarId: string,
    by: string,
    item: ItemRef,
    fields: Bottle = {},
  ): Promise<string> => {
    const id = await seedCellarItem(db, cellarId, by, item);
    await db.execute(sql`
      update public.cellar_items
      set created_at = coalesce(${fields.added ?? null}::timestamptz, created_at),
          open_at = ${fields.open ?? null}::timestamptz,
          empty_at = ${fields.empty ?? null}::timestamptz,
          percentage_remaining = ${fields.left ?? 100},
          drink_until = ${fields.until ?? null}::date,
          acquired_on = ${fields.acquired ?? null}::date,
          location = ${fields.location ?? null}
      where id = ${id}::uuid
    `);
    return id;
  };
  const uncoOwn = async (db: DbOrTx, cellarId: string, userId: string) => {
    await db.execute(sql`
      delete from public.cellar_owners
      where cellar_id = ${cellarId}::uuid and user_id = ${userId}::uuid
    `);
  };
  const noModel: EmbedQuery = () => Promise.reject(new Error("no model"));
  const collection = (db: DbOrTx, viewer: string, embed = noModel) =>
    activate(new CellarsCollectionActor(...actorArgs(viewer, db), embed));

  describe("itemGroups (All bottles)", () => {
    const page = pageArgs({ first: 50 });
    const list = async (
      actor: CellarsCollectionActor,
      viewer: string,
      args: Omit<ViewerItemGroupsArgs, "page"> = {},
    ) => {
      const result = await actor.itemGroups(userCtx(viewer), { page, ...args });
      return result.entries.map(
        ({ node }) =>
          [node.cellarId, node.group.lead.item.id, node.group.count] as const,
      );
    };

    it("lists my cellars and those I co-own, a group per cellar", async () => {
      await withTestDb(async (db) => {
        const { me, partner, friend, mine, shared, theirs, hidden } =
          await seedPeople(db);
        const wine = await seedWine(db, me, "Barolo");
        const beer = await seedNamedBeer(db, me, "Porter");
        await putIn(db, mine, me, wine, { added: "2026-01-01" });
        const lead = await putIn(db, mine, me, wine, { added: "2026-01-03" });
        await putIn(db, mine, me, wine, { empty: "2026-02-01", left: 0 });
        await putIn(db, shared, partner, wine, { added: "2026-01-02" });
        await putIn(db, shared, partner, beer, { added: "2026-01-01" });
        await putIn(db, theirs, friend, wine);
        await putIn(db, hidden, friend, wine);

        const actor = await collection(db, me);
        expect(await list(actor, me)).toEqual([
          [mine, wine.id, 2],
          [shared, wine.id, 1],
          [shared, beer.id, 1],
        ]);
        const all = await actor.itemGroups(userCtx(me), {
          page: pageArgs({ first: 1, offset: 1 }),
          status: "ALL",
        });
        expect(all).toMatchObject({
          totalCount: 4,
          bottleCount: 5,
          hasNextPage: true,
          meaning: "NOT_ASKED",
        });
        const finished = await actor.itemGroups(userCtx(me), {
          page,
          status: "EMPTY",
        });
        expect(finished.bottleCount).toBe(1);
        expect(await list(actor, me, { types: ["BEER"] })).toEqual([
          [shared, beer.id, 1],
        ]);
        const [first] = (await actor.itemGroups(userCtx(me), { page })).entries;
        expect(first?.node.group.lead.id).toBe(lead);
        expect(first?.node.group.bottleIds).toHaveLength(2);

        // On the next call of the same activation, no longer a co-owner.
        await uncoOwn(db, shared, me);
        expect(await list(actor, me)).toEqual([[mine, wine.id, 2]]);
      });
    });

    it("refuses anyone but the viewer it is keyed by, and bad arguments", async () => {
      await withTestDb(async (db) => {
        const { me, partner, friend, stranger } = await seedPeople(db);
        const actor = await collection(db, me);
        for (const other of [partner, friend, stranger, null]) {
          await expect(
            actor.itemGroups(userCtx(other), { page }),
          ).rejects.toBeInstanceOf(ForbiddenError);
        }
        for (const bad of [
          { status: "GONE" as never },
          { types: ["MEAD" as never] },
        ]) {
          await expect(
            actor.itemGroups(userCtx(me), { page, ...bad }),
          ).rejects.toBeInstanceOf(ValidationError);
        }
      });
    });

    it("OPEN is what openCounts counts", async () => {
      await withTestDb(async (db) => {
        const { me, mine } = await seedPeople(db);
        const wine = await seedWine(db, me);
        await putIn(db, mine, me, wine);
        const poured = await putIn(db, mine, me, wine, { left: 40 });
        const opened = await putIn(db, mine, me, wine, { open: "2026-01-01" });
        await putIn(db, mine, me, wine, { left: 0, empty: "2026-02-01" });
        const actor = await collection(db, me);
        const { entries, bottleCount } = await actor.itemGroups(userCtx(me), {
          page,
          status: "OPEN",
        });
        expect(bottleCount).toBe(2);
        expect([...(entries[0]?.node.group.bottleIds ?? [])].sort()).toEqual(
          [poured, opened].sort(),
        );
        const { openCounts } = await actor.stats(userCtx(me));
        expect(openCounts.byType.WINE).toBe(2);
      });
    });

    it("orders and searches one cellar exactly as CellarActor does", async () => {
      await withTestDb(async (db) => {
        const { me, partner, mine } = await seedPeople(db);
        const types = [
          "WINE",
          "BEER",
          "SPIRIT",
          "COFFEE",
          "SAKE",
          "TEA",
        ] as const;
        const items: ItemRef[] = [];
        for (const [n, type] of [...types, ...types].entries()) {
          const item = await seedItemOfType(db, type, me, `Drink ${n % 5}${n}`);
          items.push(item);
          if (n % 3 === 0) await seedItemReview(db, me, item, (n % 4) + 1);
          await seedItemReview(db, partner, item, 5);
          const bottle = await putIn(db, mine, me, item, {
            added: `2026-01-${String(20 - n)}`,
            ...(n % 4 === 1 ? { open: `2026-02-0${(n % 8) + 1}` } : {}),
            ...(n % 5 === 2
              ? { empty: `2026-03-0${(n % 7) + 1}`, left: 0 }
              : {}),
            ...(n % 2 === 0 ? { acquired: `2025-01-${String(10 + n)}` } : {}),
            ...(n === 7 ? { location: "Top rack" } : {}),
          });
          if (n % 3 === 1) {
            await seedCheckIn(db, {
              userId: me,
              item,
              cellarItemId: bottle,
              createdAt: `2026-04-${String(10 + n)}T00:00:00Z`,
            });
          }
        }
        for (const [n, name] of ["Zeta", "alpha", "Mid"].entries()) {
          const { rows } = await db.execute<{ id: string }>(sql`
            insert into public.brands (name)
            values (${`${name} ${randomUUID()}`})
            returning id
          `);
          await db.execute(sql`
            insert into public.item_brands (wine_id, brand_id, is_primary)
            values (${items[0]?.id}::uuid, ${rows[0]?.id}::uuid, ${n === 1})
          `);
        }
        await seedItemVector(db, items[4] as ItemRef, unitVector(0));

        const embed: EmbedQuery = async () => unitVector(0);
        const one = await activate(
          new CellarActor(...actorArgs(mine, db), embed),
        );
        const all = await collection(db, me, embed);
        const sorts = [null, ...CELLAR_ITEM_SORTS];
        for (const sort of sorts) {
          for (const search of [null, "Drink", "top rack"]) {
            const args = { page, status: "ALL" as const, sort, search };
            const expected = await one.itemGroups(userCtx(me), args);
            const actual = await all.itemGroups(userCtx(me), args);
            expect(
              actual.entries.map((entry) => entry.node.group),
              `${sort} ${search}`,
            ).toEqual(expected.entries.map((entry) => entry.node));
            expect(actual.meaning).toBe(expected.meaning);
            expect(actual.bottleCount).toBe(expected.bottleCount);
          }
        }
      });
    });

    it("searches by name when the model is out, and says so", async () => {
      await withTestDb(async (db) => {
        const { me, mine, shared } = await seedPeople(db);
        const barolo = await seedWine(db, me, "Barolo Riserva");
        const porter = await seedNamedBeer(db, me, "Porter");
        await putIn(db, mine, me, barolo);
        await putIn(db, shared, me, barolo);
        await putIn(db, shared, me, porter);
        const actor = await collection(db, me);
        const found = await actor.itemGroups(userCtx(me), {
          page,
          search: " barolo ",
        });
        expect(found).toMatchObject({ meaning: "UNAVAILABLE", totalCount: 2 });
        expect(found.entries.map(({ node }) => node.group.match)).toEqual([
          "NAME",
          "NAME",
        ]);
      });
    });
  });

  describe("drinkTonight", () => {
    const zone = { timeZone: "UTC" };
    /** `yyyy-mm-dd`, `n` days from now. */
    const inDays = (n: number): string =>
      new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const skip = async (
      db: DbOrTx,
      userId: string,
      item: ItemRef,
      until = "1 hour",
    ) => {
      await db.execute(sql`
        insert into public.drink_tonight_skips (user_id, item_type, item_id, until)
        values (${userId}::uuid, ${item.type}::item_type, ${item.id}::uuid,
                now() + ${until}::interval)
      `);
    };

    it("picks from my cellars and those I co-own, by my own stars", async () => {
      await withTestDb(async (db) => {
        const { me, partner, friend, mine, shared, theirs, hidden } =
          await seedPeople(db);
        const closing = await seedWine(db, me, "Closing");
        const rated = await seedNamedBeer(db, me, "Rated");
        const plain = await seedNamedBeer(db, me, "Plain");
        const poured = await seedItemOfType(db, "SPIRIT", me, "Poured");
        const tea = await seedItemOfType(db, "TEA", me, "Tea");
        await seedItemReview(db, me, rated, 4.5);
        await seedItemReview(db, me, poured, 4);
        await seedItemReview(db, me, tea, 5);
        await seedItemReview(db, partner, plain, 5);
        const until = inDays(10);
        const bottle = await putIn(db, shared, partner, closing, {
          until,
          acquired: "2025-05-05",
        });
        await putIn(db, shared, partner, closing, { until: inDays(500) });
        await putIn(db, shared, partner, closing, {
          empty: inDays(-3),
          left: 0,
        });
        await putIn(db, mine, me, rated);
        await putIn(db, mine, me, plain);
        await putIn(db, mine, me, tea);
        await putIn(db, mine, me, poured, { left: 50 });
        for (const [cellar, item] of [
          [theirs, await seedWine(db, friend)],
          [hidden, await seedWine(db, friend)],
        ] as const) {
          await putIn(db, cellar, friend, item, { until });
        }

        const actor = await collection(db, me);
        const { picks, skipped } = await actor.drinkTonight(userCtx(me), zone);
        expect(skipped).toBe(0);
        expect(picks.map((p) => [p.reason, p.bottle.item.id])).toEqual([
          ["CLOSING", closing.id],
          ["RATED", rated.id],
          ["RATED", poured.id],
        ]);
        expect(picks[0]).toMatchObject({
          cellarId: shared,
          sameHere: 2,
          rating: null,
          gotOn: "2025-05-05",
          until,
          untilSource: "user",
          bottle: { id: bottle, cellarId: shared, item: closing },
        });
        expect(
          (await actor.drinkTonight(userCtx(me), { ...zone, first: 1 })).picks,
        ).toHaveLength(2);

        await uncoOwn(db, shared, me);
        expect(
          (await actor.drinkTonight(userCtx(me), zone)).picks,
        ).toHaveLength(2);
      });
    });

    it("an opened bottle is judged by its kind's days open", async () => {
      await withTestDb(async (db) => {
        const { me, mine } = await seedPeople(db);
        const [fresh, past] = [
          await seedWine(db, me, "Fresh"),
          await seedWine(db, me, "Past"),
        ];
        await putIn(db, mine, me, fresh, { open: `${inDays(-4)}T12:00:00Z` });
        await putIn(db, mine, me, past, { open: `${inDays(-60)}T12:00:00Z` });
        const actor = await collection(db, me);
        const { picks } = await actor.drinkTonight(userCtx(me), zone);
        expect(picks.map((p) => [p.reason, p.bottle.item.id])).toEqual([
          ["OPEN", fresh.id],
        ]);
        expect(picks[0]?.openLifeUntilDays).toBeGreaterThan(0);
      });
    });

    it("a bottle with nothing left is not offered, and hides no full one", async () => {
      await withTestDb(async (db) => {
        const { me, mine } = await seedPeople(db);
        const [both, gone] = [
          await seedWine(db, me, "Both"),
          await seedWine(db, me, "Gone"),
        ];
        // The last pour writes 0% and leaves "Finished it?" to be answered.
        const open = `${inDays(-4)}T12:00:00Z`;
        await putIn(db, mine, me, both, { open, left: 0 });
        await putIn(db, mine, me, gone, { open, left: 0 });
        const full = await putIn(db, mine, me, both, { until: inDays(5) });
        const actor = await collection(db, me);
        const { picks } = await actor.drinkTonight(userCtx(me), zone);
        expect(picks.map((p) => [p.reason, p.bottle.id, p.sameHere])).toEqual([
          ["CLOSING", full, 1],
        ]);
      });
    });

    it("leaves out what I put away, for as long as it lasts, and counts it", async () => {
      await withTestDb(async (db) => {
        const { me, partner, mine } = await seedPeople(db);
        const [a, b, c] = [
          await seedWine(db, me, "A"),
          await seedWine(db, me, "B"),
          await seedWine(db, me, "C"),
        ];
        for (const item of [a, b, c]) {
          await putIn(db, mine, me, item, { until: inDays(5) });
        }
        await skip(db, me, a);
        await skip(db, me, b, "-1 second");
        await skip(db, partner, c);
        // One that is in no cellar still is one they can bring back.
        await skip(db, me, { type: "BEER", id: randomUUID() });
        const actor = await collection(db, me);
        const tonight = await actor.drinkTonight(userCtx(me), zone);
        expect(tonight.picks.map((p) => p.bottle.item.id)).toEqual([
          b.id,
          c.id,
        ]);
        expect(tonight.skipped).toBe(2);
      });
    });

    it("answers with no bottle at all, and still counts the skips", async () => {
      await withTestDb(async (db) => {
        const { me, mine } = await seedPeople(db);
        await skip(db, me, { type: "BEER", id: randomUUID() });
        const actor = await collection(db, me);
        const none = { picks: [], skipped: 1 };
        expect(await actor.drinkTonight(userCtx(me), zone)).toEqual(none);
        expect(
          await actor.drinkTonight(userCtx(me), { ...zone, cellarId: mine }),
        ).toEqual(none);
      });
    });

    it("narrows to a cellar's place, or to a cellar with none (R7)", async () => {
      await withTestDb(async (db) => {
        const { me, partner, friend, mine, shared, theirs, hidden } =
          await seedPeople(db);
        const home = await seedPlace(db, {
          name: "Home",
          lng: 2.35,
          lat: 48.86,
        });
        const away = await seedOwnedCellar(db, { createdById: me });
        for (const cellar of [mine, shared, theirs]) {
          await db.execute(sql`
            update public.cellars set place_id = ${home}::uuid
            where id = ${cellar}::uuid
          `);
        }
        const until = inDays(5);
        const item = {
          mine: await seedWine(db, me, "1"),
          shared: await seedWine(db, me, "2"),
          away: await seedWine(db, me, "3"),
          theirs: await seedWine(db, me, "4"),
        };
        await putIn(db, mine, me, item.mine, { until });
        await putIn(db, shared, partner, item.shared, { until });
        await putIn(db, away, me, item.away, { until });
        await putIn(db, theirs, friend, item.theirs, { until });

        const actor = await collection(db, me);
        const at = async (cellarId: string | null) =>
          (
            await actor.drinkTonight(userCtx(me), { ...zone, cellarId })
          ).picks.map((p) => p.cellarId);
        expect(await at(null)).toEqual([mine, shared, away]);
        expect(await at(mine)).toEqual([mine, shared]);
        expect(await at(shared.toUpperCase())).toEqual([mine, shared]);
        expect(await at(away)).toEqual([away]);
        // Seen, not mine: nothing to pour. Unseen and absent answer alike.
        expect(await at(theirs)).toEqual([]);
        for (const id of [hidden, randomUUID()]) {
          await expect(at(id)).rejects.toThrow(
            new NotFoundError(`CellarActor(${id}) has no row`),
          );
        }
        await uncoOwn(db, shared, me);
        await expect(at(shared)).rejects.toBeInstanceOf(NotFoundError);
      });
    });

    it("refuses anyone but the viewer it is keyed by, and bad arguments", async () => {
      await withTestDb(async (db) => {
        const { me, partner, friend, stranger } = await seedPeople(db);
        const actor = await collection(db, me);
        for (const other of [partner, friend, stranger, null]) {
          await expect(
            actor.drinkTonight(userCtx(other), zone),
          ).rejects.toBeInstanceOf(ForbiddenError);
        }
        for (const bad of [
          { first: 0 },
          { first: 21 },
          { first: 1.5 },
          { cellarId: "home" },
        ]) {
          await expect(
            actor.drinkTonight(userCtx(me), { ...zone, ...bad }),
          ).rejects.toBeInstanceOf(ValidationError);
        }
      });
    });
  });
});
