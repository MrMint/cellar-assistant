import { afterAll, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "./db.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";

/** The store reads the process's own pool; the test's transaction stands in. */
const held = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("./db.ts", async (original) => ({
  ...(await original<typeof import("./db.ts")>()),
  actorDb: () => held.db as DbOrTx,
}));

const { betterAuthProfileStore } = await import("./profile-store.ts");
const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("betterAuthProfileStore", () => {
  afterAll(closeTestDb);

  it("L12: finds a person with or without their accents, by search and by count", async () => {
    await withTestDb(async (db) => {
      held.db = db;
      const accented = await seedUser(db, { displayName: "Zoë Qxvart" });
      const plain = await seedUser(db, { displayName: "Andre Qxvart" });
      const store = betterAuthProfileStore();
      for (const [term, id] of [
        ["zoe qxv", accented],
        ["André Qxv", plain],
      ] as const) {
        const input = { term, excludeIds: [], limit: 5 };
        expect((await store.search(input)).map((row) => row.id)).toEqual([id]);
        expect(await store.count(input)).toBe(1);
      }
    });
  });
});
