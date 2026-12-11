/**
 * mapperf (P3, L10, spec-gap 15): "In view" counts a box once, caps the count
 * at 10,000 ("10,000+" past it), pages by keyset, and reads exactly the places
 * the shared predicate (`pointsSql`, the tiles' own) holds, in the list's order,
 * through either plan (≤ the cap: the band index; past it: the order index).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Ctx, MapBounds, MapFilters } from "@cellar-assistant/contracts";
import {
  MAP_KINDS,
  mapKindOf,
  pageArgs,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import { MapActor } from "../actors/map-actor.ts";
import type { DbOrTx } from "./db.ts";
import {
  IN_VIEW_COUNT_LIMIT,
  inViewCursor,
  parseInViewCursor,
} from "./map-in-view.ts";
import { kindsSql, pointsSql } from "./map-points-sql.ts";
import { seedPlace } from "./search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";

const { skip } = await resolveTestDatabase();

afterAll(async () => {
  await closeTestDb();
});

const userCtx = (viewerId: string): Ctx => ({
  viewerId,
  kind: "user",
  requestId: "r",
});

/** Open South Atlantic: nothing but this file's rows is in it. */
const BOX: MapBounds = { west: -32, south: -41, east: -31, north: -40 };

const inView = async (
  db: DbOrTx,
  viewer: string,
  bounds: MapBounds,
  first: number,
  after: string | null = null,
  filters: MapFilters = {},
) =>
  activate(createActor(MapActor, viewer, db)).then((actor) =>
    actor.inView(
      userCtx(viewer),
      { bounds, filters },
      pageArgs({ first, after }),
    ),
  );

/** Every page of a box, joined, with each page's total. */
const allPages = async (
  db: DbOrTx,
  viewer: string,
  bounds: MapBounds,
  first: number,
  filters: MapFilters = {},
  maxPages = 1_000,
) => {
  const ids: string[] = [];
  const totals: number[] = [];
  const plans: string[] = [];
  let after: string | null = null;
  for (let n = 0; n < maxPages; n += 1) {
    const page = await inView(db, viewer, bounds, first, after, filters);
    ids.push(...page.entries.map((e) => e.node.placeId));
    totals.push(page.total);
    const last = page.entries.at(-1)?.cursor;
    if (last !== undefined) plans.push(parseInViewCursor(last).plan);
    if (!page.hasNextPage) break;
    after = last ?? null;
  }
  return { ids, totals, plans };
};

