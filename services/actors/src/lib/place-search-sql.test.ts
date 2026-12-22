/**
 * **`target-stack.md` §7's live authorization hole, closed and proved.**
 *
 * > `search_places_adaptive_cluster` reads `tier_list_items` inside a
 * > `SECURITY INVOKER` function so tier-list privacy is not enforced on the map
 *
 * This file does three things, in order:
 *
 *  1. **Reproduces the hole** by calling the ported SQL function directly with
 *     a private tier list's id, as `performStandardSearch` does today, and
 *     asserting that a stranger gets the owner's places back. Without this the
 *     rest of the file proves nothing: a test that only shows the fixed path
 *     returning empty cannot distinguish "the gate works" from "the fixture is
 *     wrong".
 *  2. **Closes it** through `searchPlacesAdaptiveCluster`, over the full
 *     owner / friend / stranger matrix on all three privacies.
 *  3. **Keeps it closed** with a static assertion that no other module in
 *     `services/actors/src` names either tier-list-reading SQL function — so C2's
 *     `MapActor`, and anything after it, cannot route around the gate.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Ctx,
  MAP_KIND_CATEGORIES,
  MAP_KINDS,
  mapKindSlotOf,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import { kindSlotSql } from "./map-tiles.ts";
import type { ClusteredPlaceRow } from "./place-search-sql.ts";
import {
  decodePoint,
  searchPlacesAdaptiveCluster,
  searchPlacesHybrid,
} from "./place-search-sql.ts";
import {
  seedFriendship,
  seedPlace,
  seedTierList,
  seedTierListPlace,
  seedVisit,
} from "./search-testing.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";
import {
  resolveTierListFilter,
  visibleTierListIds,
} from "./tier-list-visibility.ts";

const { skip } = await resolveTestDatabase();

const userCtx = (viewerId: string | null): Ctx => ({
  viewerId,
  kind: "user",
  requestId: "r",
});

/** A ~1km box around the fixture places: below the 2km "never cluster" zoom. */
const BOUNDS = {
  west: -83.01,
  south: 39.99,
  east: -82.99,
  north: 40.01,
} as const;

/**
 * Owner, friend, stranger; a tier list at `privacy` holding one place, and a
 * second place that is *not* on any tier list so an unfiltered search has
 * something else to return.
 */
const scenario = async (
  db: DbOrTx,
  privacy: "PUBLIC" | "FRIENDS" | "PRIVATE",
) => {
  const owner = await seedUser(db);
  const friend = await seedUser(db);
  const stranger = await seedUser(db);
  await seedFriendship(db, owner, friend);

  const listed = await seedPlace(db, {
    name: "Secret Wine Bar",
    lng: -83.0,
    lat: 40.0,
  });
  const unlisted = await seedPlace(db, {
    name: "Public Coffee Shop",
    lng: -83.001,
    lat: 40.001,
    primaryCategory: "coffee_shop",
  });

  const tierListId = await seedTierList(db, { createdById: owner, privacy });
  await seedTierListPlace(db, tierListId, listed);

  return { owner, friend, stranger, tierListId, listed, unlisted };
};

