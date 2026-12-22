/**
 * `TierListActor` against a real Postgres (B7).
 *
 * What this file is built to prove, per §6 B7's acceptance list and the B7
 * workstream brief:
 *
 *   1. the three-branch visibility rule (no co-owner branch — §1.6/policy's
 *      module doc) holds for `get` and `items`, from all three viewpoints —
 *      owner, friend, stranger — at every privacy;
 *   2. `reorderBand` batch-renumbers the affected band(s) into clean
 *      sequential positions, including a cross-band move;
 *   3. a tier list holding both an item and a place round-trips correctly;
 *   4. reordering is safe under a concurrent second reorder of the same list,
 *      because Dapr guarantees one turn at a time per actor id — demonstrated
 *      both as "sequential turns compose correctly" and, in contrast, "two
 *      stale activations of the same id do not" (since D4 the second one's
 *      write is refused by the history log's unique `seq` rather than
 *      corrupting the board), which is exactly the failure mode the
 *      guarantee rules out in production.
 *
 * Also covered: `addItem`'s idempotency and natural-uniqueness conflict,
 * `removeItem`'s renumbering, and `generateInsights`'s throttle/min-item gate
 * plus the "insights enqueue on content change only" acceptance from §6 B7.
 */
import { randomUUID } from "node:crypto";
import type { Ctx, PermissionType } from "@cellar-assistant/contracts";
import {
  adminCtx,
  anonymousCtx,
  BudgetExceededError,
  ConflictError,
  ForbiddenError,
  NO_AI_CAPABILITIES,
  NotFoundError,
  pageArgs,
  systemCtx,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  outbox,
  tierListHistory,
  tierListItems,
  tierLists,
} from "@cellar-assistant/db";
import { and, eq, sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import { setAiCapabilities } from "../lib/ai/capabilities.ts";
import type { DbOrTx } from "../lib/db.ts";
import {
  activate,
  closeTestDb,
  refusalOf,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import type { InsightsGenerator } from "./tier-list-actor.ts";
import { cloneName, placeAmong, TierListActor } from "./tier-list-actor.ts";

const daprClient = (): DaprClient =>
  new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });

/** The fourth constructor argument (the insights seam) supplied per test, like `cellar-actor.test.ts` does for its embedder. */
const newTierListActor = (
  id: string,
  db: DbOrTx,
  generateInsights?: InsightsGenerator,
): TierListActor =>
  new TierListActor(daprClient(), new ActorId(id), db, generateInsights);

const page = pageArgs({ first: 50 });

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const seedTierList = async (
  db: DbOrTx,
  options: {
    createdById: string;
    privacy?: PermissionType;
    name?: string;
    insightsGeneratedAt?: Date | null;
    /** W3-15: a list takes only its kind; most cases here rank wines. */
    listType?: string;
  },
): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.tier_lists (id, name, created_by_id, privacy, insights_generated_at, list_type)
    values (${id}::uuid, ${options.name ?? "Tier List"}, ${options.createdById}::uuid,
            ${options.privacy ?? "PRIVATE"}::permission_type,
            ${options.insightsGeneratedAt?.toISOString() ?? null},
            ${options.listType ?? "wine"})
  `);
  return id;
};

const seedFriendship = async (
  db: DbOrTx,
  userId: string,
  friendId: string,
): Promise<void> => {
  await db.execute(sql`
    insert into public.friends (user_id, friend_id)
    values (${userId}::uuid, ${friendId}::uuid)
    on conflict do nothing
  `);
};

/** Cheapest real `ItemRef`-shaped seed: a `wines` row (mirrors `cellar-actor.test.ts`). */
const seedWine = async (
  db: DbOrTx,
  createdById: string,
  name = "Test Wine",
): Promise<string> => {
  await db.execute(
    sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
  );
  const onboardingId = randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${createdById}::uuid, 'WINE')
  `);
  const id = randomUUID();
  await db.execute(sql`
    insert into public.wines (id, name, created_by_id, vintage, style, item_onboarding_id)
    values (${id}::uuid, ${name}, ${createdById}::uuid, '2020-01-01', 'RED',
            ${onboardingId}::uuid)
  `);
  return id;
};

