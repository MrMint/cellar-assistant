/** The harness's names. That a file gets its own database: updated-at-triggers.test.ts. */
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  stampByTheClock,
  taggedDatabaseName,
  withTestDb,
} from "./testing.ts";

await resolveTestDatabase();
afterAll(closeTestDb);

describe("taggedDatabaseName", () => {
  const suffix = "_run_123_1700000000";

  it("puts the tag before the run suffix, which test-db.sh drops by", () => {
    expect(taggedDatabaseName(`cellar_test${suffix}`, suffix, "triggers")).toBe(
      `cellar_test_triggers${suffix}`,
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

describe("stampByTheClock", () => {
  /** Whether a second write's `updated_at` is later than the first's. */
  const stampMoves = async (db: DbOrTx): Promise<boolean> => {
    const { rows } = await db.execute<{ id: string }>(sql`
      insert into public.brands (name) values (gen_random_uuid()::text) returning id`);
    const id = rows[0]?.id;
    const write = async (): Promise<string> => {
      const written = await db.execute<{ at: string }>(sql`
        update public.brands set name = name || '.' where id = ${id}
        returning updated_at::text as at`);
      return written.rows[0]?.at ?? "";
    };
    const first = await write();
    return (await write()) !== first;
  };

  it("moves the stamp with every write, in the transaction that asked", async () => {
    await withTestDb(async (db) => {
      expect(await stampMoves(db)).toBe(false);
      await stampByTheClock(db);
      expect(await stampMoves(db)).toBe(true);
    });
    await withTestDb(async (db) => {
      expect(await stampMoves(db)).toBe(false);
    });
  });

  // A database somebody else manages gets the function replaced instead.
  it.skipIf(process.env.ACTORS_TEST_RUN_DATABASE_URL === undefined)(
    "does not wait for another test that asked",
    async () => {
      await withTestDb(async (first) => {
        await stampByTheClock(first);
        await withTestDb(async (second) => {
          await second.execute(sql`set local lock_timeout = '500ms'`);
          await stampByTheClock(second);
          expect(await stampMoves(second)).toBe(true);
        });
      });
    },
  );
});