describe.skipIf(skip)(
  "the map path and tier-list privacy (target-stack §7)",
  () => {
    afterAll(closeTestDb);

    /* ------------------------------------------------------------------ */
    /* 1. The hole, reproduced                                             */
    /* ------------------------------------------------------------------ */

    describe("the ported SQL leaks on its own — this is the gap A3b recorded", () => {
      it("returns a PRIVATE tier list's places to a stranger who knows the id", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          // Exactly what `performStandardSearch` does today: the client's
          // `tierListIds` go straight into the function.
          const { rows } = await db.execute<{ id: string; name: string }>(sql`
          select id, name from public.search_places_adaptive_cluster(
            ${BOUNDS.west}::float8, ${BOUNDS.south}::float8,
            ${BOUNDS.east}::float8, ${BOUNDS.north}::float8,
            null::text[], null::float8, null::text, null::uuid, 500::int,
            ${`{${s.tierListId}}`}::uuid[]
          )
        `);
          expect(rows.map((row) => row.name)).toEqual(["Secret Wine Bar"]);
        });
      });
    });

    /* ------------------------------------------------------------------ */
    /* 2. The gate                                                         */
    /* ------------------------------------------------------------------ */

    describe("`searchPlacesAdaptiveCluster` enforces `canSeeTierList`", () => {
      const names = (rows: readonly { readonly name: string }[]) =>
        rows.map((row) => row.name);

      const run = async (db: DbOrTx, ctx: Ctx, tierListId: string) =>
        searchPlacesAdaptiveCluster(db, ctx, {
          bounds: BOUNDS,
          categoryFilter: [],
          minRating: null,
          visitStatusFilter: null,
          resultLimit: 500,
          tierListFilter: await resolveTierListFilter(db, ctx, [tierListId]),
        });

      it("PRIVATE: the owner sees it; friend and stranger get nothing", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          expect(names(await run(db, userCtx(s.owner), s.tierListId))).toEqual([
            "Secret Wine Bar",
          ]);
          expect(names(await run(db, userCtx(s.friend), s.tierListId))).toEqual(
            [],
          );
          expect(
            names(await run(db, userCtx(s.stranger), s.tierListId)),
          ).toEqual([]);
        });
      });

      it("FRIENDS: owner and friend see it; stranger gets nothing", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "FRIENDS");
          expect(names(await run(db, userCtx(s.owner), s.tierListId))).toEqual([
            "Secret Wine Bar",
          ]);
          expect(names(await run(db, userCtx(s.friend), s.tierListId))).toEqual(
            ["Secret Wine Bar"],
          );
          expect(
            names(await run(db, userCtx(s.stranger), s.tierListId)),
          ).toEqual([]);
        });
      });

      it("PUBLIC: all three see it", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PUBLIC");
          for (const viewer of [s.owner, s.friend, s.stranger]) {
            expect(names(await run(db, userCtx(viewer), s.tierListId))).toEqual(
              ["Secret Wine Bar"],
            );
          }
        });
      });

      it("an invisible filter returns nothing — it does not silently widen", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          // The trap: reducing the filter to NULL would return *both* places —
          // strictly more than the viewer asked for, from a denied filter.
          const denied = names(
            await run(db, userCtx(s.stranger), s.tierListId),
          );
          expect(denied).toEqual([]);

          const unfiltered = await searchPlacesAdaptiveCluster(
            db,
            userCtx(s.stranger),
            {
              bounds: BOUNDS,
              categoryFilter: [],
              minRating: null,
              visitStatusFilter: null,
              resultLimit: 500,
              tierListFilter: { kind: "none" },
            },
          );
          expect(names(unfiltered).sort()).toEqual([
            "Public Coffee Shop",
            "Secret Wine Bar",
          ]);
        });
      });

      it("filters a mixed request down to the visible ids", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          const publicList = await seedTierList(db, {
            createdById: s.stranger,
            privacy: "PUBLIC",
          });
          await seedTierListPlace(db, publicList, s.unlisted);

          const ctx = userCtx(s.stranger);
          const filter = await resolveTierListFilter(db, ctx, [
            s.tierListId,
            publicList,
          ]);
          expect(filter).toEqual({ kind: "filter", ids: [publicList] });

          const rows = await searchPlacesAdaptiveCluster(db, ctx, {
            bounds: BOUNDS,
            categoryFilter: [],
            minRating: null,
            visitStatusFilter: null,
            resultLimit: 500,
            tierListFilter: filter,
          });
          expect(rows.map((row) => row.name)).toEqual(["Public Coffee Shop"]);
        });
      });

      it("the visit filter reads the *viewer's* interactions, never a supplied id", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PUBLIC");
          await seedVisit(db, s.owner, s.listed, true);

          // The owner has visited one place; the stranger has visited nothing.
          // `filter_user_id` is taken from ctx, so the same arguments give the
          // two viewers different — and correct — answers.
          const forOwner = await searchPlacesAdaptiveCluster(
            db,
            userCtx(s.owner),
            {
              bounds: BOUNDS,
              categoryFilter: [],
              minRating: null,
              visitStatusFilter: "visited",
              resultLimit: 500,
              tierListFilter: { kind: "none" },
            },
          );
          const forStranger = await searchPlacesAdaptiveCluster(
            db,
            userCtx(s.stranger),
            {
              bounds: BOUNDS,
              categoryFilter: [],
              minRating: null,
              visitStatusFilter: "visited",
              resultLimit: 500,
              tierListFilter: { kind: "none" },
            },
          );
          expect(forOwner.map((r) => r.name)).toEqual(["Secret Wine Bar"]);
          expect(forStranger.map((r) => r.name)).toEqual([]);
        });
      });
    });

    describe("`searchPlacesHybrid` has the same hole and the same gate", () => {
      it("refuses a stranger's private tier-list filter", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          const ctx = userCtx(s.stranger);

          const leaked = await db.execute<{ name: string }>(sql`
          select name from public.search_places_hybrid(
            'wine', null::text[], null::float8[],
            null::float8, null::float8, null::float8, null::float8,
            null::float8, 50::int, ${`{${s.tierListId}}`}::uuid[], null::text[]
          )
        `);
          expect(leaked.rows.map((r) => r.name)).toEqual(["Secret Wine Bar"]);

          const gated = await searchPlacesHybrid(db, {
            searchQuery: "wine",
            matchedCategories: [],
            categoryScores: [],
            bounds: null,
            minRating: null,
            resultLimit: 50,
            tierListFilter: await resolveTierListFilter(db, ctx, [
              s.tierListId,
            ]),
            filterCategories: [],
          });
          expect(gated).toEqual([]);
        });
      });
    });

    it("H-1: the place a search names is never crowded out, and one shared word is not a match", async () => {
      await withTestDb(async (db) => {
        // More near misses than the whole read keeps, before the named place.
        for (let i = 0; i < 12; i += 1) {
          await seedPlace(db, {
            name: `Elm${i} Strasse`,
            lng: 8.5,
            lat: 47.4,
            rating: 5,
          });
          await seedPlace(db, {
            name: `Öak Strasse Annexe ${i}`,
            lng: 8.5,
            lat: 47.4,
            rating: 5,
          });
        }
        const named = await seedPlace(db, {
          name: "Öak Strasse",
          lng: 8.6,
          lat: 47.4,
        });
        const find = (searchQuery: string, resultLimit: number) =>
          searchPlacesHybrid(db, {
            searchQuery,
            matchedCategories: [],
            categoryScores: [],
            bounds: null,
            minRating: null,
            resultLimit,
            tierListFilter: { kind: "none" },
            filterCategories: [],
          });
        for (const query of ["Öak Strasse", "oak strasse", "OAK STRASSE"]) {
          expect((await find(query, 2))[0]?.id).toBe(named);
        }
        const names = (await find("oak strasse", 50)).map((row) => row.name);
        expect(names).toHaveLength(13);
        expect(names.filter((name) => name.startsWith("Elm"))).toEqual([]);
        // A misspelling still finds it.
        expect((await find("oak strase", 50)).map((row) => row.id)).toContain(
          named,
        );
        // A phrase in another script is not a match for every name.
        expect(await find("東京酒場", 50)).toEqual([]);
      });
    });

    it("L12: a place is found with or without its accents", async () => {
      await withTestDb(async (db) => {
        const accented = await seedPlace(db, {
          name: "Café Zürich Qxv",
          lng: 8.5,
          lat: 47.4,
        });
        const plain = await seedPlace(db, {
          name: "Boulangerie Francaise Qxv",
          lng: 8.6,
          lat: 47.4,
        });
        const find = async (searchQuery: string) =>
          (
            await searchPlacesHybrid(db, {
              searchQuery,
              matchedCategories: [],
              categoryScores: [],
              bounds: null,
              minRating: null,
              resultLimit: 1,
              tierListFilter: { kind: "none" },
              filterCategories: [],
            })
          ).map((row) => row.id);
        expect(await find("cafe zurich qxv")).toEqual([accented]);
        expect(await find("boulangerie française qxv")).toEqual([plain]);
      });
    });

    describe("`visibleTierListIds`", () => {
      it("drops ids that do not exist, indistinguishably from private ones", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          const missing = "99999999-9999-4999-8999-999999999999";
          expect(
            await visibleTierListIds(db, userCtx(s.stranger), [
              s.tierListId,
              missing,
            ]),
          ).toEqual([]);
        });
      });

      it("an admin ctx bypasses the policy (§1.6)", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PRIVATE");
          expect(
            await visibleTierListIds(
              db,
              { viewerId: s.stranger, kind: "admin", requestId: "r" },
              [s.tierListId],
            ),
          ).toEqual([s.tierListId]);
        });
      });
    });

    /* ------------------------------------------------------------------ */
    /* 3. The gate cannot be routed around                                 */
    /* ------------------------------------------------------------------ */

    describe("nothing else in services/actors calls the tier-list-reading SQL", () => {
      it("names `search_places_adaptive_cluster` and `search_places_hybrid` in one module only", () => {
        // `fileURLToPath(new URL(".."))` keeps a trailing slash; drop it so the
        // paths `walk` builds have exactly one separator.
        const root = fileURLToPath(new URL("..", import.meta.url)).replace(
          /\/$/,
          "",
        );
        const files: string[] = [];
        const walk = (dir: string): void => {
          for (const entry of readdirSync(dir)) {
            const path = `${dir}/${entry}`;
            if (statSync(path).isDirectory()) walk(path);
            else if (path.endsWith(".ts")) files.push(path);
          }
        };
        walk(root);

        const offenders = files
          .filter(
            (path) =>
              path !== `${root}/lib/place-search-sql.ts` &&
              // Test files are excluded, on `system-ctx.test.ts`'s precedent:
              // calling the raw function is how *this* file demonstrates the
              // gap, and how `place-search-actor.test.ts` reads the deployed
              // body back with `pg_get_functiondef`. The fence is about
              // production modules.
              !path.endsWith(".test.ts"),
          )
          .filter((path) => {
            const source = readFileSync(path, "utf8");
            return (
              source.includes("search_places_adaptive_cluster(") ||
              source.includes("search_places_hybrid(")
            );
          })
          .map((path) => path.slice(root.length));

        expect(
          offenders,
          [
            "",
            "A module outside `lib/place-search-sql.ts` calls a SQL function that",
            "reads `tier_list_items`. Both are SECURITY INVOKER and enforce no",
            "visibility of their own (target-stack.md §7); the only safe call is",
            "the wrapper, which takes a `TierListFilter` that has already been",
            "through `resolveTierListFilter`. Call that instead.",
            "",
          ].join("\n"),
        ).toEqual([]);
      });
    });

    describe("decodePoint", () => {
      it("decodes the EWKB a RETURNS TABLE geography column produces", async () => {
        await withTestDb(async (db) => {
          const s = await scenario(db, "PUBLIC");
          const rows = await searchPlacesAdaptiveCluster(db, userCtx(s.owner), {
            bounds: BOUNDS,
            categoryFilter: [],
            minRating: null,
            visitStatusFilter: null,
            resultLimit: 500,
            tierListFilter: { kind: "none" },
          });
          const bar = rows.find((row) => row.name === "Secret Wine Bar");
          const point = decodePoint(bar?.location);
          expect(point?.lng).toBeCloseTo(-83.0, 6);
          expect(point?.lat).toBeCloseTo(40.0, 6);
        });
      });
    });

    /* ------------------------------------------------------------------ */
    /* C1b — `ClusteredPlaceRow` must match the deployed function          */
    /* ------------------------------------------------------------------ */

    describe("`ClusteredPlaceRow` (C1b)", () => {
      /**
       * `satisfies Record<keyof ClusteredPlaceRow, true>` forces this object's
       * key set to be *exactly* `ClusteredPlaceRow`'s — add, remove or rename a
       * field on the type and this literal fails to typecheck. Combined with
       * the runtime assertion below (the deployed function's actual
       * `RETURNS TABLE` columns, read via `pg_get_functiondef`, not eyeballed
       * from the migration source), a drift in *either* direction — the type
       * or the SQL — fails this test.
       */
      const clusteredPlaceRowKeys = {
        id: true,
        name: true,
        location: true,
        primary_category: true,
        categories: true,
        street_address: true,
        locality: true,
        region: true,
        price_level: true,
        rating: true,
        is_verified: true,
        is_cluster: true,
        cluster_id: true,
        cluster_count: true,
        cluster_center: true,
        cluster_bounds: true,
        confidence: true,
        postcode: true,
        country_code: true,
        phone: true,
        website: true,
        email: true,
        hours: true,
        review_count: true,
        viewport_area_km2: true,
        density_per_km2: true,
        clustering_applied: true,
      } satisfies Record<keyof ClusteredPlaceRow, true>;

      it("has exactly the columns `search_places_adaptive_cluster` returns", async () => {
        await withTestDb(async (db) => {
          // The regprocedure signature is the parameter *types* only (no
          // names, no defaults) — this is the same call `DROP FUNCTION IF
          // EXISTS` in the hand-written SQL lane spells out, so it stays valid
          // across a `CREATE OR REPLACE` that only touches the body.
          const { rows } = await db.execute<{ def: string }>(sql`
            select pg_get_functiondef(
              'public.search_places_adaptive_cluster(double precision, double precision, double precision, double precision, text[], double precision, text, uuid, integer, uuid[], smallint[])'::regprocedure
            ) as def
          `);
          const def = rows[0]?.def ?? "";

          const match = /RETURNS TABLE\(([^)]*)\)/.exec(def);
          if (!match?.[1]) {
            throw new Error(
              "could not find a RETURNS TABLE(...) clause in pg_get_functiondef's output — has search_places_adaptive_cluster stopped returning a table?",
            );
          }
          // Every fragment is `column_name type…` (types are never
          // comma-bearing here — `double precision`, `text[]`, `character`,
          // `geography`, `numeric`, `jsonb` — so a plain top-level split is
          // safe); the column name is the first token.
          const actualColumns = match[1]
            .split(",")
            .map((fragment) => fragment.trim().split(/\s+/)[0])
            .filter((name): name is string => !!name);

          expect(new Set(actualColumns)).toEqual(
            new Set(Object.keys(clusteredPlaceRowKeys)),
          );
          // Guards against the split producing duplicates/empties that would
          // make the Set comparison above pass for the wrong reason.
          expect(actualColumns).toHaveLength(
            Object.keys(clusteredPlaceRowKeys).length,
          );
        });
      });
    });
  },
);

