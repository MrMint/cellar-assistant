/**
 * `BrandsCollectionActor` — C3 (§2.2, §1.5, §1.6).
 *
 * The catalog half of C3: a projection rather than ids, a key with cardinality
 * rather than §2.2's singleton, and the catalog visibility rule — any signed-in
 * viewer, anonymous refused — checked on **every** turn of a warm activation.
 */
import {
  anonymousCtx,
  brandsCollectionActorId,
  ForbiddenError,
  pageArgs,
  userCtx,
  ValidationError,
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
import { BrandsCollectionActor } from "./brands-collection-actor.ts";

const { skip } = await resolveTestDatabase();

const seedBrand = async (
  db: DbOrTx,
  name: string,
  brandType: string | null = null,
): Promise<string> => {
  const { rows } = await db.execute<{ id: string }>(sql`
    insert into public.brands (name, brand_type)
    values (${name}, ${brandType}::brand_types)
    returning id
  `);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no brand id");
  return id;
};

/** A wine linked to `brandId`, so the brand has one more item (L39). */
const linkWine = async (
  db: DbOrTx,
  createdById: string,
  brandId: string,
): Promise<void> => {
  const onboardingId = crypto.randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${createdById}::uuid, 'WINE')
  `);
  const wineId = crypto.randomUUID();
  await db.execute(sql`
    insert into public.wines (id, name, created_by_id, vintage, style, item_onboarding_id)
    values (${wineId}::uuid, ${`wine-${wineId.slice(0, 8)}`},
            ${createdById}::uuid, '2020-01-01', 'RED', ${onboardingId}::uuid)
  `);
  await db.execute(sql`
    insert into public.item_brands (wine_id, brand_id, is_primary)
    values (${wineId}::uuid, ${brandId}::uuid, true)
  `);
};

const NO_FILTER = {} as const;

/** Every name in the index starting with `prefix`, in page order. */
const walkIndex = async (
  actor: BrandsCollectionActor,
  viewer: string,
  prefix: string,
  first: number,
): Promise<string[]> => {
  const seen: string[] = [];
  let after: string | null = null;
  for (let hop = 0; hop < 2000; hop += 1) {
    const page = await actor.list(
      userCtx(viewer, "r"),
      NO_FILTER,
      pageArgs({ first, after }),
    );
    for (const entry of page.entries) {
      if (entry.node.name.startsWith(prefix)) seen.push(entry.node.name);
    }
    if (!page.hasNextPage) break;
    after = page.entries.at(-1)?.cursor ?? null;
  }
  return seen;
};

describe.skipIf(skip)("BrandsCollectionActor", () => {
  afterAll(closeTestDb);

  it("pages ties A to Z as a projection", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const prefix = `zzz-c3-${crypto.randomUUID().slice(0, 8)}`;
      // One item each: the index lists only makers with items (H5-53).
      for (const name of ["charlie", "alpha", "bravo"]) {
        await linkWine(db, viewer, await seedBrand(db, `${prefix}-${name}`));
      }

      const actor = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(NO_FILTER),
          db,
        ),
      );
      // Walk to this test's own rows rather than asserting a global ordering:
      // `brands` is shared with every other suite in this database.
      expect(await walkIndex(actor, viewer, prefix, 100)).toEqual([
        `${prefix}-alpha`,
        `${prefix}-bravo`,
        `${prefix}-charlie`,
      ]);
    });
  });

  it("lists the makers with the most items first, ties A to Z (L39)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const prefix = `zzz-c3-${crypto.randomUUID().slice(0, 8)}`;
      const one = await seedBrand(db, `${prefix}-alpha-one`, "winery");
      const three = await seedBrand(db, `${prefix}-zulu-three`, "winery");
      const twoB = await seedBrand(db, `${prefix}-delta-two`, "winery");
      const twoA = await seedBrand(db, `${prefix}-bravo-two`, "winery");
      await seedBrand(db, `${prefix}-alpha-none`, "winery");
      await linkWine(db, viewer, one);
      for (const brand of [three, three, three, twoA, twoA, twoB, twoB]) {
        await linkWine(db, viewer, brand);
      }

      const actor = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(NO_FILTER),
          db,
        ),
      );
      const expected = [
        `${prefix}-zulu-three`,
        `${prefix}-bravo-two`,
        `${prefix}-delta-two`,
        `${prefix}-alpha-one`,
      ];
      // Pages of 100 and of 2: the composite cursor keeps the order across
      // page boundaries, ties included.
      expect(await walkIndex(actor, viewer, prefix, 100)).toEqual(expected);
      expect(await walkIndex(actor, viewer, prefix, 2)).toEqual(expected);
    });
  });

  it("leaves makers with no items out of the index and its count (H5-53)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const prefix = `zzz-c3-${crypto.randomUUID().slice(0, 8)}`;
      const filter = { brandType: "restaurant_chain" } as const;
      const kept = await seedBrand(db, `${prefix}-kept`, "restaurant_chain");
      const empty = await seedBrand(db, `${prefix}-empty`, "restaurant_chain");
      await linkWine(db, viewer, kept);
      await db.execute(sql`
        update public.brands set parent_brand_id = ${kept}::uuid
        where id = ${empty}::uuid
      `);

      const index = await activate(
        createActor(BrandsCollectionActor, brandsCollectionActorId(filter), db),
      );
      const page = await index.list(
        userCtx(viewer, "r"),
        filter,
        pageArgs({ first: 100 }),
      );
      const ids = page.entries.map((entry) => entry.node.id);
      expect(ids).toContain(kept);
      expect(ids).not.toContain(empty);
      // The count is the rows: "N makers" never names one the list skips.
      const { rows } = await db.execute<{ all: number; stocked: number }>(sql`
        select count(*)::int as all,
               count(*) filter (where exists (
                 select 1 from public.item_brands ib where ib.brand_id = b.id
               ))::int as stocked
        from public.brands b where b.brand_type = 'restaurant_chain'
      `);
      expect(page.totalCount).toBe(rows[0]?.stocked);
      expect(page.totalCount).toBeLessThan(rows[0]?.all ?? 0);

      // Its parent's "Makers it owns" still names it.
      const children = { brandType: null, parentBrandId: kept } as const;
      const owned = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(children),
          db,
        ),
      );
      const childPage = await owned.list(
        userCtx(viewer, "r"),
        children,
        pageArgs({ first: 100 }),
      );
      expect(childPage.entries.map((entry) => entry.node.id)).toEqual([empty]);
      expect(childPage.totalCount).toBe(1);
    });
  });

  it("refuses a cursor that is not a makers cursor", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const actor = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(NO_FILTER),
          db,
        ),
      );
      // An A-to-Z cursor (a bare name) from before L39's order.
      const forged = `k:${Buffer.from(
        JSON.stringify(["abc", crypto.randomUUID()]),
        "utf8",
      ).toString("base64url")}`;
      await expect(
        actor.list(
          userCtx(viewer, "r"),
          NO_FILTER,
          pageArgs({ first: 1, after: forged }),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it("returns the whole row, not an id", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const name = `zzz-c3-solo-${crypto.randomUUID().slice(0, 8)}`;
      const id = await seedBrand(db, name, "distillery");
      await linkWine(db, viewer, id);
      const filter = { brandType: "distillery" } as const;
      const actor = await activate(
        createActor(BrandsCollectionActor, brandsCollectionActorId(filter), db),
      );
      const page = await actor.list(
        userCtx(viewer, "r"),
        filter,
        pageArgs({ first: 100 }),
      );
      const row = page.entries.find((entry) => entry.node.id === id)?.node;
      expect(row).toMatchObject({
        id,
        name,
        brandType: "distillery",
        parentBrandId: null,
      });
      expect(row?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  it("refuses anonymous on every turn, warm or cold (§1.5, C1)", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      await linkWine(
        db,
        viewer,
        await seedBrand(db, `zzz-c3-anon-${crypto.randomUUID().slice(0, 8)}`),
      );
      const actor = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(NO_FILTER),
          db,
        ),
      );
      const warm = await actor.list(
        userCtx(viewer, "r"),
        NO_FILTER,
        pageArgs({ first: 5 }),
      );
      expect(warm.entries.length).toBeGreaterThan(0);
      await expect(
        actor.list(anonymousCtx("r"), NO_FILTER, pageArgs({ first: 5 })),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect(actor.queryCount).toBe(1);
    });
  });

  it("refuses a filter that does not hash to its own key", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const actor = await activate(
        createActor(
          BrandsCollectionActor,
          brandsCollectionActorId(NO_FILTER),
          db,
        ),
      );
      await expect(
        actor.list(
          userCtx(viewer, "r"),
          { brandType: "winery" },
          pageArgs({ first: 5 }),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(actor.queryCount).toBe(0);
    });
  });
});
