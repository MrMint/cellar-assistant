/**
 * F-38: `db:seed` waits as long for a connection as the fixture stages do
 * (60 s), not `createDb`'s 5 s, so a seed right after a restart under load
 * does not give up. No stack needed: making the pool opens no connection,
 * and importing the script does not run it.
 */
import { describe, expect, it } from "vitest";
import { STAGE_CONNECT_TIMEOUT_MS } from "./fixtures/lib/db.ts";
import { seedDb } from "./seed.ts";

describe("db:seed's Postgres handle", () => {
  it("waits the fixture stages' minute for a connection", async () => {
    const db = seedDb("postgres://u:p@127.0.0.1:1/none");
    try {
      expect(STAGE_CONNECT_TIMEOUT_MS).toBe(60_000);
      expect(db.$client.options.connectionTimeoutMillis).toBe(
        STAGE_CONNECT_TIMEOUT_MS,
      );
    } finally {
      await db.$client.end();
    }
  });
});