/** A minimal `places` row — `name`, `categories`, `location` are `NOT NULL`. */
const seedPlace = async (db: DbOrTx, name = "Test Place"): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.places (id, name, categories, location, source)
    values (
      ${id}::uuid, ${name}, ARRAY['bar']::text[],
      ST_SetSRID(ST_MakePoint(-122.4194, 37.7749), 4326)::geography,
      'overture'
    )
  `);
  return id;
};

/** Rows this tier list has *ever* enqueued, whatever their status. */
const outboxRowsFor = async (
  db: DbOrTx,
  tierListId: string,
): Promise<readonly { method: string }[]> =>
  db
    .select({ method: outbox.method })
    .from(outbox)
    .where(eq(outbox.targetId, tierListId));

/** Rows still queued — what the coalescing guard in `enqueueOutboxOnce` sees. */
const liveOutboxRowsFor = async (
  db: DbOrTx,
  tierListId: string,
): Promise<readonly { method: string }[]> =>
  db
    .select({ method: outbox.method })
    .from(outbox)
    .where(and(eq(outbox.targetId, tierListId), eq(outbox.status, "pending")));

const contentUpdatedAt = async (
  db: DbOrTx,
  tierListId: string,
): Promise<Date | null> => {
  const [row] = await db
    .select({ at: tierLists.contentUpdatedAt })
    .from(tierLists)
    .where(eq(tierLists.id, tierListId));
  return row?.at ?? null;
};

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("TierListActor (B7)", () => {
  afterAll(closeTestDb);

  it("is an entity actor per §8.3", () => {
    expect(TierListActor.category).toBe("entity");
  });

  /* ------------------------------------------------------------------ */
  /* Visibility: owner / friend / stranger, no co-owner branch           */
  /* ------------------------------------------------------------------ */

  describe("visibility (§1.6, minus the co-owner branch): get / items", () => {
    const matrix = [
      { privacy: "PUBLIC", owner: true, friend: true, stranger: true },
      { privacy: "FRIENDS", owner: true, friend: true, stranger: false },
      { privacy: "PRIVATE", owner: true, friend: false, stranger: false },
    ] as const;

    for (const row of matrix) {
      it(`${row.privacy}: owner=${row.owner} friend=${row.friend} stranger=${row.stranger}`, async () => {
        await withTestDb(async (db) => {
          const owner = await seedUser(db);
          const friend = await seedUser(db);
          const stranger = await seedUser(db);
          await seedFriendship(db, owner, friend);
          const tierListId = await seedTierList(db, {
            createdById: owner,
            privacy: row.privacy,
          });
          const actor = await activate(newTierListActor(tierListId, db));
          const wineId = await seedWine(db, owner);
          await actor.addItem(userCtx(owner, "seed-add"), {
            entry: { type: "WINE", id: wineId },
          });

          const viewers = [
            ["owner", owner, row.owner],
            ["friend", friend, row.friend],
            ["stranger", stranger, row.stranger],
          ] as const;

          for (const [label, viewerId, visible] of viewers) {
            const ctx = userCtx(viewerId, `r-${label}`);
            if (visible) {
              expect((await actor.get(ctx)).id, label).toBe(tierListId);
              expect(
                (await actor.items(ctx, page)).entries,
                label,
              ).toHaveLength(1);
            } else {
              await expect(actor.get(ctx)).rejects.toBeInstanceOf(
                NotFoundError,
              );
              await expect(actor.items(ctx, page)).rejects.toBeInstanceOf(
                NotFoundError,
              );
            }
          }
        });
      });
    }

    it("system and admin bypass the rule", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const admin = await seedUser(db);
        const tierListId = await seedTierList(db, {
          createdById: owner,
          privacy: "PRIVATE",
        });
        const actor = await activate(newTierListActor(tierListId, db));
        expect((await actor.get(systemCtx("r"))).id).toBe(tierListId);
        expect((await actor.get(adminCtx(admin, "r"))).id).toBe(tierListId);
      });
    });

    it("an anonymous viewer sees PUBLIC and nothing else", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const publicId = await seedTierList(db, {
          createdById: owner,
          privacy: "PUBLIC",
        });
        const privateId = await seedTierList(db, {
          createdById: owner,
          privacy: "PRIVATE",
        });
        const publicActor = await activate(newTierListActor(publicId, db));
        const privateActor = await activate(newTierListActor(privateId, db));
        const ctx = anonymousCtx("r");
        expect((await publicActor.get(ctx)).id).toBe(publicId);
        await expect(privateActor.get(ctx)).rejects.toBeInstanceOf(
          NotFoundError,
        );
      });
    });

    it("a friend may not write, even though they can see it", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, owner, friend);
        const tierListId = await seedTierList(db, {
          createdById: owner,
          privacy: "FRIENDS",
        });
        const actor = await activate(newTierListActor(tierListId, db));
        await expect(
          actor.update(userCtx(friend, "r"), { name: "Nope" }),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    });

    it("a stranger cannot even learn a PRIVATE list exists when writing to it", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const tierListId = await seedTierList(db, {
          createdById: owner,
          privacy: "PRIVATE",
        });
        const actor = await activate(newTierListActor(tierListId, db));
        await expect(
          actor.update(userCtx(stranger, "r"), { name: "Nope" }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* create / update / delete                                            */
  /* ------------------------------------------------------------------ */

  describe("create / update / delete", () => {
    it("creates with defaults and refuses a second create", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = randomUUID();
        const actor = await activate(newTierListActor(id, db));
        const created = await actor.create(userCtx(owner, "r"), {
          name: "  Bars I Love  ",
        });
        expect(created).toMatchObject({
          id,
          name: "Bars I Love",
          privacy: "PRIVATE",
          listType: "place",
          createdById: owner,
          itemCount: 0,
        });
        await expect(
          actor.create(userCtx(owner, "r2"), { name: "Again" }),
        ).rejects.toBeInstanceOf(ConflictError);
      });
    });

    it("update is creator-only and never touches content_updated_at or the outbox", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const before = await actor.get(userCtx(owner, "r0"));

        const updated = await actor.update(userCtx(owner, "r"), {
          name: "Renamed",
        });
        expect(updated.name).toBe("Renamed");
        // X16: the padlock is retired — Arrange replaced it — so the DTO no
        // longer carries it (the column stays until a contract migration).
        expect(updated).not.toHaveProperty("isEditingLocked");
        expect(updated.contentUpdatedAt).toBe(before.contentUpdatedAt);
        expect(await outboxRowsFor(db, id)).toHaveLength(0);
      });
    });

    it("delete is creator-only and cascades its items in one statement", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const outsider = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner);
        await actor.addItem(userCtx(owner, "r"), {
          entry: { type: "WINE", id: wineId },
        });

        await expect(
          actor.delete(userCtx(outsider, "r2")),
        ).rejects.toBeInstanceOf(NotFoundError);

        await actor.delete(userCtx(owner, "r3"));
        const rows = await db
          .select({ id: tierListItems.id })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, id));
        expect(rows).toHaveLength(0);
        const header = await db
          .select({ id: tierLists.id })
          .from(tierLists)
          .where(eq(tierLists.id, id));
        expect(header).toHaveLength(0);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* addItem                                                              */
  /* ------------------------------------------------------------------ */

  describe("addItem", () => {
    it("computes position from the cached band length, appending in order", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineA = await seedWine(db, owner, "A");
        const wineB = await seedWine(db, owner, "B");

        const first = await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineA },
          band: 3,
        });
        const second = await actor.addItem(userCtx(owner, "r2"), {
          entry: { type: "WINE", id: wineB },
          band: 3,
        });
        expect(first).toMatchObject({ band: 3, position: 0 });
        expect(second).toMatchObject({ band: 3, position: 1 });
      });
    });

    it("is idempotent on tierListItemId and refuses a duplicate entry", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner);
        const itemId = randomUUID();

        const first = await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineId },
          tierListItemId: itemId,
        });
        const redelivered = await actor.addItem(userCtx(owner, "r1b"), {
          entry: { type: "WINE", id: wineId },
          tierListItemId: itemId,
        });
        expect(redelivered).toEqual(first);

        // Same wine, a *different* row id: the table's own unique constraint
        // (`unique_wine_in_tier_list`), surfaced as ConflictError.
        await expect(
          actor.addItem(userCtx(owner, "r2"), {
            entry: { type: "WINE", id: wineId },
          }),
        ).rejects.toBeInstanceOf(ConflictError);

        const rows = await db
          .select({ id: tierListItems.id })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, id));
        expect(rows).toHaveLength(1);
      });
    });

    it("rejects a band outside 0-5", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner);
        await expect(
          actor.addItem(userCtx(owner, "r"), {
            entry: { type: "WINE", id: wineId },
            band: 6,
          }),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* W3-15 — the wrong kind, or no such item, is a typed refusal          */
  /* ------------------------------------------------------------------ */

  describe("addItem / addItems refuse what the list cannot hold (W3-15)", () => {
    const countRows = async (db: DbOrTx, tierListId: string) =>
      (
        await db
          .select({ id: tierListItems.id })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, tierListId))
      ).length;

    it("a wine on a place list is a ValidationError in plain words, and nothing is written", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, {
          createdById: owner,
          listType: "place",
        });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner);

        const refused = actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineId },
        });
        await expect(refused).rejects.toBeInstanceOf(ValidationError);
        await expect(refused).rejects.toThrow(
          "This list ranks places, so it can't take a wine.",
        );
        await expect(
          actor.addItems(userCtx(owner, "r2"), [
            { entry: { type: "WINE", id: wineId } },
          ]),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(await countRows(db, id)).toBe(0);
        expect(
          await db
            .select({ seq: tierListHistory.seq })
            .from(tierListHistory)
            .where(eq(tierListHistory.tierListId, id)),
        ).toEqual([]);
      });
    });

    it("an item that does not exist is NotFound, not the row's foreign key", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        await expect(
          actor.addItem(userCtx(owner, "r1"), {
            entry: { type: "WINE", id: randomUUID() },
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(await countRows(db, id)).toBe(0);
      });
    });

    it("a list made before list types, already holding the kind, still takes it", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, {
          createdById: owner,
          listType: "place",
        });
        const first = await seedWine(db, owner, "A");
        await db.insert(tierListItems).values({
          id: randomUUID(),
          tierListId: id,
          band: 3,
          position: 0,
          wineId: first,
        });
        const actor = await activate(newTierListActor(id, db));
        const second = await seedWine(db, owner, "B");
        await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: second },
        });
        expect(await countRows(db, id)).toBe(2);
      });
    });

    it("a friend's list refuses the add with no id in the message", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        await seedFriendship(db, owner, friend);
        const id = await seedTierList(db, {
          createdById: owner,
          privacy: "FRIENDS",
        });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, friend);
        const refused = actor.addItem(userCtx(friend, "r1"), {
          entry: { type: "WINE", id: wineId },
        });
        await expect(refused).rejects.toBeInstanceOf(ForbiddenError);
        await expect(refused).rejects.toThrow(
          "Only the list's owner can add to this list.",
        );
        expect(await countRows(db, id)).toBe(0);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Acceptance #3 — an item and a place round-trip correctly            */
  /* ------------------------------------------------------------------ */

  describe("items and places, both rankable", () => {
    it("holds one of each, resolved to the right TierListEntryRef", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        // An older free-text list type names no kind, so it holds both.
        const id = await seedTierList(db, {
          listType: "mixed",
          createdById: owner,
        });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner, "Ridge Monte Bello");
        const placeId = await seedPlace(db, "The Wine Bar");

        const wineItem = await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineId },
          band: 5,
        });
        const placeItem = await actor.addItem(userCtx(owner, "r2"), {
          entry: { type: "PLACE", id: placeId },
          band: 5,
          notes: "great patio",
        });

        expect(wineItem.entry).toEqual({ type: "WINE", id: wineId });
        expect(placeItem.entry).toEqual({ type: "PLACE", id: placeId });
        expect(placeItem.notes).toBe("great patio");

        // Round-trips through a fresh activation too, not just the cache
        // the writes left behind.
        const reactivated = await activate(newTierListActor(id, db));
        const fetched = await reactivated.items(userCtx(owner, "r3"), page);
        const entries = fetched.entries.map((e) => e.node.entry);
        expect(entries).toEqual(
          expect.arrayContaining([
            { type: "WINE", id: wineId },
            { type: "PLACE", id: placeId },
          ]),
        );
      });
    });
  });

  describe("places under review (X27)", () => {
    const makeUnshared = async (db: DbOrTx, creator: string, name: string) => {
      const id = await seedPlace(db, name);
      await db.execute(sql`
        update public.places
        set review_status = 'pending', created_by = ${creator}::uuid
        where id = ${id}::uuid
      `);
      return id;
    };

    it("a creator may rank their own pending place; anybody else naming it gets the NotFound an unknown id gets", async () => {
      await withTestDb(async (db) => {
        const creator = await seedUser(db);
        const stranger = await seedUser(db);
        const pending = await makeUnshared(db, creator, "Pending Bar");

        const mine = await activate(
          newTierListActor(
            await seedTierList(db, { listType: "place", createdById: creator }),
            db,
          ),
        );
        const added = await mine.addItem(userCtx(creator, "r1"), {
          entry: { type: "PLACE", id: pending },
        });
        expect(added.entry).toEqual({ type: "PLACE", id: pending });

        const theirs = await activate(
          newTierListActor(
            await seedTierList(db, {
              listType: "place",
              createdById: stranger,
            }),
            db,
          ),
        );
        const hidden = await theirs
          .addItem(userCtx(stranger, "r2"), {
            entry: { type: "PLACE", id: pending },
          })
          .catch((error: unknown) => error);
        const absentId = randomUUID();
        const absent = await theirs
          .addItem(userCtx(stranger, "r3"), {
            entry: { type: "PLACE", id: absentId },
          })
          .catch((error: unknown) => error);
        expect(hidden).toBeInstanceOf(NotFoundError);
        expect(absent).toBeInstanceOf(NotFoundError);
        expect(String((hidden as Error).message).replace(pending, "<id>")).toBe(
          String((absent as Error).message).replace(absentId, "<id>"),
        );
      });
    });

    it("a public list's entry for its creator's pending place is shown to the creator and silently left out for everyone else", async () => {
      await withTestDb(async (db) => {
        const creator = await seedUser(db);
        const stranger = await seedUser(db);
        const pending = await makeUnshared(db, creator, "Pending Bar");
        const shared = await seedPlace(db, "Shared Bar");
        const id = await seedTierList(db, {
          listType: "place",
          createdById: creator,
          privacy: "PUBLIC",
        });
        const actor = await activate(newTierListActor(id, db));
        for (const placeId of [pending, shared]) {
          await actor.addItem(userCtx(creator, `r-${placeId}`), {
            entry: { type: "PLACE", id: placeId },
          });
        }

        const forCreator = await actor.items(userCtx(creator, "r1"), page);
        expect(forCreator.entries.map((e) => e.node.entry.id).sort()).toEqual(
          [pending, shared].sort(),
        );
        const forStranger = await actor.items(userCtx(stranger, "r2"), page);
        expect(forStranger.entries.map((e) => e.node.entry.id)).toEqual([
          shared,
        ]);

        // …and the count agrees with the rows: "2 entries" over one row would
        // say a hidden place is on the list.
        expect((await actor.get(userCtx(creator, "r3"))).itemCount).toBe(2);
        expect((await actor.get(userCtx(stranger, "r4"))).itemCount).toBe(1);
        // F-85: the band counts agree with the rows the same way.
        expect((await actor.get(userCtx(creator, "r5"))).bandCounts).toEqual([
          2, 0, 0, 0, 0, 0,
        ]);
        expect((await actor.get(userCtx(stranger, "r6"))).bandCounts).toEqual([
          1, 0, 0, 0, 0, 0,
        ]);
      });
    });

    it("F-85: bandCounts holds one count per band, bottom (0) to top (5), past any page size", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, {
          listType: "place",
          createdById: owner,
        });
        const actor = await activate(newTierListActor(id, db));
        const layout: Array<[band: number, n: number]> = [
          [5, 3],
          [3, 1],
          [0, 2],
        ];
        for (const [band, n] of layout) {
          for (let i = 0; i < n; i += 1) {
            const placeId = await seedPlace(db, `Bar ${band}-${i}`);
            await actor.addItem(userCtx(owner, `r-${band}-${i}`), {
              entry: { type: "PLACE", id: placeId },
              band,
            });
          }
        }
        const dto = await actor.get(userCtx(owner, "read"));
        expect(dto.bandCounts).toEqual([2, 0, 0, 1, 0, 3]);
        expect(dto.bandCounts.reduce((a, b) => a + b, 0)).toBe(dto.itemCount);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* getShared — the X17 public share page                               */
  /* ------------------------------------------------------------------ */

  describe("getShared (X17): PUBLIC only, the same answer for every caller", () => {
    it("describes a PUBLIC list's entries for an anonymous caller", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db, { displayName: "Riley" });
        const id = await seedTierList(db, {
          listType: "mixed",
          createdById: owner,
          privacy: "PUBLIC",
          name: "Fridge beers",
        });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner, "Ridge Monte Bello");
        const placeId = await seedPlace(db, "The Wine Bar");
        await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineId },
          band: 5,
          notes: "the benchmark",
        });
        await actor.addItem(userCtx(owner, "r2"), {
          entry: { type: "PLACE", id: placeId },
          band: 3,
        });
        // A public photo of the wine, and a newer private one that must lose.
        const publicFile = randomUUID();
        const privateFile = randomUUID();
        for (const [fileId, isPublic] of [
          [publicFile, true],
          [privateFile, false],
        ] as const) {
          await db.execute(sql`
            insert into public.files (id, bucket, key, uploaded_by, verified_at)
            values (${fileId}::uuid, 'cellar-files', ${`item-image/${fileId}`},
                    ${owner}::uuid, now())
          `);
          await db.execute(sql`
            insert into public.item_image (file_id, user_id, wine_id, is_public, created_at)
            values (${fileId}::uuid, ${owner}::uuid, ${wineId}::uuid, ${isPublic},
                    now() + ${isPublic ? "0 seconds" : "1 minute"}::interval)
          `);
        }

        const shared = await actor.getShared(anonymousCtx("r-anon"));
        expect(shared).toMatchObject({
          id,
          name: "Fridge beers",
          privacy: "PUBLIC",
          ownerDisplayName: "Riley",
        });
        expect(shared.entries).toEqual([
          expect.objectContaining({
            band: 5,
            entryType: "WINE",
            entryId: wineId,
            name: "Ridge Monte Bello",
            notes: "the benchmark",
            imageFileId: publicFile,
          }),
          expect.objectContaining({
            band: 3,
            entryType: "PLACE",
            entryId: placeId,
            name: "The Wine Bar",
            imageFileId: null,
          }),
        ]);
        // Nothing viewer-relative or internal crosses.
        const serialised = JSON.stringify(shared);
        expect(serialised).not.toContain(owner);
        expect(serialised).not.toContain(privateFile);
        expect(shared).not.toHaveProperty("aiInsights");
      });
    });

    it("START-21: gives a place's kind and street, but only one everyone can see", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, {
          listType: "place",
          createdById: owner,
          privacy: "PUBLIC",
        });
        const shown = await seedPlace(db, "The Wine Bar");
        const own = await seedPlace(db, "My Back Garden");
        await db.execute(sql`
          update public.places
          set street_address = '12 State St', locality = 'Madison'
          where id in (${shown}::uuid, ${own}::uuid)
        `);
        await db.execute(sql`
          update public.places
          set review_status = 'pending', created_by = ${owner}::uuid
          where id = ${own}::uuid
        `);
        const actor = await activate(newTierListActor(id, db));
        for (const [placeId, band] of [
          [shown, 5],
          [own, 4],
        ] as const) {
          await actor.addItem(userCtx(owner, "r"), {
            entry: { type: "PLACE", id: placeId },
            band,
          });
        }
        const read = (await actor.getShared(anonymousCtx("r"))).entries;
        expect(read).toEqual([
          expect.objectContaining({
            name: "The Wine Bar",
            category: "bar",
            streetAddress: "12 State St",
          }),
          expect.objectContaining({
            name: null,
            location: null,
            category: null,
            streetAddress: null,
          }),
        ]);
        expect(JSON.stringify(read)).not.toContain("Back Garden");
      });
    });

    it("never prints an email-shaped display name", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db, { displayName: "riley@example.com" });
        const id = await seedTierList(db, {
          createdById: owner,
          privacy: "PUBLIC",
        });
        const actor = await activate(newTierListActor(id, db));
        expect(
          (await actor.getShared(anonymousCtx("r"))).ownerDisplayName,
        ).toBeNull();
      });
    });

    it.each(["PRIVATE", "FRIENDS"] as const)(
      "%s: refused to everyone — owner and friend included — exactly as a missing list",
      async (privacy) => {
        await withTestDb(async (db) => {
          const owner = await seedUser(db);
          const friend = await seedUser(db);
          await seedFriendship(db, owner, friend);
          await seedFriendship(db, friend, owner);
          const id = await seedTierList(db, { createdById: owner, privacy });
          const absent = randomUUID();
          const missing = await refusalOf(
            async () =>
              (await activate(newTierListActor(absent, db))).getShared(
                anonymousCtx("r"),
              ),
            absent,
          );
          for (const ctx of [
            anonymousCtx("r"),
            userCtx(owner, "r"),
            userCtx(friend, "r"),
          ]) {
            const refused = await refusalOf(
              async () =>
                (await activate(newTierListActor(id, db))).getShared(ctx),
              id,
            );
            expect(refused).toEqual(missing);
          }
          // The signed-in path is unchanged: the owner still reads it there.
          const actor = await activate(newTierListActor(id, db));
          await expect(actor.get(userCtx(owner, "r"))).resolves.toMatchObject({
            id,
          });
        });
      },
    );
  });

  /* ------------------------------------------------------------------ */
  /* removeItem — renumbers what remains                                 */
  /* ------------------------------------------------------------------ */

  describe("removeItem", () => {
    it("closes the gap it leaves in its band", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        const items = [];
        for (const wineId of wines) {
          items.push(
            await actor.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 2,
            }),
          );
        }
        // positions 0, 1, 2 — remove the middle one.
        const middle = items[1];
        if (middle === undefined) throw new Error("fixture");
        await actor.removeItem(userCtx(owner, "r"), middle.id);

        const remaining = await actor.items(userCtx(owner, "r2"), page);
        const positions = remaining.entries
          .map((e) => e.node)
          .sort((a, b) => a.position - b.position)
          .map((n) => ({ id: n.id, position: n.position }));
        expect(positions).toEqual([
          { id: items[0]?.id, position: 0 },
          { id: items[2]?.id, position: 1 },
        ]);
      });
    });
  });

  it("DESK-17: a drink in two cellars names the one that still has a bottle", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const id = await seedTierList(db, {
        createdById: owner,
        listType: "wine",
      });
      const both = await seedWine(db, owner, "In both");
      const finished = await seedWine(db, owner, "Finished");
      const [stocked, empty] = [randomUUID(), randomUUID()];
      await db.execute(sql`
        insert into public.cellars (id, name, created_by_id)
        values (${stocked}::uuid, 'Stocked', ${owner}::uuid),
               (${empty}::uuid, 'Empty', ${owner}::uuid)
      `);
      await db.execute(sql`
        insert into public.cellar_items
          (cellar_id, created_by, wine_id, empty_at, updated_at)
        values
          (${stocked}::uuid, ${owner}::uuid, ${both}::uuid, null, now() - interval '1 day'),
          (${empty}::uuid, ${owner}::uuid, ${both}::uuid, now(), now()),
          (${empty}::uuid, ${owner}::uuid, ${finished}::uuid, now(), now())
      `);
      const actor = await activate(newTierListActor(id, db));
      const rows = await actor.addSuggestions(userCtx(owner, "r"));
      const cellarOf = (wineId: string) =>
        rows.find((row) => row.entry.id === wineId)?.cellarName;
      expect(cellarOf(both)).toBe("Stocked");
      // Nothing left anywhere: the row says "Finished", with its last cellar.
      expect(cellarOf(finished)).toBe("Empty");
    });
  });

  /* ------------------------------------------------------------------ */
  /* Acceptance #2 — reorderBand batch-renumbers the affected band(s)    */
  /* ------------------------------------------------------------------ */

  describe("placeAmong (R-20)", () => {
    /** The rule as first written: every slot counted afresh. */
    const bySlot = (
      current: readonly string[],
      seen: readonly string[],
      moved: string,
    ): string[] => {
      const others = current.filter((id) => id !== moved);
      const goal = seen.indexOf(moved);
      const known = seen.filter((id) => id === moved || others.includes(id));
      const at = known.indexOf(moved);
      const misplaced = (slot: number): number =>
        others.filter((id, index) => {
          const rank = seen.indexOf(id);
          return rank !== -1 && rank < goal !== index < slot;
        }).length;
      const beside = (slot: number): number =>
        Number(at > 0 && others[slot - 1] === known[at - 1]) +
        Number(at < known.length - 1 && others[slot] === known[at + 1]);
      let best = 0;
      for (let slot = 1; slot <= others.length; slot += 1) {
        const fewer = misplaced(best) - misplaced(slot);
        if (fewer > 0 || (fewer === 0 && beside(slot) > beside(best))) {
          best = slot;
        }
      }
      return others.toSpliced(best, 0, moved);
    };

    /** Repeatable draws in [0, below) (mulberry32). */
    const drawsFrom = (seed: number) => {
      let state = seed;
      return (below: number): number => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) % below;
      };
    };

    it("puts the row where the slot-by-slot count did, on random bands", () => {
      const draw = drawsFrom(20);
      const shuffled = (ids: readonly string[]) => {
        const out = [...ids];
        for (let i = out.length - 1; i > 0; i -= 1) {
          const j = draw(i + 1);
          [out[i], out[j]] = [out[j] ?? "", out[i] ?? ""];
        }
        return out;
      };
      for (let round = 0; round < 3000; round += 1) {
        const ids = Array.from({ length: 1 + draw(12) }, (_, i) => `r${i}`);
        // Each side lacks some of the other's rows: added, or gone, meanwhile.
        const some = () => ids.filter(() => draw(5) > 0);
        const current = draw(2) === 0 ? some() : shuffled(some());
        const moved = ids[draw(ids.length)] ?? "";
        const kept = some().filter((id) => id !== moved);
        const seen = draw(2) === 0 ? kept : shuffled(kept);
        seen.splice(draw(seen.length + 1), 0, moved);
        expect(placeAmong(current, seen, moved), `round ${round}`).toEqual(
          bySlot(current, seen, moved),
        );
      }
    });

    it("places a row among 1,000 in milliseconds", () => {
      const current = Array.from({ length: 1000 }, () => randomUUID());
      const moved = current[0] ?? "";
      const seen = [...current.slice(1), moved];
      // The best of five, so a busy machine is not what is measured. It was
      // over a second.
      const took = Array.from({ length: 5 }, () => {
        const from = performance.now();
        expect(placeAmong(current, seen, moved).at(-1)).toBe(moved);
        return performance.now() - from;
      });
      expect(Math.min(...took)).toBeLessThan(100);
    });
  });

  describe("reorderBand", () => {
    /* RESILIENCE-21: with `movedId`, only that row moves. */
    const seedBeers = async (db: DbOrTx) => {
      const owner = await seedUser(db);
      const id = await seedTierList(db, {
        createdById: owner,
        privacy: "PUBLIC",
      });
      const actor = await activate(newTierListActor(id, db));
      const ctx = userCtx(owner, "r");
      const name = new Map<string, string>();
      const ids: Record<string, string> = {};
      for (const letter of ["A", "B", "C", "D"]) {
        const wineId = await seedWine(db, owner, letter);
        const row = await actor.addItem(ctx, {
          entry: { type: "WINE", id: wineId },
          band: 3,
        });
        name.set(row.id, letter);
        ids[letter] = row.id;
      }
      const of = (letters: string) =>
        [...letters].map((letter) => ids[letter] ?? "");
      const order = async () =>
        (await actor.items(ctx, page)).entries
          .map(({ node }) => `${name.get(node.id)}${node.band}`)
          .join(" ");
      return { actor, ctx, of, order };
    };

    it("RESILIENCE-21: two devices each move an entry, and both moves are kept", async () => {
      await withTestDb(async (db) => {
        const { actor, ctx, of, order } = await seedBeers(db);
        // One device takes D to the top; the other, still showing A B C D,
        // moves A down one. An old client sends its whole stale order.
        await actor.reorderBand(ctx, 3, of("DABC"), of("D")[0]);
        await actor.reorderBand(ctx, 3, of("BACD"), of("A")[0]);
        expect(await order()).toBe("D3 B3 A3 C3");
        // The same across bands: C goes up a band on one device, B goes to
        // the end on the other, whose order still holds C.
        await actor.reorderBand(ctx, 4, of("C"), of("C")[0]);
        await actor.reorderBand(ctx, 3, of("DACB"), of("B")[0]);
        expect(await order()).toBe("C4 D3 A3 B3");
      });
    });

    it("RESILIENCE-21: a tie between two slots goes the way the entry was moved", async () => {
      await withTestDb(async (db) => {
        const { actor, ctx, of, order } = await seedBeers(db);
        await actor.reorderBand(ctx, 3, of("BACD"), of("A")[0]);
        // C goes up past B on a device still showing A B C D.
        await actor.reorderBand(ctx, 3, of("ACBD"), of("C")[0]);
        expect(await order()).toBe("C3 B3 A3 D3");
      });
    });

    it("RESILIENCE-21: a neighbour deleted meanwhile is passed over; a deleted moved entry is refused", async () => {
      await withTestDb(async (db) => {
        const { actor, ctx, of, order } = await seedBeers(db);
        await actor.removeItem(ctx, of("B")[0] ?? "");
        await actor.reorderBand(ctx, 3, of("BDAC"), of("D")[0]);
        expect(await order()).toBe("D3 A3 C3");
        await expect(
          actor.reorderBand(ctx, 3, of("ABCD"), of("B")[0]),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(await order()).toBe("D3 A3 C3");
      });
    });

    it("RESILIENCE-21: naming the moved entry does not let a stranger move it", async () => {
      await withTestDb(async (db) => {
        const { actor, of, order } = await seedBeers(db);
        const stranger = await seedUser(db);
        await expect(
          actor.reorderBand(userCtx(stranger, "r"), 3, of("DABC"), of("D")[0]),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(await order()).toBe("A3 B3 C3 D3");
      });
    });

    it("H5-49: a swap of neighbours names the row the caller moved", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const ctx = userCtx(owner, "r");
        const rows = [];
        for (const name of ["A", "B", "C"]) {
          const wineId = await seedWine(db, owner, name);
          rows.push(
            await actor.addItem(ctx, {
              entry: { type: "WINE", id: wineId },
              band: 3,
            }),
          );
        }
        const [a, b, c] = rows.map((row) => row.id);
        // Move down on A: A and B swap. Read alone, B "moved up".
        await actor.reorderBand(ctx, 3, [b ?? "", a ?? "", c ?? ""], a);
        expect((await actor.editHistory(ctx))?.undo).toMatchObject({
          kind: "MOVE",
          entryName: "A",
        });
        // Without the caller's word the history still guesses the riser.
        await actor.reorderBand(ctx, 3, [b ?? "", c ?? "", a ?? ""]);
        expect((await actor.editHistory(ctx))?.undo).toMatchObject({
          kind: "MOVE",
          entryName: "C",
        });
      });
    });

    it("renumbers a within-band reorder to clean sequential positions", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        const items = [];
        for (const wineId of wines) {
          items.push(
            await actor.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 4,
            }),
          );
        }
        const [a, b, c] = items;
        if (a === undefined || b === undefined || c === undefined) {
          throw new Error("fixture");
        }
        // Reverse the order: C, A, B.
        const result = await actor.reorderBand(userCtx(owner, "r"), 4, [
          c.id,
          a.id,
          b.id,
        ]);

        const positions = result.items
          .slice()
          .sort((x, y) => x.position - y.position)
          .map((n) => ({ id: n.id, band: n.band, position: n.position }));
        // PASTED PROOF (acceptance #2): resulting positions after reorder.
        console.log(
          "reorderBand (within-band) resulting positions:",
          JSON.stringify(positions, null, 2),
        );
        expect(positions).toEqual([
          { id: c.id, band: 4, position: 0 },
          { id: a.id, band: 4, position: 1 },
          { id: b.id, band: 4, position: 2 },
        ]);
      });
    });

    it("moves an item across bands and renumbers both the source and destination band", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wines = await Promise.all(
          ["S0", "S1", "S2", "D0"].map((n) => seedWine(db, owner, n)),
        );
        const [s0, s1, s2, d0] = wines;
        if (
          s0 === undefined ||
          s1 === undefined ||
          s2 === undefined ||
          d0 === undefined
        ) {
          throw new Error("fixture");
        }
        // Band 1 ("source"): three items, positions 0,1,2.
        const source = [];
        for (const wineId of [s0, s1, s2]) {
          source.push(
            await actor.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 1,
            }),
          );
        }
        // Band 3 ("destination"): one item, position 0.
        const dest0 = await actor.addItem(userCtx(owner, "add-d0"), {
          entry: { type: "WINE", id: d0 },
          band: 3,
        });

        const middle = source[1];
        if (middle === undefined) throw new Error("fixture");
        // Move band-1's middle item into band 3, at the front.
        const destResult = await actor.reorderBand(userCtx(owner, "r"), 3, [
          middle.id,
          dest0.id,
        ]);

        const destPositions = destResult.items
          .slice()
          .sort((x, y) => x.position - y.position)
          .map((n) => ({ id: n.id, band: n.band, position: n.position }));
        const sourcePage = await actor.items(userCtx(owner, "r2"), page);
        const sourcePositions = sourcePage.entries
          .map((e) => e.node)
          .filter((n) => n.band === 1)
          .sort((x, y) => x.position - y.position)
          .map((n) => ({ id: n.id, band: n.band, position: n.position }));

        // PASTED PROOF (acceptance #2): both affected bands after a cross-band move.
        console.log(
          "reorderBand (cross-band move) destination band:",
          JSON.stringify(destPositions, null, 2),
        );
        console.log(
          "reorderBand (cross-band move) source band (renumbered):",
          JSON.stringify(sourcePositions, null, 2),
        );

        expect(destPositions).toEqual([
          { id: middle.id, band: 3, position: 0 },
          { id: dest0.id, band: 3, position: 1 },
        ]);
        // s0 and s2 remain in band 1, renumbered 0,1 with their relative order kept.
        expect(sourcePositions).toEqual([
          { id: source[0]?.id, band: 1, position: 0 },
          { id: source[2]?.id, band: 1, position: 1 },
        ]);
      });
    });

    /**
     * W4 mutant T4. `#writePositions` skips a row already at its target
     * `(band, position)`; weakening that to "already at its target position"
     * survived the whole suite, because every cross-band move above lands at
     * an index different from the one it left. Here it does not: X leaves
     * position 0 of band 2 for position 0 of band 5, so only the band differs
     * — and a skip that ignored the band left X where it was, reported
     * nothing moved, and bumped nothing.
     */
    it("moves an item to another band at the same index", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner, "X");
        const x = await actor.addItem(userCtx(owner, "add-x"), {
          entry: { type: "WINE", id: wineId },
          band: 2,
        });
        expect({ band: x.band, position: x.position }).toEqual({
          band: 2,
          position: 0,
        });
        const epoch = new Date(0);
        await db
          .update(tierLists)
          .set({ contentUpdatedAt: epoch })
          .where(eq(tierLists.id, id));

        const result = await actor.reorderBand(userCtx(owner, "r"), 5, [x.id]);

        expect(result.items.map((n) => [n.id, n.band, n.position])).toEqual([
          [x.id, 5, 0],
        ]);
        const [row] = await db
          .select({
            band: tierListItems.band,
            position: tierListItems.position,
          })
          .from(tierListItems)
          .where(eq(tierListItems.id, x.id));
        expect(row).toEqual({ band: 5, position: 0 });
        expect((await contentUpdatedAt(db, id))?.getTime()).toBeGreaterThan(0);
      });
    });

    /** Review W4 #3: the cached ids are lowercase; an uppercase copy is the same row. */
    it("reads uppercase item ids as the rows they name", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const items = [];
        for (const name of ["A", "B", "C"]) {
          const wineId = await seedWine(db, owner, name);
          items.push(
            await actor.addItem(userCtx(owner, `add-${name}`), {
              entry: { type: "WINE", id: wineId.toUpperCase() },
              band: 0,
            }),
          );
        }
        const [a, b, c] = items;
        if (a === undefined || b === undefined || c === undefined) {
          throw new Error("fixture");
        }

        const reordered = await actor.reorderBand(userCtx(owner, "r"), 0, [
          c.id.toUpperCase(),
          a.id.toUpperCase(),
          b.id.toUpperCase(),
        ]);
        expect(
          reordered.items
            .slice()
            .sort((x, y) => x.position - y.position)
            .map((n) => [n.id, n.position]),
        ).toEqual([
          [c.id, 0],
          [a.id, 1],
          [b.id, 2],
        ]);

        expect(
          await actor.removeItem(userCtx(owner, "r2"), a.id.toUpperCase()),
        ).toMatchObject({ id: a.id });
        const left = (await actor.items(userCtx(owner, "r3"), page)).entries
          .map((e) => e.node)
          .sort((x, y) => x.position - y.position)
          .map((n) => [n.id, n.position]);
        expect(left).toEqual([
          [c.id, 0],
          [b.id, 1],
        ]);
      });
    });

    it("rejects orderedIds that drop a current band member by omission", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wines = await Promise.all(
          ["A", "B"].map((n) => seedWine(db, owner, n)),
        );
        const items = [];
        for (const wineId of wines) {
          items.push(
            await actor.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 0,
            }),
          );
        }
        const [a] = items;
        if (a === undefined) throw new Error("fixture");
        await expect(
          actor.reorderBand(userCtx(owner, "r"), 0, [a.id]),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });

    it("rejects duplicates, unknown ids, and an empty list", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        const wineId = await seedWine(db, owner);
        const item = await actor.addItem(userCtx(owner, "r"), {
          entry: { type: "WINE", id: wineId },
          band: 0,
        });

        await expect(
          actor.reorderBand(userCtx(owner, "r2"), 0, [item.id, item.id]),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.reorderBand(userCtx(owner, "r3"), 0, []),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.reorderBand(userCtx(owner, "r4"), 0, [randomUUID()]),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Acceptance #4 — concurrent reorder safety                           */
  /* ------------------------------------------------------------------ */

  describe("concurrent reorder safety — Dapr's one-turn-per-actor-id guarantee", () => {
    it("two reorders of the same list, run as sequential turns on one activation, compose correctly", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        // ONE actor instance — exactly what Dapr guarantees exists for a
        // given actor id at any moment: never two live activations racing.
        const actor = await activate(newTierListActor(id, db));
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        const items = [];
        for (const wineId of wines) {
          items.push(
            await actor.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 2,
            }),
          );
        }
        const [a, b, c] = items;
        if (a === undefined || b === undefined || c === undefined) {
          throw new Error("fixture");
        }

        // "Concurrent" from the caller's point of view — two reorder requests
        // arrive close together — but Dapr serialises them into two turns on
        // this one activation. `reorderBand` has no lock of its own; it reads
        // `this.requireAggregate()` (the in-memory cache) each time, and the
        // second call only sees a consistent picture because `reload()` ran
        // at the end of the first turn before the second could start. Two
        // `await`s in sequence is precisely what that serialisation looks
        // like from the caller's side.
        await actor.reorderBand(userCtx(owner, "r1"), 2, [c.id, b.id, a.id]);
        const second = await actor.reorderBand(userCtx(owner, "r2"), 2, [
          a.id,
          c.id,
          b.id,
        ]);

        const positions = second.items
          .slice()
          .sort((x, y) => x.position - y.position)
          .map((n) => ({ id: n.id, position: n.position }));
        console.log(
          "two sequential turns, final positions:",
          JSON.stringify(positions, null, 2),
        );
        expect(positions).toEqual([
          { id: a.id, position: 0 },
          { id: c.id, position: 1 },
          { id: b.id, position: 2 },
        ]);

        // And the database agrees — no lost update, no duplicate position.
        const rows = await db
          .select({ id: tierListItems.id, position: tierListItems.position })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, id));
        expect(rows.map((r) => r.position).sort()).toEqual([0, 1, 2]);
      });
    });

    it("shows why the guarantee matters: a second, stale activation's write is refused, not merged", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );

        // Seed through one activation, as usual.
        const seeder = await activate(newTierListActor(id, db));
        const items = [];
        for (const wineId of wines) {
          items.push(
            await seeder.addItem(userCtx(owner, `add-${wineId}`), {
              entry: { type: "WINE", id: wineId },
              band: 0,
            }),
          );
        }
        const [a, b, c] = items;
        if (a === undefined || b === undefined || c === undefined) {
          throw new Error("fixture");
        }

        // This is the scenario Dapr's placement guarantee exists to prevent:
        // TWO live activations of `TierListActor(id)` at once, each holding
        // its own stale in-memory copy of the aggregate loaded *before*
        // either has written anything. In production this cannot happen —
        // Dapr places exactly one activation per actor id and serialises
        // every call into it.
        const stale1 = await activate(newTierListActor(id, db));
        const stale2 = await activate(newTierListActor(id, db));

        // Both computed their reorder from the *same* pre-write snapshot.
        await stale1.reorderBand(userCtx(owner, "r1"), 0, [c.id, b.id, a.id]);

        // Before D4, stale2's write landed: `#writePositions` skips a row
        // its own stale cache already shows in place, so `c` kept stale1's
        // position 0 while `b` was written to 0 too — two rows sharing one
        // position, the invariant `reorderBand` exists to keep. Every
        // recorded edit now also appends `tier_list_history` row
        // `lastSeq + 1`, and `(tier_list_id, seq)` is unique: stale2's
        // snapshot names the same next `seq` stale1 just took, so its whole
        // transaction is refused instead of merged. The log is not a
        // substitute for the guarantee (`update` writes no history), but a
        // stale edit now fails loudly rather than corrupting the board.
        await expect(
          stale2.reorderBand(userCtx(owner, "r2"), 0, [b.id, a.id, c.id]),
        ).rejects.toBeInstanceOf(ConflictError);

        const rows = await db
          .select({ id: tierListItems.id, position: tierListItems.position })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, id))
          .orderBy(tierListItems.position);
        expect(rows).toEqual([
          { id: c.id, position: 0 },
          { id: b.id, position: 1 },
          { id: a.id, position: 2 },
        ]);

        // The refusal also rebuilt stale2's cache, so it is not wedged: the
        // retry computes from the list as it now is, and lands cleanly.
        await stale2.reorderBand(userCtx(owner, "r3"), 0, [b.id, a.id, c.id]);
        const retried = await db
          .select({ id: tierListItems.id, position: tierListItems.position })
          .from(tierListItems)
          .where(eq(tierListItems.tierListId, id))
          .orderBy(tierListItems.position);
        expect(retried).toEqual([
          { id: b.id, position: 0 },
          { id: a.id, position: 1 },
          { id: c.id, position: 2 },
        ]);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* generateInsights + "enqueue on content change only"                 */
  /* ------------------------------------------------------------------ */

  describe("generateInsights", () => {
    it("is delivered by the outbox only — a request may not call it directly", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));
        await expect(
          actor.generateInsights(userCtx(owner, "r")),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    });

    it("skips under the minimum-item gate without calling the generator", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        let called = false;
        const actor = await activate(
          newTierListActor(id, db, async () => {
            called = true;
            return {};
          }),
        );
        const wineId = await seedWine(db, owner);
        await actor.addItem(userCtx(owner, "r"), {
          entry: { type: "WINE", id: wineId },
        });

        const result = await actor.generateInsights(systemCtx("r2"));
        expect(result).toMatchObject({ tierListId: id, skipped: true });
        expect(result.reason).toMatch(/fewer than/);
        expect(called).toBe(false);
      });
    });

    it("skips under the 24h throttle without calling the generator", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const recentlyGenerated = new Date(Date.now() - 60_000); // 1 minute ago
        const id = await seedTierList(db, {
          createdById: owner,
          insightsGeneratedAt: recentlyGenerated,
        });
        let called = false;
        const actor = await activate(
          newTierListActor(id, db, async () => {
            called = true;
            return {};
          }),
        );
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        for (const wineId of wines) {
          await actor.addItem(userCtx(owner, `add-${wineId}`), {
            entry: { type: "WINE", id: wineId },
          });
        }

        const result = await actor.generateInsights(systemCtx("r"));
        expect(result).toMatchObject({
          tierListId: id,
          skipped: true,
          reason: "throttled",
        });
        expect(called).toBe(false);
      });
    });

    it("calls the injected generator and writes ai_insights when eligible", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(
          newTierListActor(id, db, async (_ctx, input) => ({
            summary: `${input.entries.length} items ranked`,
          })),
        );
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        for (const wineId of wines) {
          await actor.addItem(userCtx(owner, `add-${wineId}`), {
            entry: { type: "WINE", id: wineId },
          });
        }

        const result = await actor.generateInsights(systemCtx("r"));
        expect(result).toEqual({
          tierListId: id,
          skipped: false,
          reason: "generated",
        });
        const dto = await actor.get(userCtx(owner, "r2"));
        expect(dto.aiInsights).toEqual({ summary: "3 items ranked" });
        expect(dto.insightsGeneratedAt).not.toBeNull();
      });
    });

    it("has no AI provider wired by default (documents the B7 scope boundary)", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db)); // default generator
        const wines = await Promise.all(
          ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
        );
        for (const wineId of wines) {
          await actor.addItem(userCtx(owner, `add-${wineId}`), {
            entry: { type: "WINE", id: wineId },
          });
        }
        await expect(
          actor.generateInsights(systemCtx("r")),
        ).rejects.toBeInstanceOf(ConflictError);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* N07: insightsStatus                                                  */
  /* ------------------------------------------------------------------ */

  describe("insightsStatus (N07)", () => {
    const withInsightsAvailable = async <T>(
      available: boolean,
      run: () => Promise<T>,
    ): Promise<T> => {
      setAiCapabilities({
        ...NO_AI_CAPABILITIES,
        tierListInsights: available,
      });
      try {
        return await run();
      } finally {
        setAiCapabilities(NO_AI_CAPABILITIES);
      }
    };

    const seedThree = async (
      db: DbOrTx,
      actor: TierListActor,
      owner: string,
    ): Promise<void> => {
      const wines = await Promise.all(
        ["A", "B", "C"].map((n) => seedWine(db, owner, n)),
      );
      for (const wineId of wines) {
        await actor.addItem(userCtx(owner, `add-${wineId}`), {
          entry: { type: "WINE", id: wineId },
        });
      }
    };

    it("goes NOT_ENOUGH_ENTRIES → PENDING → READY, never a guess", async () => {
      await withInsightsAvailable(true, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const id = await seedTierList(db, { createdById: owner });
          const actor = await activate(
            newTierListActor(id, db, async () => ({ summary: "ok" })),
          );
          const viewer = userCtx(owner, "read");
          expect((await actor.get(viewer)).insightsStatus).toBe(
            "NOT_ENOUGH_ENTRIES",
          );

          await seedThree(db, actor, owner);
          expect(await actor.get(viewer)).toMatchObject({
            insightsStatus: "PENDING",
            insightsFailureReason: null,
          });

          await actor.generateInsights(systemCtx("deliver"));
          expect((await actor.get(viewer)).insightsStatus).toBe("READY");
        }),
      );
    });

    it("is UNAVAILABLE, not PENDING, when no AI provider is installed", async () => {
      await withInsightsAvailable(false, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const id = await seedTierList(db, { createdById: owner });
          const actor = await activate(newTierListActor(id, db));
          await seedThree(db, actor, owner);
          expect((await actor.get(userCtx(owner, "r"))).insightsStatus).toBe(
            "UNAVAILABLE",
          );
        }),
      );
    });

    it("records a failed attempt with its reason and retry time, and still fails the delivery", async () => {
      await withInsightsAvailable(true, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const id = await seedTierList(db, { createdById: owner });
          const refusal = new BudgetExceededError(
            "per-user cap reached",
            "USER_CAP",
            new Date(Date.now() + 30 * 60_000).toISOString(),
          );
          const actor = await activate(
            newTierListActor(id, db, async () => {
              throw refusal;
            }),
          );
          await seedThree(db, actor, owner);

          await expect(
            actor.generateInsights(systemCtx("deliver")),
          ).rejects.toBe(refusal);
          expect(await actor.get(userCtx(owner, "r"))).toMatchObject({
            insightsStatus: "FAILED",
            insightsFailureReason: "USER_CAP",
            insightsRetryAt: refusal.retryAt,
          });

          const [row] = await db
            .select({ failure: tierLists.insightsFailure })
            .from(tierLists)
            .where(eq(tierLists.id, id));
          expect(row?.failure).toMatch(/^BUDGET_EXCEEDED\[USER_CAP\]: /);
        }),
      );
    });

    it("tells only the creator that their own allowance ran out", async () => {
      await withInsightsAvailable(true, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const stranger = await seedUser(db);
          const id = await seedTierList(db, {
            createdById: owner,
            privacy: "PUBLIC",
          });
          const actor = await activate(
            newTierListActor(id, db, async () => {
              throw new BudgetExceededError(
                "per-user cap reached",
                "USER_CAP",
                new Date(Date.now() + 30 * 60_000).toISOString(),
              );
            }),
          );
          await seedThree(db, actor, owner);
          await expect(
            actor.generateInsights(systemCtx("deliver")),
          ).rejects.toBeInstanceOf(BudgetExceededError);

          // The creator's usage window is theirs: another viewer sees a
          // failure, with no reason and no time read off it.
          expect(await actor.get(userCtx(stranger, "r"))).toMatchObject({
            insightsStatus: "FAILED",
            insightsFailureReason: null,
            insightsRetryAt: null,
          });
          expect(
            (await actor.get(userCtx(owner, "r"))).insightsFailureReason,
          ).toBe("USER_CAP");
        }),
      );
    });

    it("clears the failure when a later attempt succeeds", async () => {
      await withInsightsAvailable(true, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const id = await seedTierList(db, { createdById: owner });
          let fail = true;
          const actor = await activate(
            newTierListActor(id, db, async () => {
              if (fail) throw new ConflictError("unreachable");
              return { summary: "ok" };
            }),
          );
          await seedThree(db, actor, owner);
          await expect(
            actor.generateInsights(systemCtx("one")),
          ).rejects.toBeInstanceOf(ConflictError);
          fail = false;
          await actor.generateInsights(systemCtx("two"));
          expect(await actor.get(userCtx(owner, "r"))).toMatchObject({
            insightsStatus: "READY",
            insightsFailureReason: null,
            insightsRetryAt: null,
          });
        }),
      );
    });

    it("a change inside the 24h throttle queues the refresh for when it lifts", async () => {
      await withInsightsAvailable(true, () =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const generatedAt = new Date(Date.now() - 60 * 60_000); // an hour ago
          const id = await seedTierList(db, {
            createdById: owner,
            insightsGeneratedAt: generatedAt,
          });
          const actor = await activate(
            newTierListActor(id, db, async () => ({ summary: "ok" })),
          );
          await seedThree(db, actor, owner);
          // The rows the adds queued have been delivered: this is that
          // delivery, arriving inside the throttle.
          await db
            .update(outbox)
            .set({ status: "delivered" })
            .where(eq(outbox.targetId, id));

          const result = await actor.generateInsights(systemCtx("deliver"));
          expect(result.reason).toBe("throttled");

          const [deferred] = await db
            .select({ runAfter: outbox.runAfter })
            .from(outbox)
            .where(and(eq(outbox.targetId, id), eq(outbox.status, "pending")));
          const lifts = generatedAt.getTime() + 24 * 60 * 60_000;
          expect(
            Math.abs((deferred?.runAfter.getTime() ?? 0) - lifts),
          ).toBeLessThan(60_000);

          const dto = await actor.get(userCtx(owner, "r"));
          expect(dto.insightsStatus).toBe("PENDING");
          expect(Date.parse(dto.insightsRetryAt ?? "")).toBe(lifts);
        }),
      );
    });
  });

  /* ------------------------------------------------------------------ */
  /* SV-A (L12): requestInsights — the open-time trigger                 */
  /* ------------------------------------------------------------------ */

  describe("requestInsights (SV-A, L12)", () => {
    const withInsights = async <T>(run: () => Promise<T>): Promise<T> => {
      setAiCapabilities({ ...NO_AI_CAPABILITIES, tierListInsights: true });
      try {
        return await run();
      } finally {
        setAiCapabilities(NO_AI_CAPABILITIES);
      }
    };

    /**
     * A list of `n` entries that was never asked for insights — what a list
     * created before the auto-write existed looks like: IDLE.
     */
    const seedIdleList = async (
      db: DbOrTx,
      owner: string,
      n: number,
      privacy: PermissionType = "PRIVATE",
    ): Promise<{ id: string; actor: TierListActor }> => {
      const id = await seedTierList(db, { createdById: owner, privacy });
      const seeder = await activate(newTierListActor(id, db));
      for (let i = 0; i < n; i += 1) {
        const wineId = await seedWine(db, owner, `W${i}`);
        await seeder.addItem(userCtx(owner, `add-${wineId}`), {
          entry: { type: "WINE", id: wineId },
        });
      }
      await db.delete(outbox).where(eq(outbox.targetId, id));
      await db
        .update(tierLists)
        .set({ insightsRequestedAt: null })
        .where(eq(tierLists.id, id));
      return { id, actor: await activate(newTierListActor(id, db)) };
    };

    const attributionOf = async (db: DbOrTx, id: string) =>
      db
        .select({ attributedTo: outbox.attributedTo, method: outbox.method })
        .from(outbox)
        .where(and(eq(outbox.targetId, id), eq(outbox.status, "pending")));

    it("asks once from IDLE, attributed to the owner, and is a no-op when asked again", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const { id, actor } = await seedIdleList(db, owner, 3);
          const me = userCtx(owner, "open");
          expect((await actor.get(me)).insightsStatus).toBe("IDLE");

          const first = await actor.requestInsights(me);
          expect(first.insightsStatus).toBe("PENDING");
          // Attributed to the owner: the delivery's reservation is booked to
          // them, which is how it counts against their allowance.
          expect(await attributionOf(db, id)).toEqual([
            { attributedTo: owner, method: "generateInsights" },
          ]);

          const again = await actor.requestInsights(me);
          expect(again.insightsStatus).toBe("PENDING");
          expect(await liveOutboxRowsFor(db, id)).toHaveLength(1);
        }),
      );
    });

    it("is a no-op under three entries and once insights exist", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const me = userCtx(owner, "open");
          const short = await seedIdleList(db, owner, 2);
          expect((await short.actor.requestInsights(me)).insightsStatus).toBe(
            "NOT_ENOUGH_ENTRIES",
          );
          expect(await outboxRowsFor(db, short.id)).toEqual([]);

          const done = await seedIdleList(db, owner, 3);
          await db
            .update(tierLists)
            .set({
              aiInsights: { summary: "ok" },
              insightsGeneratedAt: new Date(),
            })
            .where(eq(tierLists.id, done.id));
          const ready = await activate(newTierListActor(done.id, db));
          expect((await ready.requestInsights(me)).insightsStatus).toBe(
            "READY",
          );
          expect(await outboxRowsFor(db, done.id)).toEqual([]);
        }),
      );
    });

    it("refuses anybody but the owner, and writes nothing for them", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const stranger = await seedUser(db);
          const visible = await seedIdleList(db, owner, 3, "PUBLIC");
          await expect(
            visible.actor.requestInsights(userCtx(stranger, "open")),
          ).rejects.toBeInstanceOf(ForbiddenError);
          const hidden = await seedIdleList(db, owner, 3, "PRIVATE");
          await expect(
            hidden.actor.requestInsights(userCtx(stranger, "open")),
          ).rejects.toBeInstanceOf(NotFoundError);
          await expect(
            visible.actor.requestInsights(anonymousCtx("anon")),
          ).rejects.toThrow();
          expect(await outboxRowsFor(db, visible.id)).toEqual([]);
          expect(await outboxRowsFor(db, hidden.id)).toEqual([]);
          expect(
            (await visible.actor.get(userCtx(owner, "r"))).insightsStatus,
          ).toBe("IDLE");
        }),
      );
    });
  });

  /* ------------------------------------------------------------------ */
  /* F-86: rewriteInsights — a fresh write once READY                    */
  /* ------------------------------------------------------------------ */

  describe("rewriteInsights (F-86)", () => {
    const withInsights = async <T>(run: () => Promise<T>): Promise<T> => {
      setAiCapabilities({ ...NO_AI_CAPABILITIES, tierListInsights: true });
      try {
        return await run();
      } finally {
        setAiCapabilities(NO_AI_CAPABILITIES);
      }
    };

    /** A list of three wines whose insights were written just now: READY. */
    const seedReadyList = async (db: DbOrTx, owner: string) => {
      let calls = 0;
      const generator: InsightsGenerator = async () => {
        calls += 1;
        return { summary: `take ${calls}` };
      };
      const id = await seedTierList(db, { createdById: owner });
      const actor = await activate(newTierListActor(id, db, generator));
      for (const name of ["A", "B", "C"]) {
        const wineId = await seedWine(db, owner, name);
        await actor.addItem(userCtx(owner, `add-${wineId}`), {
          entry: { type: "WINE", id: wineId },
        });
      }
      await actor.generateInsights(systemCtx("first"));
      await db.delete(outbox).where(eq(outbox.targetId, id));
      const reopen = () => activate(newTierListActor(id, db, generator));
      return { id, actor, calls: () => calls, reopen };
    };

    const pendingRowsOf = async (db: DbOrTx, id: string) =>
      db
        .select({
          payload: outbox.payload,
          attributedTo: outbox.attributedTo,
        })
        .from(outbox)
        .where(and(eq(outbox.targetId, id), eq(outbox.status, "pending")));

    it("asks for a fresh write from READY, inside the daily throttle, attributed to the owner", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const { id, actor, calls } = await seedReadyList(db, owner);
          const me = userCtx(owner, "rewrite");
          expect((await actor.get(me)).insightsStatus).toBe("READY");
          expect(calls()).toBe(1);

          const asked = await actor.rewriteInsights(me);
          expect(asked.insightsStatus).toBe("PENDING");
          expect(await pendingRowsOf(db, id)).toEqual([
            { payload: { rewrite: true }, attributedTo: owner },
          ]);

          // The delivery carries the rewrite, so the throttle does not skip it.
          const result = await actor.generateInsights(systemCtx("deliver"), {
            rewrite: true,
          });
          expect(result).toMatchObject({ skipped: false, reason: "generated" });
          expect(calls()).toBe(2);
          const after = await actor.get(me);
          expect(after.insightsStatus).toBe("READY");
          expect(after.aiInsights).toEqual({ summary: "take 2" });

          // A plain redelivery inside the throttle still skips.
          expect(
            await actor.generateInsights(systemCtx("again")),
          ).toMatchObject({ skipped: true, reason: "throttled" });
          expect(calls()).toBe(2);
        }),
      );
    });

    it("turns a refresh already waiting out the throttle into the rewrite, leaving one row", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const seeded = await seedReadyList(db, owner);
          const { id } = seeded;
          // An edit inside the throttle: the delivery defers to tomorrow.
          await db
            .update(tierLists)
            .set({ contentUpdatedAt: new Date(Date.now() + 1000) })
            .where(eq(tierLists.id, id));
          const actor = await seeded.reopen();
          await actor.generateInsights(systemCtx("throttled"));
          expect(await pendingRowsOf(db, id)).toHaveLength(1);

          await actor.rewriteInsights(userCtx(owner, "rewrite"));
          const rows = await pendingRowsOf(db, id);
          expect(rows).toHaveLength(1);
          expect(rows[0]?.payload).toEqual({ rewrite: true });
          const [due] = await db
            .select({ runAfter: outbox.runAfter })
            .from(outbox)
            .where(and(eq(outbox.targetId, id), eq(outbox.status, "pending")));
          expect((due?.runAfter ?? new Date(0)).getTime()).toBeLessThanOrEqual(
            Date.now() + 1000,
          );
        }),
      );
    });

    it("H5-106: rewrites from FAILED over an earlier read, owner only; FAILED with no read stays a no-op", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const stranger = await seedUser(db);
          const seeded = await seedReadyList(db, owner);
          await db
            .update(tierLists)
            .set({
              privacy: "PUBLIC",
              // The read an hour ago, the failed try a minute ago.
              insightsGeneratedAt: new Date(Date.now() - 3_600_000),
              insightsRequestedAt: new Date(Date.now() - 120_000),
              insightsFailedAt: new Date(Date.now() - 60_000),
            })
            .where(eq(tierLists.id, seeded.id));
          const actor = await seeded.reopen();
          const me = userCtx(owner, "rewrite");
          expect((await actor.get(me)).insightsStatus).toBe("FAILED");

          await expect(
            actor.rewriteInsights(userCtx(stranger, "r")),
          ).rejects.toBeInstanceOf(ForbiddenError);
          expect(await pendingRowsOf(db, seeded.id)).toEqual([]);

          const asked = await actor.rewriteInsights(me);
          expect(asked.insightsStatus).toBe("PENDING");
          expect(await pendingRowsOf(db, seeded.id)).toEqual([
            { payload: { rewrite: true }, attributedTo: owner },
          ]);

          // The same failure with no earlier read: nothing to rewrite.
          await db.delete(outbox).where(eq(outbox.targetId, seeded.id));
          await db
            .update(tierLists)
            .set({
              aiInsights: null,
              insightsGeneratedAt: null,
              insightsRequestedAt: new Date(Date.now() - 120_000),
              insightsFailedAt: new Date(Date.now() - 60_000),
            })
            .where(eq(tierLists.id, seeded.id));
          const bare = await seeded.reopen();
          expect((await bare.get(me)).insightsStatus).toBe("FAILED");
          // LISTS-18: with no read to fall back on, Try again asks for one.
          expect((await bare.rewriteInsights(me)).insightsStatus).toBe(
            "PENDING",
          );
          expect(await pendingRowsOf(db, seeded.id)).toHaveLength(1);
        }),
      );
    });

    it("is a no-op unless READY, and refuses anybody but the owner", async () => {
      await withInsights(() =>
        withTestDb(async (db) => {
          const owner = await seedUser(db);
          const stranger = await seedUser(db);
          const id = await seedTierList(db, {
            createdById: owner,
            privacy: "PUBLIC",
          });
          const empty = await activate(newTierListActor(id, db));
          expect(
            (await empty.rewriteInsights(userCtx(owner, "r"))).insightsStatus,
          ).toBe("NOT_ENOUGH_ENTRIES");
          expect(await outboxRowsFor(db, id)).toEqual([]);

          const ready = await seedReadyList(db, owner);
          await db
            .update(tierLists)
            .set({ privacy: "PUBLIC" })
            .where(eq(tierLists.id, ready.id));
          const reopened = await ready.reopen();
          await expect(
            reopened.rewriteInsights(userCtx(stranger, "r")),
          ).rejects.toBeInstanceOf(ForbiddenError);
          expect(await outboxRowsFor(db, ready.id)).toEqual([]);
        }),
      );
    });
  });

  describe("insights enqueue on content change only (§6 B7)", () => {
    it("addItem and removeItem enqueue generateInsights; update does not", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));

        expect(await outboxRowsFor(db, id)).toHaveLength(0);

        await actor.update(userCtx(owner, "r0"), { name: "Renamed" });
        expect(await outboxRowsFor(db, id)).toHaveLength(0);

        const wineA = await seedWine(db, owner, "A");
        const added = await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineA },
        });
        expect(await outboxRowsFor(db, id)).toHaveLength(1);

        await actor.removeItem(userCtx(owner, "r2"), added.id);

        const rows = await outboxRowsFor(db, id);
        expect(rows.every((r) => r.method === "generateInsights")).toBe(true);
      });
    });

    /**
     * The queue is one global FIFO drained serially, so rows one request
     * enqueues sit ahead of every other user's work. These two tests are the
     * bound on how many of them one request can produce.
     */
    it("a no-op reorderBand enqueues nothing and does not bump content_updated_at", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));

        const ids: string[] = [];
        for (const name of ["A", "B", "C"]) {
          const wine = await seedWine(db, owner, name);
          const item = await actor.addItem(userCtx(owner, `add-${name}`), {
            entry: { type: "WINE", id: wine },
          });
          ids.push(item.id);
        }
        // Drain what the three `addItem` calls queued, so the coalescing guard
        // below is not what is being measured.
        await db.execute(
          sql`update public.outbox set status = 'delivered' where target_id = ${id}`,
        );
        const before = await contentUpdatedAt(db, id);
        expect(await liveOutboxRowsFor(db, id)).toHaveLength(0);

        // `orderedIds` is the order the band is already in. Nothing moves.
        for (let i = 0; i < 30; i += 1) {
          await actor.reorderBand(userCtx(owner, `noop-${i}`), 0, ids);
        }

        // Thirty calls, no row moved, so: no outbox row and no content bump.
        // Before this fix each call enqueued one — thirty rows out of no state
        // change at all, and `MAX_ROOT_FIELDS` (30) is what one POST holds.
        expect(await liveOutboxRowsFor(db, id)).toHaveLength(0);
        expect(await contentUpdatedAt(db, id)).toEqual(before);
      });
    });

    it("thirty real reorders leave one live generateInsights row, not thirty", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));

        const ids: string[] = [];
        for (const name of ["A", "B", "C"]) {
          const wine = await seedWine(db, owner, name);
          const item = await actor.addItem(userCtx(owner, `add-${name}`), {
            entry: { type: "WINE", id: wine },
          });
          ids.push(item.id);
        }
        await db.execute(
          sql`update public.outbox set status = 'delivered' where target_id = ${id}`,
        );

        const order = [...ids];
        for (let i = 0; i < 30; i += 1) {
          order.push(order.shift() ?? "");
          await actor.reorderBand(userCtx(owner, `real-${i}`), 0, order);
        }

        // Every one of the thirty really did move rows, and every one bumped
        // `content_updated_at`. They still share one queued delivery, because
        // `generateInsights` recomputes from the aggregate at delivery time:
        // thirty rows would do the work of one and occupy thirty slots.
        const live = await liveOutboxRowsFor(db, id);
        expect(live).toHaveLength(1);
        expect(live[0]?.method).toBe("generateInsights");
      });
    });

    it("enqueues again once the queued delivery is no longer pending", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));

        const wineA = await seedWine(db, owner, "A");
        await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineA },
        });
        expect(await liveOutboxRowsFor(db, id)).toHaveLength(1);

        await db.execute(
          sql`update public.outbox set status = 'delivered' where target_id = ${id}`,
        );

        const wineB = await seedWine(db, owner, "B");
        await actor.addItem(userCtx(owner, "r2"), {
          entry: { type: "WINE", id: wineB },
        });
        // Coalescing bounds the *queue*, it does not drop work: once the
        // delivery is out of `pending`, the next change queues its own row.
        expect(await liveOutboxRowsFor(db, id)).toHaveLength(1);
        expect(await outboxRowsFor(db, id)).toHaveLength(2);
      });
    });

    it("does not let a row already `delivering` swallow a later change", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const id = await seedTierList(db, { createdById: owner });
        const actor = await activate(newTierListActor(id, db));

        const wineA = await seedWine(db, owner, "A");
        await actor.addItem(userCtx(owner, "r1"), {
          entry: { type: "WINE", id: wineA },
        });
        // The drainer has claimed it and is running `generateInsights` right
        // now — so it read the aggregate *before* the change below.
        await db.execute(
          sql`update public.outbox set status = 'delivering' where target_id = ${id}`,
        );

        const wineB = await seedWine(db, owner, "B");
        await actor.addItem(userCtx(owner, "r2"), {
          entry: { type: "WINE", id: wineB },
        });

        expect(await liveOutboxRowsFor(db, id)).toHaveLength(1);
        expect(await outboxRowsFor(db, id)).toHaveLength(2);
      });
    });
  });
});

