/**
 * The stages' pool waits longer for a connection than the service pool does (FI-15): a seed runs
 * right after the stack restarts, when a 5 s connect timeout fails under load. No stack needed:
 * making the pool opens no connection.
 */
import { describe, expect, it } from "vitest";
import { db, STAGE_CONNECT_TIMEOUT_MS } from "./db.ts";

describe("the stages' Postgres handle", () => {
  it("waits up to a minute for a connection, not the service's 5 s", () => {
    process.env.DATABASE_URL ??= "postgres://u:p@127.0.0.1:1/none";
    process.env.BETTER_AUTH_URL ??= "http://127.0.0.1:1";
    process.env.GRAPHQL_API_URL ??= "http://127.0.0.1:1/graphql";
    process.env.AUTH_TRUSTED_ORIGIN ??= "http://127.0.0.1:1";
    expect(STAGE_CONNECT_TIMEOUT_MS).toBeGreaterThanOrEqual(30_000);
    expect(db().$client.options.connectionTimeoutMillis).toBe(
      STAGE_CONNECT_TIMEOUT_MS,
    );
  });
});
