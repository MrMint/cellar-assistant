/**
 * `packages/db/migrations/20261212022003_places_swapped_coordinates`, run for
 * real: it swaps a place whose latitude and longitude are reversed, and
 * nothing else.
 *
 * The harness database already applied it (to no places), so the fixture is
 * seeded inside the harness's rolled-back transaction and the migration's
 * own SQL runs over it. One row per rule in the migration's header, each a
 * shape the 2026-12-10 production dump held:
 *
 * - swapped: an Erie, PA hotel stored at (lat -80.1, lng 42.1).
 * - kept by (1): a correct Russian place in a sparse cell whose swap lands
 *   among other Russian places. Russia's latitudes and longitudes overlap,
 *   so only "the stored point is already inside Russia" keeps it.
 * - kept by (2): Honolulu, outside the fixture's US extent, whose swap is no
 *   point at all (|157| > 90).
 * - kept by (3): a Kenyan beach resort filed as `ES`, whose swap lands in
 *   Madrid, but whose stored point is among Kenya's places.
 * - kept by (4): a US place whose swap lands inside the US extent but where
 *   no US places are.
 * - kept: a place with no country, in Antarctica.
 *
 * Then the migration runs again and swaps nothing.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import { closeTestDb, resolveTestDatabase, withTestDb } from "./testing.ts";

const { skip } = await resolveTestDatabase();

const MIGRATION = fileURLToPath(
  new URL(
    "../../../../packages/db/migrations/20261212022003_places_swapped_coordinates/migration.sql",
    import.meta.url,
  ),
);

const migrate = async (db: DbOrTx): Promise<number> => {
  const result = await db.execute(sql.raw(readFileSync(MIGRATION, "utf8")));
  return (result as unknown as { rowCount: number }).rowCount;
};

/** `n` places of one country, spread over a 0.8-degree square around a point. */
const seedCluster = async (
  db: DbOrTx,
  country: string | null,
  n: number,
  lat: number,
  lng: number,
): Promise<void> => {
  await db.execute(sql`
    insert into public.places (name, categories, location, country_code)
    select 'geofix cluster ' || g, array['restaurant'],
           st_setsrid(st_makepoint(${lng} - 0.4 + (g % 9) * 0.1,
                                   ${lat} - 0.4 + (g / 9 % 9) * 0.1), 4326)::geography,
           ${country}
      from generate_series(0, ${n - 1}) as g`);
};

const seedOne = async (
  db: DbOrTx,
  name: string,
  country: string | null,
  lat: number,
  lng: number,
): Promise<string> => {
  const rows = await db.execute(sql`
    insert into public.places (name, categories, location, country_code)
    values (${name}, array['hotel'],
            st_setsrid(st_makepoint(${lng}, ${lat}), 4326)::geography, ${country})
    returning id`);
  return (rows as unknown as { rows: { id: string }[] }).rows[0]?.id ?? "";
};

const pointOf = async (
  db: DbOrTx,
  id: string,
): Promise<{ lat: number; lng: number }> => {
  const rows = await db.execute(sql`
    select st_y(location::geometry) as lat, st_x(location::geometry) as lng
      from public.places where id = ${id}`);
  const row = (rows as unknown as { rows: { lat: number; lng: number }[] })
    .rows[0];
  return { lat: Number(row?.lat), lng: Number(row?.lng) };
};

describe.skipIf(skip)("migration places_swapped_coordinates", () => {
  afterAll(closeTestDb);

  it("swaps a place whose latitude and longitude are reversed, and nothing else", async () => {
    await withTestDb(async (db) => {
      // Each country's extent and density, from the places themselves. The
      // extent drops each country's outer 0.5%, so a country needs well over
      // 200 places for one bad row to fall outside it (production: 865,866
      // US places); 1,000 here.
      await seedCluster(db, "US", 1000, 42.1, -80.1); // around Erie, PA
      await seedCluster(db, "RU", 120, 55.7, 37.6); // Moscow
      await seedCluster(db, "RU", 40, 54.7, 56.0); // Ufa
      await seedCluster(db, "ES", 1000, 40.4, -3.7); // Madrid
      await seedCluster(db, "KE", 40, -3.9, 39.8); // the Kenyan coast

      const swapped = await seedOne(
        db,
        "Cobblestone Erie",
        "US",
        -80.105,
        42.128,
      );
      const russian = await seedOne(db, "correct, sparse", "RU", 56.0, 54.7);
      const honolulu = await seedOne(db, "Honolulu", "US", 21.3, -157.86);
      const kenyan = await seedOne(
        db,
        "Salama Beach Resort",
        "ES",
        -3.924,
        39.782,
      );
      const empty = await seedOne(
        db,
        "nobody near the swap",
        "US",
        -77.0,
        45.0,
      );
      const nowhere = await seedOne(db, "no country", null, -80.0, 42.0);

      expect(await migrate(db)).toBe(1);

      expect(await pointOf(db, swapped)).toEqual({ lat: 42.128, lng: -80.105 });
      expect(await pointOf(db, russian)).toEqual({ lat: 56.0, lng: 54.7 });
      expect(await pointOf(db, honolulu)).toEqual({ lat: 21.3, lng: -157.86 });
      expect(await pointOf(db, kenyan)).toEqual({ lat: -3.924, lng: 39.782 });
      expect(await pointOf(db, empty)).toEqual({ lat: -77.0, lng: 45.0 });
      expect(await pointOf(db, nowhere)).toEqual({ lat: -80.0, lng: 42.0 });

      expect(await migrate(db)).toBe(0);
    });
  });
});