describe.skipIf(skip)(
  "C2-6: kinds in search_places_adaptive_cluster (FR-8)",
  () => {
    afterAll(closeTestDb);

    const CATEGORIES = [
      ...Object.values(MAP_KIND_CATEGORIES).flat(),
      "xrestaurant",
      "_restaurant",
      "korean_restaurant",
      "casino",
      "music_venue",
      "not_a_kind",
      "",
    ];

    it("map_kind_slot is mapKindSlotOf and kindSlotSql, for every category and null", async () => {
      await withTestDb(async (db) => {
        const values = sql.join(
          [...CATEGORIES.map((c) => sql`(${c}::text)`), sql`(null::text)`],
          sql`, `,
        );
        const { rows } = await db.execute<{
          category: string | null;
          fn: number;
          ts: number;
        }>(sql`
        select src.kind as category,
               public.map_kind_slot(src.kind)::int as fn,
               ${kindSlotSql(sql`src.kind`)}::int as ts
        from (values ${values}) as src(kind)`);
        expect(rows).toHaveLength(CATEGORIES.length + 1);
        for (const row of rows) {
          const want = mapKindSlotOf(row.category);
          expect([row.category, row.fn]).toEqual([row.category, want]);
          expect([row.category, row.ts]).toEqual([row.category, want]);
        }
      });
    });

    it("kindSlots keeps the places whose primary category is of those kinds", async () => {
      await withTestDb(async (db) => {
        const at = (i: number) => ({ lng: -83.005 + i * 0.001, lat: 40 });
        const seeded: Record<string, string> = {};
        for (const [i, category] of [
          "thai_restaurant",
          "xrestaurant",
          "cafe",
          "wine_bar",
        ].entries()) {
          seeded[category] = await seedPlace(db, {
            name: `Kind ${category}`,
            ...at(i),
            primaryCategory: category,
            // An extra category of another kind never makes it pass.
            extraCategories: ["cafe"],
          });
        }
        const ids = async (kinds: readonly (typeof MAP_KINDS)[number][]) =>
          (
            await searchPlacesAdaptiveCluster(db, userCtx(null), {
              bounds: BOUNDS,
              categoryFilter: [],
              kindSlots: kinds.map((kind) => MAP_KINDS.indexOf(kind)),
              minRating: null,
              visitStatusFilter: null,
              resultLimit: 500,
              tierListFilter: { kind: "none" },
            })
          )
            .map((row) => row.id)
            .sort();
        expect(await ids(["food"])).toEqual([seeded.thai_restaurant].sort());
        expect(await ids(["coffee"])).toEqual([seeded.cafe].sort());
        expect(await ids(["food", "wine"])).toEqual(
          [seeded.thai_restaurant, seeded.wine_bar].sort(),
        );
        expect(await ids([])).toHaveLength(4);
      });
    });
  },
);