/* -------------------------------------------------------------------------- */
/* Concealment: a stranger's private tier list and none answer alike           */
/* -------------------------------------------------------------------------- */

/**
 * Every method a stranger can reach, on a PRIVATE tier list and on an id that
 * names nothing: the same `{ code, message }`, id aside. `generateInsights`
 * used to read the row before checking the caller — `Forbidden` for a real
 * id, `NotFound` for a made-up one — and answers `Forbidden` for both now.
 */
describe.skipIf(skip)("TierListActor concealment", () => {
  afterAll(closeTestDb);

  const ENTRY = "00000000-0000-4000-8000-00000000abcd";
  const CALLS: readonly [
    string,
    string,
    (actor: TierListActor, ctx: Ctx) => Promise<unknown>,
  ][] = [
    ["get", "NOT_FOUND", (actor, ctx) => actor.get(ctx)],
    ["getShared", "NOT_FOUND", (actor, ctx) => actor.getShared(ctx)],
    ["items", "NOT_FOUND", (actor, ctx) => actor.items(ctx, page)],
    ["update", "NOT_FOUND", (actor, ctx) => actor.update(ctx, { name: "x" })],
    ["delete", "NOT_FOUND", (actor, ctx) => actor.delete(ctx)],
    ["addItem", "NOT_FOUND", (actor, ctx) => actor.addItem(ctx, {} as never)],
    ["removeItem", "NOT_FOUND", (actor, ctx) => actor.removeItem(ctx, ENTRY)],
    [
      "reorderBand",
      "NOT_FOUND",
      (actor, ctx) => actor.reorderBand(ctx, 3, [ENTRY]),
    ],
    ["editHistory", "NOT_FOUND", (actor, ctx) => actor.editHistory(ctx)],
    ["undo", "NOT_FOUND", (actor, ctx) => actor.undo(ctx, 1)],
    ["redo", "NOT_FOUND", (actor, ctx) => actor.redo(ctx, 1)],
    [
      "generateInsights",
      "FORBIDDEN",
      (actor, ctx) => actor.generateInsights(ctx),
    ],
  ];

  it.each(CALLS)("%s", async (_method, code, call) => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const stranger = userCtx(await seedUser(db), "r-stranger");
      const real = await seedTierList(db, {
        createdById: owner,
        privacy: "PRIVATE",
      });
      const absent = randomUUID();

      const hidden = await refusalOf(
        async () => call(await activate(newTierListActor(real, db)), stranger),
        real,
      );
      const missing = await refusalOf(
        async () =>
          call(await activate(newTierListActor(absent, db)), stranger),
        absent,
      );
      expect(hidden).toEqual(missing);
      expect(hidden.code).toBe(code);
    });
  });
});

