/**
 * DSB-14: a bounded read fails in time, as a recognisable statement timeout,
 * and the tighter setting never outlives it.
 */
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  isStatementTimeout,
  withStatementTimeout,
} from "./statement-timeout.ts";
import { closeTestDb, resolveTestDatabase, withTestDb } from "./testing.ts";

const { skip } = await resolveTestDatabase();

describe("isStatementTimeout", () => {
  it("knows 57014 bare or wrapped, and nothing else", () => {
    expect(isStatementTimeout({ code: "57014" })).toBe(true);
    expect(
      isStatementTimeout(new Error("x", { cause: { code: "57014" } })),
    ).toBe(true);
    expect(isStatementTimeout({ code: "40001" })).toBe(false);
    expect(isStatementTimeout(new Error("x"))).toBe(false);
    expect(isStatementTimeout(null)).toBe(false);
  });
});

describe.skipIf(skip)("withStatementTimeout", () => {
  afterAll(closeTestDb);

  const setting = async (db: Parameters<typeof withStatementTimeout>[0]) => {
    const { rows } = await db.execute<{ s: string }>(
      sql`select current_setting('statement_timeout') as s`,
    );
    return rows[0]?.s;
  };

  it("cancels a read that outlasts it, and the setting goes back", async () => {
    await withTestDb(async (db) => {
      const before = await setting(db);
      const started = Date.now();
      const error = await withStatementTimeout(db, 50, (tx) =>
        tx.execute(sql`select pg_sleep(2)`),
      ).catch((e: unknown) => e);
      expect(isStatementTimeout(error)).toBe(true);
      expect(Date.now() - started).toBeLessThan(1500);
      expect(await setting(db)).toBe(before);
    });
  });

  it("answers a read inside it, and the setting goes back", async () => {
    await withTestDb(async (db) => {
      const before = await setting(db);
      const inside = await withStatementTimeout(db, 2000, (tx) => setting(tx));
      expect(inside).toBe("2s");
      expect(await setting(db)).toBe(before);
    });
  });

  it("refuses a budget that is not a positive whole ms", async () => {
    await withTestDb(async (db) => {
      await expect(
        withStatementTimeout(db, 0, async () => 1),
      ).rejects.toBeInstanceOf(RangeError);
    });
  });
});
