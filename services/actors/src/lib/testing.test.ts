/** The harness's own promises: which database a test file runs against. */
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  closeTestDb,
  resolveTestDatabase,
  taggedDatabaseName,
  withTestDb,
} from "./testing.ts";

const { skip } = await resolveTestDatabase();

describe("taggedDatabaseName", () => {
  const suffix = "_run_123_1700000000";

  it("puts the tag before the run suffix, which test-db.sh drops by", () => {
    expect(taggedDatabaseName(`cellar_test${suffix}`, suffix, "w3")).toBe(
      `cellar_test_w3${suffix}`,
    );
  });

  it("shortens the base, never the tag or the suffix, to 63 bytes", () => {
    const long = `cellar_test_${"x".repeat(60)}`.slice(0, 63 - suffix.length);
    const names = ["w1", "w12"].map((tag) =>
      taggedDatabaseName(`${long}${suffix}`, suffix, tag),
    );
    expect(names.every((name) => name.length === 63)).toBe(true);
    expect(names[0]?.endsWith(`_w1${suffix}`)).toBe(true);
    expect(names[1]?.endsWith(`_w12${suffix}`)).toBe(true);
    expect(names.every((name) => name.startsWith("cellar_test"))).toBe(true);
  });
});

describe.skipIf(skip)("the database a test file runs against", () => {
  afterAll(closeTestDb);

  // Without a run database (a URL somebody else manages) there is no clone.
  it.skipIf(process.env.ACTORS_TEST_RUN_DATABASE_URL === undefined)(
    "is its worker slot's own, not the run's shared one",
    async () => {
      const { rows } = await withTestDb((db) =>
        db.execute<{ name: string }>(sql`select current_database() as name`),
      );
      const slot = process.env.VITEST_POOL_ID ?? "";
      const suffix = process.env.ACTORS_TEST_RUN_SUFFIX ?? "";
      expect(rows[0]?.name.endsWith(`_w${slot}${suffix}`)).toBe(true);
    },
  );
});