/* -------------------------------------------------------------------------- */
/* D4 — the edit history: every edit recorded, Undo and Redo replayed         */
/* -------------------------------------------------------------------------- */

describe.skipIf(skip)("TierListActor edit history (D4)", () => {
  afterAll(closeTestDb);

  /** Where every entry stands, as `band:name` per band in order. */
  const board = async (actor: TierListActor, ctx: Ctx) => {
    const rows = (await actor.items(ctx, page)).entries.map((e) => e.node);
    return rows
      .slice()
      .sort((a, b) => b.band - a.band || a.position - b.position)
      .map((row) => `${row.band}:${row.position}:${row.entry.id}`);
  };

  const setup = async (db: DbOrTx, names = ["A", "B", "C"]) => {
    const owner = await seedUser(db);
    const id = await seedTierList(db, { createdById: owner });
    const actor = await activate(newTierListActor(id, db));
    const wines = [];
    for (const name of names) wines.push(await seedWine(db, owner, name));
    return { owner, id, actor, wines, ctx: userCtx(owner, "r-owner") };
  };

  /** Undo / Redo the way the page does: naming the step its history shows. */
  const undoTop = async (actor: TierListActor, ctx: Ctx) =>
    actor.undo(ctx, (await actor.editHistory(ctx))?.undo?.seq ?? -1);
  const redoTop = async (actor: TierListActor, ctx: Ctx) =>
    actor.redo(ctx, (await actor.editHistory(ctx))?.redo?.seq ?? -1);

  it("a stale tab cannot undo or redo an edit it never saw (expectedSeq)", async () => {
    await withTestDb(async (db) => {
      const { id, actor, wines, ctx } = await setup(db);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      // Tab A reads the history: its Undo button names edit 1.
      const tabA = await actor.editHistory(ctx);
      expect(tabA?.undo?.seq).toBe(1);

      // Tab B (another device) adds a second wine — edit 2.
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[1] ?? "" } });
      const logBefore = await db
        .select({ seq: tierListHistory.seq })
        .from(tierListHistory)
        .where(eq(tierListHistory.tierListId, id));

      // Tab A's Undo still names edit 1. It used to take back edit 2.
      const refused = await actor.undo(ctx, tabA?.undo?.seq ?? 0).then(
        () => null,
        (error: unknown) => error,
      );
      expect(refused).toBeInstanceOf(ConflictError);
      expect(refused).toMatchObject({ reason: "TIER_LIST_HISTORY_MOVED" });
      // Nothing written: both wines still ranked, no UNDO row.
      expect(await board(actor, ctx)).toHaveLength(2);
      expect(
        await db
          .select({ seq: tierListHistory.seq })
          .from(tierListHistory)
          .where(eq(tierListHistory.tierListId, id)),
      ).toHaveLength(logBefore.length);

      // Naming the edit on top works, and Redo is held to the same rule.
      const step = await actor.undo(ctx, 2);
      expect(step.applied).toMatchObject({ seq: 2, kind: "ADD" });
      expect(step.history.redo?.seq).toBe(2);
      await expect(actor.redo(ctx, 1)).rejects.toMatchObject({
        code: "CONFLICT",
        reason: "TIER_LIST_HISTORY_MOVED",
      });
      await expect(actor.redo(ctx, 2)).resolves.toMatchObject({
        applied: { seq: 2 },
      });
      // An undo naming no step at all is malformed, not a conflict.
      for (const bad of [0, -1, 1.5, Number.NaN, "2" as never]) {
        await expect(actor.undo(ctx, bad)).rejects.toBeInstanceOf(
          ValidationError,
        );
      }
    });
  });

  it("records every edit, and nothing for a no-op reorder", async () => {
    await withTestDb(async (db) => {
      const { id, actor, wines, ctx } = await setup(db);
      const added = [];
      for (const wineId of wines) {
        added.push(
          await actor.addItem(ctx, { entry: { type: "WINE", id: wineId } }),
        );
      }
      const ids = added.map((row) => row.id);
      await actor.reorderBand(ctx, 0, ids); // already in this order
      await actor.reorderBand(ctx, 5, [ids[2] ?? ""]);
      await actor.removeItem(ctx, ids[0] ?? "");

      const log = await db
        .select({ seq: tierListHistory.seq, kind: tierListHistory.kind })
        .from(tierListHistory)
        .where(eq(tierListHistory.tierListId, id))
        .orderBy(tierListHistory.seq);
      expect(log).toEqual([
        { seq: 1, kind: "ADD" },
        { seq: 2, kind: "ADD" },
        { seq: 3, kind: "ADD" },
        { seq: 4, kind: "MOVE" },
        { seq: 5, kind: "REMOVE" },
      ]);
      const history = await actor.editHistory(ctx);
      expect(history).toMatchObject({
        editCount: 5,
        undo: {
          seq: 5,
          kind: "REMOVE",
          entry: { type: "WINE", id: wines[0] },
          entryName: "A",
          fromBand: 0,
          toBand: null,
        },
        redo: null,
      });
    });
  });

  it("undoes and redoes a removal, back at its own place and id", async () => {
    await withTestDb(async (db) => {
      const { actor, wines, ctx } = await setup(db);
      const rows = [];
      for (const wineId of wines) {
        rows.push(
          await actor.addItem(ctx, {
            entry: { type: "WINE", id: wineId },
            band: 3,
            notes: wineId === wines[1] ? "the middle one" : null,
          }),
        );
      }
      const middle = rows[1];
      if (middle === undefined) throw new Error("fixture");
      const before = await board(actor, ctx);
      await actor.removeItem(ctx, middle.id);
      expect(await board(actor, ctx)).toHaveLength(2);

      const step = await undoTop(actor, ctx);
      expect(step.applied).toMatchObject({ kind: "REMOVE", entryName: "B" });
      expect(step.history.redo).toMatchObject({ kind: "REMOVE" });
      expect(await board(actor, ctx)).toEqual(before);
      const restored = (await actor.items(ctx, page)).entries.find(
        (e) => e.node.id === middle.id,
      );
      expect(restored?.node.notes).toBe("the middle one");

      await redoTop(actor, ctx);
      expect(await board(actor, ctx)).toEqual(
        before
          .filter((cell) => !cell.endsWith(String(wines[1])))
          .map((cell, index) => cell.replace(/^3:\d+:/, `3:${index}:`)),
      );
    });
  });

  it("H5-187: removeItem returns its edit's seq, which undo takes as is", async () => {
    await withTestDb(async (db) => {
      const { actor, wines, ctx } = await setup(db);
      const rows = [];
      for (const wineId of wines) {
        rows.push(
          await actor.addItem(ctx, { entry: { type: "WINE", id: wineId } }),
        );
      }
      const middle = rows[1];
      if (middle === undefined) throw new Error("fixture");
      const before = await board(actor, ctx);

      // The wrong user cannot remove, and so writes no edit to undo.
      const stranger = await seedUser(db);
      const lastBefore = (await actor.editHistory(ctx))?.undo?.seq;
      await expect(
        actor.removeItem(userCtx(stranger, "r"), middle.id),
      ).rejects.toThrow();
      expect((await actor.editHistory(ctx))?.undo?.seq).toBe(lastBefore);

      const removed = await actor.removeItem(ctx, middle.id);
      expect(removed.id).toBe(middle.id);
      const top = (await actor.editHistory(ctx))?.undo;
      expect(top).toMatchObject({ kind: "REMOVE" });
      expect(removed.seq).toBe(top?.seq);

      await actor.undo(ctx, removed.seq);
      expect(await board(actor, ctx)).toEqual(before);
    });
  });

  it("H-29: a move and a multi-add return their own seq; an edit made since makes Undo refuse", async () => {
    await withTestDb(async (db) => {
      const { actor, wines, ctx } = await setup(db);
      const added = await actor.addItems(
        ctx,
        wines.map((id) => ({ entry: { type: "WINE" as const, id } })),
      );
      expect(added.seq).toBe((await actor.editHistory(ctx))?.undo?.seq);
      const [first, second] = added.added.map((row) => row.id);
      if (first === undefined || second === undefined) {
        throw new Error("fixture");
      }
      const again = await actor.addItems(
        ctx,
        wines.map((id) => ({ entry: { type: "WINE" as const, id } })),
      );
      expect(again.seq).toBeNull();

      // The wrong user moves nothing, and so writes no edit to undo.
      const stranger = await seedUser(db);
      await expect(
        actor.reorderBand(userCtx(stranger, "r"), 5, [first], first),
      ).rejects.toThrow();
      expect((await actor.editHistory(ctx))?.undo?.seq).toBe(added.seq);

      const before = await board(actor, ctx);
      const moved = await actor.reorderBand(ctx, 5, [first], first);
      expect(moved.seq).toBe((await actor.editHistory(ctx))?.undo?.seq);
      // Where it already stands: nothing recorded, nothing to undo.
      expect((await actor.reorderBand(ctx, 5, [first], first)).seq).toBeNull();

      // Another device's edit on top: this move's Undo is refused.
      const theirs = await actor.reorderBand(ctx, 4, [second], second);
      const both = await board(actor, ctx);
      await expect(actor.undo(ctx, moved.seq ?? 0)).rejects.toMatchObject({
        reason: "TIER_LIST_HISTORY_MOVED",
      });
      expect(await board(actor, ctx)).toEqual(both);
      await actor.undo(ctx, theirs.seq ?? 0);
      await actor.undo(ctx, moved.seq ?? 0);
      expect(await board(actor, ctx)).toEqual(before);
    });
  });

  it("undoes an add, and a cross-band move back into both bands", async () => {
    await withTestDb(async (db) => {
      const { actor, wines, ctx } = await setup(db);
      const rows = [];
      for (const wineId of wines) {
        rows.push(
          await actor.addItem(ctx, { entry: { type: "WINE", id: wineId } }),
        );
      }
      const start = await board(actor, ctx);
      const first = rows[0];
      if (first === undefined) throw new Error("fixture");
      await actor.reorderBand(ctx, 5, [first.id]);
      expect((await actor.editHistory(ctx))?.undo).toMatchObject({
        kind: "MOVE",
        entry: { id: wines[0] },
        fromBand: 0,
        toBand: 5,
      });

      await undoTop(actor, ctx);
      expect(await board(actor, ctx)).toEqual(start);

      // Undo the third ADD too: the newest add leaves, the rest stay put.
      await undoTop(actor, ctx);
      expect(await board(actor, ctx)).toEqual(start.slice(0, 2));
      expect(await actor.editHistory(ctx)).toMatchObject({
        undo: { kind: "ADD", entry: { id: wines[1] } },
        redo: { kind: "ADD", entry: { id: wines[2] } },
      });

      // Redo both, in order.
      await redoTop(actor, ctx);
      expect(await board(actor, ctx)).toEqual(start);
      await redoTop(actor, ctx);
      expect((await board(actor, ctx))[0]).toBe(`5:0:${wines[0]}`);
      expect((await actor.editHistory(ctx))?.redo).toBeNull();
    });
  });

  it("a new edit after an undo clears redo; nothing to undo is a conflict", async () => {
    await withTestDb(async (db) => {
      const { actor, wines, ctx } = await setup(db);
      await expect(actor.undo(ctx, 1)).rejects.toBeInstanceOf(ConflictError);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      await undoTop(actor, ctx);
      expect((await actor.editHistory(ctx))?.redo).not.toBeNull();
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[1] ?? "" } });
      expect(await actor.editHistory(ctx)).toMatchObject({
        editCount: 2,
        redo: null,
      });
      await expect(actor.redo(ctx, 2)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("survives a new activation — the stacks are a replay of the log", async () => {
    await withTestDb(async (db) => {
      const { id, actor, wines, ctx } = await setup(db);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[1] ?? "" } });
      await undoTop(actor, ctx);

      const fresh = await activate(newTierListActor(id, db));
      expect(await fresh.editHistory(ctx)).toMatchObject({
        editCount: 2,
        undo: { kind: "ADD", entry: { id: wines[0] } },
        redo: { kind: "ADD", entry: { id: wines[1] } },
      });
      await redoTop(fresh, ctx);
      expect(await board(fresh, ctx)).toHaveLength(2);
    });
  });

  it("is the owner's alone: a friend sees null and may not undo", async () => {
    await withTestDb(async (db) => {
      const owner = await seedUser(db);
      const friend = await seedUser(db);
      await seedFriendship(db, owner, friend);
      const id = await seedTierList(db, {
        createdById: owner,
        privacy: "FRIENDS",
      });
      const actor = await activate(newTierListActor(id, db));
      const wineId = await seedWine(db, owner);
      await actor.addItem(userCtx(owner, "r"), {
        entry: { type: "WINE", id: wineId },
      });
      const friendCtx = userCtx(friend, "r-friend");
      expect(await actor.editHistory(friendCtx)).toBeNull();
      await expect(actor.undo(friendCtx, 1)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  it("an edit whose snapshot no longer parses is stepped past, not thrown on after commit", async () => {
    await withTestDb(async (db) => {
      const { id, owner, wines, ctx } = await setup(db);
      const first = await activate(newTierListActor(id, db));
      await first.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      // A row the actor never writes (a hand edit): an ADD with no snapshot.
      await db.insert(tierListHistory).values({
        tierListId: id,
        seq: 2,
        kind: "ADD",
        targetSeq: null,
        change: {},
        userId: owner,
      });
      const fresh = await activate(newTierListActor(id, db));
      const before = await board(fresh, ctx);
      // The history names it (by seq and kind), so the page can offer the
      // step — Undo takes the seq it names.
      expect((await fresh.editHistory(ctx))?.undo).toMatchObject({
        seq: 2,
        kind: "ADD",
        entryName: null,
      });

      const step = await undoTop(fresh, ctx);
      expect(step.applied).toMatchObject({
        seq: 2,
        kind: "ADD",
        entry: null,
        entryName: null,
      });
      // Nothing to apply, so the board is as it was — and the stacks moved:
      // the next Undo is the real add beneath it.
      expect(await board(fresh, ctx)).toEqual(before);
      expect(step.history.undo).toMatchObject({ seq: 1, kind: "ADD" });
      const log = await db
        .select({ seq: tierListHistory.seq, kind: tierListHistory.kind })
        .from(tierListHistory)
        .where(eq(tierListHistory.tierListId, id))
        .orderBy(tierListHistory.seq);
      expect(log.at(-1)).toEqual({ seq: 3, kind: "UNDO" });
    });
  });

  it("the log is append-only: an UPDATE is refused by the database", async () => {
    await withTestDb(async (db) => {
      const { id, actor, wines, ctx } = await setup(db);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      const refused = await db
        .execute(
          sql`
          update public.tier_list_history set kind = 'MOVE'
          where tier_list_id = ${id}::uuid
        `,
        )
        .then(
          () => null,
          (error: unknown) => error,
        );
      // Drizzle wraps the driver's error; the trigger's words are its cause.
      expect(String((refused as { cause?: unknown })?.cause)).toMatch(
        /append-only/,
      );
    });
  });

  it("an undo bumps content and asks for insights, like any edit", async () => {
    await withTestDb(async (db) => {
      const { id, actor, wines, ctx } = await setup(db);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wines[0] ?? "" } });
      const before = await contentUpdatedAt(db, id);
      await db.execute(
        sql`update public.outbox set status = 'delivered' where target_id = ${id}`,
      );
      await undoTop(actor, ctx);
      const after = await contentUpdatedAt(db, id);
      expect(after?.getTime()).toBeGreaterThanOrEqual(before?.getTime() ?? 0);
      expect(await liveOutboxRowsFor(db, id)).toHaveLength(1);
    });
  });
});

