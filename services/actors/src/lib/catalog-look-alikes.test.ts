/** H-18 (L12): a name read without its accents finds the catalog's accented one. */
import { foldAccents } from "@cellar-assistant/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { lookAlikeRows, normalisedName } from "./catalog-look-alikes.ts";
import { seedWine } from "./search-testing.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";

const { skip } = await resolveTestDatabase();

describe("normalisedName", () => {
  it("folds as makers are folded, on the client too", () => {
    const text = "Æblerov ŒUF Weiß Øl Łódź Đà ısı Crème d’Ñandú";
    expect(normalisedName(text)).toBe(foldAccents(text));
  });

  it("sets spacing, case and accents aside", () => {
    expect(normalisedName("  Château  PÉTRUS ")).toBe("chateau petrus");
    expect(normalisedName("Château Pétrus")).not.toBe(
      normalisedName("Château Palmer"),
    );
  });
});

describe.skipIf(skip)("lookAlikeRows", () => {
  afterAll(closeTestDb);

  it("scores an accent-only difference as the same name, both ways", async () => {
    await withTestDb(async (db) => {
      const me = await seedUser(db);
      const accented = await seedWine(db, me, "Zzâteau Pétrûs");
      const plain = await seedWine(db, me, "Qqueyras Medoc");
      const look = (name: string) =>
        db.transaction((tx) => lookAlikeRows(tx, name, ["WINE"], 5));
      expect(await look("Zzateau Petrus")).toEqual([
        expect.objectContaining({ item_id: accented.id, score: 1 }),
      ]);
      expect(await look("Qquéyras Médoc")).toEqual([
        expect.objectContaining({ item_id: plain.id, score: 1 }),
      ]);
    });
  });
});
