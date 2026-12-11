/**
 * F-77 (FR-11): the viewer's own places under review take the map's visit
 * filter with the same definition as Me's places count: marked visited, or
 * named on one of the viewer's check-ins.
 */
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  seedCheckIn,
  seedPlace,
  seedVisit,
  seedWine,
} from "./search-testing.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";
import { ownUnsharedInBounds } from "./unshared-places.ts";

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("ownUnsharedInBounds visit filter (F-77)", () => {
  afterAll(closeTestDb);

  it("visited is marked visited or checked in at; unvisited is the rest", async () => {
    await withTestDb(async (db) => {
      const viewer = await seedUser(db);
      const stranger = await seedUser(db);
      const pending = (name: string, lng: number) =>
        seedPlace(db, {
          name,
          lng,
          lat: 40,
          reviewStatus: "pending",
          createdBy: viewer,
        });
      const marked = await pending("Marked", -83.01);
      const checked = await pending("Checked", -83.02);
      const theirs = await pending("Theirs", -83.03);
      await pending("Never", -83.04);

      await seedVisit(db, viewer, marked, true);
      const mine = await seedCheckIn(db, {
        userId: viewer,
        item: await seedWine(db, viewer),
      });
      await db.execute(
        sql`update public.check_ins set place_id = ${checked}::uuid where id = ${mine}::uuid`,
      );
      // A stranger's check-in is not the viewer's visit.
      const other = await seedCheckIn(db, {
        userId: stranger,
        item: await seedWine(db, stranger, "Their wine"),
      });
      await db.execute(
        sql`update public.check_ins set place_id = ${theirs}::uuid where id = ${other}::uuid`,
      );

      const names = async (visitStatus: "visited" | "unvisited") =>
        (
          await ownUnsharedInBounds(db, viewer, {
            bounds: { west: -84, south: 39, east: -82, north: 41 },
            categories: [],
            minRating: null,
            tierListIds: null,
            visitStatus,
            limit: 50,
          })
        )
          .map((row) => row.name)
          .sort();

      expect(await names("visited")).toEqual(["Checked", "Marked"]);
      expect(await names("unvisited")).toEqual(["Never", "Theirs"]);
    });
  });
});