/* -------------------------------------------------------------------------- */
/* M7 — the positioned add (wave C "pairwise")                                 */
/* -------------------------------------------------------------------------- */

/**
 * Pairwise placement ends in one `addItem` with `band` and `position`: the
 * entry goes in at that index, the band below it moves down one, and all of
 * that is one `ADD` history entry — one Undo takes the placement back, one
 * Redo puts it back in the same place (L20).
 */
describe.skipIf(skip)("TierListActor positioned add (M7)", () => {
  afterAll(closeTestDb);

  /** `band:position:entryId` for every row, board order. */
  const board = async (actor: TierListActor, ctx: Ctx) =>
    (await actor.items(ctx, page)).entries
      .map((e) => e.node)
      .slice()
      .sort((a, b) => b.band - a.band || a.position - b.position)
      .map((row) => `${row.band}:${row.position}:${row.entry.id}`);

  /** A list with `names` appended to band 4 in order, and one more wine. */
  const setup = async (db: DbOrTx, names = ["A", "B", "C"]) => {
    const owner = await seedUser(db);
    const ctx = userCtx(owner, "r-owner");
    const id = await seedTierList(db, { createdById: owner });
    const actor = await activate(newTierListActor(id, db));
    const ranked: string[] = [];
    for (const name of names) {
      const wine = await seedWine(db, owner, name);
      await actor.addItem(ctx, { entry: { type: "WINE", id: wine }, band: 4 });
      ranked.push(wine);
    }
    const newcomer = await seedWine(db, owner, "New");
    return { owner, ctx, id, actor, ranked, newcomer };
  };

  const historyRows = async (db: DbOrTx, id: string) =>
    db
      .select({ seq: tierListHistory.seq, kind: tierListHistory.kind })
      .from(tierListHistory)
      .where(eq(tierListHistory.tierListId, id));

  it("inserts at the position and moves the rest of the band down one", async () => {
    await withTestDb(async (db) => {
      const { ctx, actor, ranked, newcomer } = await setup(db);
      const [a, b, c] = ranked;

      const placed = await actor.addItem(ctx, {
        entry: { type: "WINE", id: newcomer },
        band: 4,
        position: 1,
      });
      expect(placed).toMatchObject({ band: 4, position: 1 });
      expect(await board(actor, ctx)).toEqual([
        `4:0:${a}`,
        `4:1:${newcomer}`,
        `4:2:${b}`,
        `4:3:${c}`,
      ]);
    });
  });

  it("is one history entry: one Undo takes it back, one Redo restores the place", async () => {
    await withTestDb(async (db) => {
      const { id, ctx, actor, ranked, newcomer } = await setup(db);
      const [a, b, c] = ranked;
      const before = await board(actor, ctx);
      const rowsBefore = await historyRows(db, id);

      await actor.addItem(ctx, {
        entry: { type: "WINE", id: newcomer },
        band: 4,
        position: 0,
      });
      const added = (await historyRows(db, id)).filter(
        (row) => !rowsBefore.some((old) => old.seq === row.seq),
      );
      expect(added.map((row) => row.kind)).toEqual(["ADD"]);

      const history = await actor.editHistory(ctx);
      const undone = await actor.undo(ctx, history?.undo?.seq ?? -1);
      expect(undone.applied.kind).toBe("ADD");
      expect(await board(actor, ctx)).toEqual(before);

      const again = await actor.editHistory(ctx);
      await actor.redo(ctx, again?.redo?.seq ?? -1);
      expect(await board(actor, ctx)).toEqual([
        `4:0:${newcomer}`,
        `4:1:${a}`,
        `4:2:${b}`,
        `4:3:${c}`,
      ]);
    });
  });

  it("appends at the band's length, and into an empty band at 0", async () => {
    await withTestDb(async (db) => {
      const { owner, ctx, actor, ranked, newcomer } = await setup(db);
      await actor.addItem(ctx, {
        entry: { type: "WINE", id: newcomer },
        band: 4,
        position: ranked.length,
      });
      const lone = await seedWine(db, owner, "Lone");
      const first = await actor.addItem(ctx, {
        entry: { type: "WINE", id: lone },
        band: 2,
        position: 0,
      });
      expect(first).toMatchObject({ band: 2, position: 0 });
      expect((await board(actor, ctx)).slice(0, 4)).toEqual([
        ...ranked.map((wine, i) => `4:${i}:${wine}`),
        `4:3:${newcomer}`,
      ]);
    });
  });

  it.each([
    ["below the top", { band: 4, position: -1 }],
    ["past the end", { band: 4, position: 4 }],
    ["not an integer", { band: 4, position: 1.5 }],
    ["without a band", { position: 0 }],
    ["in a band that does not exist", { band: 6, position: 0 }],
  ])("refuses a position %s, writing nothing", async (_case, where) => {
    await withTestDb(async (db) => {
      const { id, ctx, actor, newcomer } = await setup(db);
      const rowsBefore = await historyRows(db, id);
      await expect(
        actor.addItem(ctx, { entry: { type: "WINE", id: newcomer }, ...where }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await historyRows(db, id)).toHaveLength(rowsBefore.length);
      expect(await board(actor, ctx)).toHaveLength(3);
    });
  });

  it("addItems appends and refuses a position", async () => {
    await withTestDb(async (db) => {
      const { ctx, actor, newcomer } = await setup(db);
      await expect(
        actor.addItems(ctx, [
          { entry: { type: "WINE", id: newcomer }, band: 4, position: 0 },
        ]),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe("write auth", () => {
    const positioned = (wine: string) => ({
      entry: { type: "WINE" as const, id: wine },
      band: 4,
      position: 0,
    });

    it("another user's private list answers exactly as a list that does not exist", async () => {
      await withTestDb(async (db) => {
        const { id, actor, newcomer } = await setup(db);
        const stranger = userCtx(await seedUser(db), "r-stranger");
        const absent = randomUUID();

        const hidden = await refusalOf(
          () => actor.addItem(stranger, positioned(newcomer)),
          id,
        );
        const missing = await refusalOf(
          async () =>
            (await activate(newTierListActor(absent, db))).addItem(
              stranger,
              positioned(newcomer),
            ),
          absent,
        );
        expect(hidden.code).toBe("NOT_FOUND");
        expect(hidden).toEqual(missing);
      });
    });

    it("an out-of-range position from a stranger is still NotFound, not a validation oracle", async () => {
      await withTestDb(async (db) => {
        const { id, actor, newcomer } = await setup(db);
        const stranger = userCtx(await seedUser(db), "r-stranger");
        const refused = await refusalOf(
          () =>
            actor.addItem(stranger, {
              entry: { type: "WINE", id: newcomer },
              band: 9,
              position: 99,
            }),
          id,
        );
        expect(refused.code).toBe("NOT_FOUND");
      });
    });

    it("another user's public list is Forbidden, and nothing moves", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const ownerCtx = userCtx(owner, "r-owner");
        const id = await seedTierList(db, {
          createdById: owner,
          privacy: "PUBLIC",
        });
        const actor = await activate(newTierListActor(id, db));
        const wine = await seedWine(db, owner, "A");
        await actor.addItem(ownerCtx, {
          entry: { type: "WINE", id: wine },
          band: 4,
        });
        const before = await board(actor, ownerCtx);
        const stranger = await seedUser(db);
        const theirs = await seedWine(db, stranger, "Theirs");

        await expect(
          actor.addItem(userCtx(stranger, "r-x"), positioned(theirs)),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(await board(actor, ownerCtx)).toEqual(before);
        expect(await historyRows(db, id)).toHaveLength(1);
      });
    });
  });

  describe("alsoOn (F-7, compare's Also on)", () => {
    it("names the owner's other lists holding each entry, and nobody else's, to the owner only", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const wine = await seedWine(db, owner, "Shared Wine");
        const alone = await seedWine(db, owner, "Alone Wine");
        const here = await seedTierList(db, {
          createdById: owner,
          privacy: "PUBLIC",
          name: "Here",
        });
        const other = await seedTierList(db, {
          createdById: owner,
          name: "Weeknight reds",
        });
        const theirs = await seedTierList(db, {
          createdById: stranger,
          privacy: "PUBLIC",
          name: "Theirs",
        });
        const add = async (
          listId: string,
          who: string,
          id: string,
          band: number,
        ) =>
          (await activate(newTierListActor(listId, db))).addItem(
            userCtx(who, `f7-${listId}-${id}`),
            { entry: { type: "WINE", id }, band },
          );
        const row = await add(here, owner, wine, 3);
        await add(here, owner, alone, 2);
        await add(other, owner, wine, 5);
        await add(theirs, stranger, wine, 1);
        const actor = await activate(newTierListActor(here, db));

        expect(await actor.alsoOn(userCtx(owner, "f7"))).toEqual([
          {
            tierListItemId: row.id,
            listId: other,
            listName: "Weeknight reds",
            band: 5,
          },
        ]);
        // The list is public, but what else its owner ranks is not.
        expect(await actor.alsoOn(userCtx(stranger, "f7"))).toEqual([]);
      });
    });
  });
});

describe("cloneName (W-19)", () => {
  const viewer = "00000000-0000-4000-8000-000000000001";
  const friend = "00000000-0000-4000-8000-000000000002";
  it("names a friend's copy after its owner, by first name", () => {
    expect(
      cloneName("Sam's reds", { id: friend, name: "Sam Ortiz" }, viewer),
    ).toBe("Sam's reds (from Sam)");
  });
  it("calls a copy of your own list a copy", () => {
    expect(cloneName("Reds", { id: viewer, name: "Riley" }, viewer)).toBe(
      "Reds (copy)",
    );
  });
  it("never shows an email, and stays inside 200 characters", () => {
    expect(
      cloneName("Reds", { id: friend, name: "sam@example.com" }, viewer),
    ).not.toMatch(/@/);
    expect(
      cloneName("x".repeat(200), { id: friend, name: "Sam" }, viewer).length,
    ).toBeLessThanOrEqual(200);
  });
});

describe.skipIf(skip)("TierListActor clone (L03)", () => {
  afterAll(closeTestDb);

  /** A friend's list of three wines across two bands, with a note. */
  const setup = async (db: DbOrTx, privacy: PermissionType) => {
    const owner = await seedUser(db, { displayName: "Maya Lin" });
    const viewer = await seedUser(db);
    await seedFriendship(db, owner, viewer);
    const ownerCtx = userCtx(owner, "r-owner");
    const id = await seedTierList(db, {
      createdById: owner,
      privacy,
      name: "Maya's reds",
    });
    const source = await activate(newTierListActor(id, db));
    const wines: string[] = [];
    for (const [name, band] of [
      ["A", 5],
      ["B", 5],
      ["C", 3],
    ] as const) {
      const wine = await seedWine(db, owner, name);
      await source.addItem(ownerCtx, {
        entry: { type: "WINE", id: wine },
        band,
        notes: "the owner's words",
      });
      wines.push(wine);
    }
    return { owner, viewer, id, wines, viewerCtx: userCtx(viewer, "r-v") };
  };

  it("copies a visible list into a new PRIVATE list of yours, in band and order, without notes", async () => {
    await withTestDb(async (db) => {
      const { viewer, id, wines, viewerCtx } = await setup(db, "FRIENDS");
      const copyId = randomUUID();
      const copy = await activate(newTierListActor(copyId, db));
      const dto = await copy.clone(viewerCtx, { sourceTierListId: id });
      expect(dto).toMatchObject({
        id: copyId,
        // W-19: the copy reads as yours, and says whose it was.
        name: "Maya's reds (from Maya)",
        privacy: "PRIVATE",
        createdById: viewer,
      });
      const rows = (await copy.items(viewerCtx, page)).entries.map(
        (e) => e.node,
      );
      expect(rows.map((r) => `${r.band}:${r.position}:${r.entry.id}`)).toEqual([
        `5:0:${wines[0]}`,
        `5:1:${wines[1]}`,
        `3:0:${wines[2]}`,
      ]);
      expect(rows.every((r) => r.notes === null)).toBe(true);
      // Undo is a delete of the copy; the source is untouched.
      await copy.delete(viewerCtx);
      const [left] = await db
        .select({ id: tierLists.id })
        .from(tierLists)
        .where(eq(tierLists.id, id));
      expect(left?.id).toBe(id);
    });
  });

  it("a list you cannot see answers exactly like a missing one", async () => {
    await withTestDb(async (db) => {
      const { id, viewerCtx } = await setup(db, "PRIVATE");
      const refusal = async (sourceTierListId: string) => {
        const actor = await activate(newTierListActor(randomUUID(), db));
        return refusalOf(
          () => actor.clone(viewerCtx, { sourceTierListId }),
          sourceTierListId,
        );
      };
      const hidden = await refusal(id);
      const missing = await refusal(randomUUID());
      expect(hidden).toEqual({
        code: "NOT_FOUND",
        message: "tier list <id> does not exist",
      });
      expect(missing).toEqual(hidden);
      expect(await refusal("not-a-uuid")).toEqual(hidden);
      // Nothing was created at either id.
      const mine = await db
        .select({ id: tierLists.id })
        .from(tierLists)
        .where(eq(tierLists.createdById, viewerCtx.viewerId ?? ""));
      expect(mine).toHaveLength(0);
    });
  });

  it("refuses an id that already holds a list, and a signed-out caller", async () => {
    await withTestDb(async (db) => {
      const { owner, id, viewerCtx } = await setup(db, "PUBLIC");
      const taken = await seedTierList(db, { createdById: owner });
      const actor = await activate(newTierListActor(taken, db));
      expect(
        await refusalOf(
          () => actor.clone(viewerCtx, { sourceTierListId: id }),
          taken,
        ),
      ).toMatchObject({ code: "CONFLICT" });
      const fresh = await activate(newTierListActor(randomUUID(), db));
      expect(
        await refusalOf(
          () => fresh.clone(anonymousCtx("r-anon"), { sourceTierListId: id }),
          id,
        ),
      ).toMatchObject({ code: "FORBIDDEN" });
    });
  });
});