/** The shared predicate, in the list's order: what any page must agree with. */
const reference = async (
  db: DbOrTx,
  viewer: string,
  bounds: MapBounds,
  limit: number,
  minRating: number | null = null,
): Promise<{ ids: string[]; count: number }> => {
  const points = pointsSql(
    viewer,
    {
      srid: 4326,
      xmin: sql`${bounds.west}::float8`,
      ymin: sql`${bounds.south}::float8`,
      xmax: sql`${bounds.east}::float8`,
      ymax: sql`${bounds.north}::float8`,
    },
    {
      categories: [],
      kinds: [],
      minRating,
      tierListFilter: { kind: "none" },
      visitStatus: null,
    },
  );
  if (points === null) throw new Error("no predicate");
  const { rows } = await db.execute<{ id: string }>(sql`
    select pts.id from ${points} pts
    order by pts.rating desc nulls last, pts.rating_count desc, pts.name, pts.id
    limit ${limit}
  `);
  const counted = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from ${points} pts`,
  );
  return { ids: rows.map((r) => r.id), count: Number(counted.rows[0]?.n) };
};

/** A mixed box: ratings, rating counts, tied names, edges, the viewer's own. */
const seedMixed = async (db: DbOrTx) => {
  const viewer = await seedUser(db);
  const stranger = await seedUser(db);
  const ratings = [4.5, null, 3, 4.5, null, 5, 0, null, 2.5, 4.5];
  for (let i = 0; i < 30; i += 1) {
    const id = await seedPlace(db, {
      name: `Mixed ${i % 7}`,
      lng: -31.9 + (i % 10) * 0.08,
      lat: -40.9 + Math.floor(i / 10) * 0.3,
      rating: ratings[i % ratings.length] ?? null,
    });
    if (i % 4 === 0) {
      await db.execute(
        sql`update public.places set review_count = ${i} where id = ${id}::uuid`,
      );
    }
  }
  // Edges: the box is half-open on its east and north.
  await seedPlace(db, { name: "West edge", lng: -32, lat: -40.5 });
  await seedPlace(db, { name: "South edge", lng: -31.5, lat: -41 });
  await seedPlace(db, { name: "East edge", lng: -31, lat: -40.5 });
  await seedPlace(db, { name: "North edge", lng: -31.5, lat: -40 });
  // Never counted: inactive, outside, a stranger's place under review.
  await seedPlace(db, {
    name: "Inactive",
    lng: -31.5,
    lat: -40.5,
    isActive: false,
  });
  await seedPlace(db, { name: "Outside", lng: -30.5, lat: -40.5 });
  await seedPlace(db, {
    name: "Theirs",
    lng: -31.5,
    lat: -40.5,
    reviewStatus: "pending",
    createdBy: stranger,
  });
  // Counted for the viewer only: their own place under review.
  await seedPlace(db, {
    name: "Mine",
    lng: -31.4,
    lat: -40.4,
    rating: 4.5,
    reviewStatus: "pending",
    createdBy: viewer,
  });
  return { viewer, stranger };
};

describe.skipIf(skip)("In view (mapperf P3)", () => {
  describe("the cursor", () => {
    const cursor = {
      offset: 99,
      total: 10_001,
      view: "0123456789abcdef",
      plan: "w",
      key: ["99", -3, "Café ü: 'x'", "1c7e5c1e-27c1-4b8f-9a55-5d1b4b2d8e10"],
    } as const;

    it("round-trips", () => {
      expect(parseInViewCursor(inViewCursor(cursor))).toEqual(cursor);
    });

    it("refuses what it did not mint", () => {
      const minted = inViewCursor(cursor);
      for (const bad of [
        "offset:3",
        "inview:1:2:3",
        minted.replace("0123456789abcdef", "nothex"),
        `${minted.slice(0, minted.lastIndexOf(":"))}:${Buffer.from("[1,2]").toString("base64url")}`,
        `${minted.slice(0, minted.lastIndexOf(":"))}:${Buffer.from(
          JSON.stringify(["1; drop", 1, "n", cursor.key[3]]),
        ).toString("base64url")}`,
        minted.replace(":10001:", ":10002:"),
      ]) {
        expect(() => parseInViewCursor(bad), bad).toThrow(ValidationError);
      }
    });
  });

  it("pages a box under the cap in the shared predicate's order, edges included", async () => {
    await withTestDb(async (db) => {
      const { viewer, stranger } = await seedMixed(db);
      const ref = await reference(db, viewer, BOX, 1_000);
      expect(ref.count).toBe(33);
      const { ids, totals } = await allPages(db, viewer, BOX, 7);
      expect(ids).toEqual(ref.ids);
      expect(new Set(totals)).toEqual(new Set([33]));
      // A stranger does not see the viewer's place under review.
      expect((await allPages(db, stranger, BOX, 50)).ids).toEqual(
        (await reference(db, stranger, BOX, 1_000)).ids,
      );
      // A minimum rating, on the fast path.
      const rated = await allPages(db, viewer, BOX, 4, { minRating: 4 });
      expect(rated.ids).toEqual(
        (await reference(db, viewer, BOX, 1_000, 4)).ids,
      );
    });
  });

  it("takes the shared predicate for other filters, with the same order and cursor", async () => {
    await withTestDb(async (db) => {
      const { viewer } = await seedMixed(db);
      const ref = await reference(db, viewer, BOX, 1_000);
      const { ids, totals } = await allPages(db, viewer, BOX, 6, {
        categories: ["bar"],
      });
      expect(ids).toEqual(ref.ids);
      expect(new Set(totals)).toEqual(new Set([33]));
    });
  });

  it("counts a box once: a later page carries the count, another box recounts", async () => {
    await withTestDb(async (db) => {
      const { viewer } = await seedMixed(db);
      const first = await inView(db, viewer, BOX, 10);
      expect(first.total).toBe(33);
      const cursor = first.entries.at(-1)?.cursor ?? null;
      await seedPlace(db, { name: "Late", lng: -31.6, lat: -40.6 });
      // Same box and filters: the count is the first page's.
      expect((await inView(db, viewer, BOX, 10, cursor)).total).toBe(33);
      // The cursor replayed for other filters or another box counts again.
      expect(
        (await inView(db, viewer, BOX, 10, cursor, { minRating: 0 })).total,
      ).toBe((await reference(db, viewer, BOX, 1, 0)).count);
      const wider = { ...BOX, east: -30 };
      // 34, plus "East edge" and "Outside" now inside.
      expect((await inView(db, viewer, wider, 10, cursor)).total).toBe(36);
      // A fresh first page sees the new place.
      expect((await inView(db, viewer, BOX, 10)).total).toBe(34);
    });
  });

  it("refuses an offset cursor and the offset argument", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      await expect(inView(db, viewer, BOX, 10, "offset:9")).rejects.toThrow(
        ValidationError,
      );
      const actor = await activate(createActor(MapActor, viewer, db));
      await expect(
        actor.inView(
          userCtx(viewer),
          { bounds: BOX },
          pageArgs({ first: 10, offset: 5 }),
        ),
      ).rejects.toThrow(ValidationError);
    });
  });

  it("past 10,000 says 10,001, and pages in order by either plan", async () => {
    await withTestDb(async (db) => {
      const { viewer } = await seedMixed(db);
      const seed = (from: number, to: number) =>
        db.execute(sql`
          insert into public.places
            (id, name, location, categories, confidence, rating, review_count,
             is_active, source, review_status)
          select gen_random_uuid(), 'Dense ' || (g % 997),
                 st_setsrid(st_makepoint(-31.995 + (g % 200) * 0.00499,
                                         -40.995 + (g / 200) * 0.00499), 4326)::geography,
                 array['bar'], 0.9,
                 case when g % 50 = 0 then (g % 6)::numeric else null end,
                 g % 3, true, 'overture', 'approved'
          from generate_series(${from}::int, ${to}::int) g
        `);
      // 10,083 places: past the count's cap, few enough to sort (plan s);
      // then 30,083: walked from the order index (plan w).
      for (const [from, to, plan] of [
        [1, 10_050, "s"],
        [10_051, 30_050, "w"],
      ] as const) {
        await seed(from, to);
        await db.execute(sql`analyze public.places`);
        const ref = await reference(db, viewer, BOX, 350);
        expect(ref.count).toBe(to + 33);
        const pages = await allPages(db, viewer, BOX, 100, {}, 3);
        expect(new Set(pages.totals)).toEqual(new Set([IN_VIEW_COUNT_LIMIT]));
        expect(new Set(pages.plans)).toEqual(new Set([plan]));
        expect(pages.ids).toEqual(ref.ids.slice(0, 300));
        // The shared predicate's path caps the same way and agrees.
        const filtered = await allPages(
          db,
          viewer,
          BOX,
          100,
          { categories: ["bar"] },
          3,
        );
        expect(new Set(filtered.totals)).toEqual(
          new Set([IN_VIEW_COUNT_LIMIT]),
        );
        expect(filtered.ids).toEqual(ref.ids.slice(0, 300));
      }
      // The plans that make it fast: the count and page one are index-only.
      const plan = async (text: ReturnType<typeof sql>) =>
        (await db.execute<{ "QUERY PLAN": string }>(text)).rows
          .map((r) => r["QUERY PLAN"])
          .join("\n");
      expect(
        await plan(sql`explain select 1 from public.map_points mp
          where floor(ST_Y(mp.location::geometry) * 10)::int = any(array(select generate_series(-410, -400)))
            and ST_X(mp.location::geometry) >= -32::float8 and ST_X(mp.location::geometry) < -31::float8
            and ST_Y(mp.location::geometry) >= -41::float8 and ST_Y(mp.location::geometry) < -40::float8
          limit 10001`),
      ).toContain("places_in_view_band_idx");
    });
  }, 60_000);
});

/** A migration's statements, as db:migrate splits them. */
const migrationStatements = (name: string): string[] =>
  readFileSync(
    fileURLToPath(
      new URL(
        `../../../../packages/db/migrations/${name}/migration.sql`,
        import.meta.url,
      ),
    ),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");

describe("C-3 / C2-2: an INVALID pre-built index is refused, never rebuilt under a read lock", () => {
  // The guard this replaces (20261211050000) dropped the INVALID index with a
  // plain DROP INDEX: ACCESS EXCLUSIVE on places, held through the rebuild until
  // db:migrate committed, so every read of places waited minutes. It also made
  // this test take that lock on the run database every other test file shares,
  // which is how the suite deadlocked (40P01) against the place-* tests (F-36).
  // The guard now only reads pg_index and raises, so this test locks nothing on
  // places.
  const GUARD = "20261211190000_map_in_view_guard";
  const guardCheck = () => {
    const check = migrationStatements(GUARD)[0]
      ?.replace(/^--[^\n]*\n/gm, "")
      .trim();
    if (check === undefined || !check.startsWith("DO $$")) {
      throw new Error(`${GUARD}: its first statement should be the DO check`);
    }
    return check;
  };

  it.skipIf(skip)(
    "raises, naming the INVALID index and how to drop it, and takes no lock on places",
    async () => {
      await withTestDb(async (db) => {
        // What a cancelled CREATE INDEX CONCURRENTLY leaves: the name, INVALID.
        await db.execute(
          sql`update pg_index set indisvalid = false
             where indexrelid = 'places_in_view_band_idx'::regclass`,
        );
        await db.execute(sql`savepoint guard`);
        const error = await db.execute(sql.raw(guardCheck())).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(Error);
        const cause = (error as { cause?: { message?: string; hint?: string } })
          .cause;
        const message = cause?.message ?? (error as Error).message;
        expect(message).toMatch(/INVALID index places_in_view_band_idx\b/);
        expect(message).not.toMatch(/places_in_view_order_idx/);
        expect(cause?.hint).toMatch(
          /DROP INDEX CONCURRENTLY places_in_view_band_idx;/,
        );
        await db.execute(sql`rollback to savepoint guard`);
        const locks = await db.execute<{ mode: string }>(
          sql`select mode from pg_locks
               where pid = pg_backend_pid() and relation = 'places'::regclass`,
        );
        expect(locks.rows).toEqual([]);
      });
    },
    60_000,
  );

  it.skipIf(skip)("passes when both indexes are valid", async () => {
    await withTestDb(async (db) => {
      await db.execute(sql.raw(guardCheck()));
    });
  });

  it("never spells DROP INDEX outside the hint", () => {
    const check = guardCheck();
    expect(check).not.toMatch(/EXECUTE/i);
    expect(check.replace(/'[^']*'/g, "")).not.toMatch(/DROP\s+INDEX/i);
  });
});

describe("C2-1: kindsSql matches a primary category exactly as mapKindOf does", () => {
  // `'%\_restaurant'` inside the sql template reached Postgres as
  // `'%_restaurant'`, where `_` matches any character: `xrestaurant` passed the
  // Food chip while the index counted it in the rest slot.
  const CATEGORIES = [
    "xrestaurant",
    "restaurant",
    "_restaurant",
    "thai_restaurant",
    "korean_restaurant",
    "cafe",
    "coffee_shop",
    "bar",
    "brewery",
    "wine_bar",
    "hotel",
    "not_a_kind",
  ];
  it.skipIf(skip)("for every kind, on edge-case categories", async () => {
    await withTestDb(async (db) => {
      const values = sql.join(
        CATEGORIES.map((category) => sql`(${category}::text)`),
        sql`, `,
      );
      for (const kind of MAP_KINDS) {
        const { rows } = await db.execute<{ kind: string; hit: boolean }>(
          sql`select src.kind, ${kindsSql([kind])} as hit
                from (values ${values}) as src(kind)`,
        );
        expect(
          Object.fromEntries(rows.map((row) => [row.kind, row.hit])),
        ).toEqual(
          Object.fromEntries(
            CATEGORIES.map((category) => [
              category,
              mapKindOf(category) === kind,
            ]),
          ),
        );
      }
    });
  });
});
