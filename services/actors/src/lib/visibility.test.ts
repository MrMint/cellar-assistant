/**
 * `friendshipsOf` in `./visibility.ts` holds nothing between calls: every
 * call reads `friends`, so a friendship written by any actor host — or by
 * SQL by hand — is seen by the very next read, on both sides, with no wait
 * and no invalidation call. A fake handle stands in for `friends` and counts
 * the reads; the SQL itself is covered by every visibility test that runs
 * against Postgres.
 */
import type { Friendship } from "@cellar-assistant/policy";
import { describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import { friendshipsOf, policyFriendships } from "./visibility.ts";

const VIEWER = "00000000-0000-4000-8000-000000000001";
const FRIEND = "00000000-0000-4000-8000-000000000002";

/**
 * A handle whose `select().from().where()` answers the current `table`,
 * filtered to rows touching the viewer the way the real read is (either
 * column). `pool: true` gives it a `$client`, the mark of the pooled `Db`.
 */
const fakeFriends = (options: { pool: boolean; fail?: boolean }) => {
  let reads = 0;
  let table: Friendship[] = [];
  let asked = "";
  const handle = {
    select: () => ({
      from: () => ({
        where: () => {
          reads += 1;
          if (options.fail === true) {
            return Promise.reject(new Error("db down"));
          }
          const id = asked;
          return Promise.resolve(
            table.filter((r) => r.userId === id || r.friendId === id),
          );
        },
      }),
    }),
    ...(options.pool ? { $client: {} } : {}),
  };
  const db = handle as unknown as DbOrTx;
  return {
    db,
    reads: () => reads,
    set: (rows: Friendship[]) => {
      table = rows;
    },
    // The fake cannot see the Drizzle predicate, so a read names its viewer.
    read: (viewerId: string) => {
      asked = viewerId;
      return friendshipsOf(db, viewerId);
    },
  };
};

const BOTH_WAYS: Friendship[] = [
  { userId: VIEWER, friendId: FRIEND },
  { userId: FRIEND, friendId: VIEWER },
];

describe("friendshipsOf reads `friends` on every call", () => {
  it("sees an accepted friendship on the next read, both sides, with no wait", async () => {
    const f = fakeFriends({ pool: true });
    expect(await f.read(VIEWER)).toEqual([]);
    expect(await f.read(FRIEND)).toEqual([]);
    // Another host accepts: one row lands first (the outbox window), then both.
    const oneWay = [{ userId: FRIEND, friendId: VIEWER }];
    f.set(oneWay);
    expect(await f.read(VIEWER)).toEqual(oneWay);
    expect(await f.read(FRIEND)).toEqual(oneWay);
    f.set(BOTH_WAYS);
    expect(await f.read(VIEWER)).toEqual(BOTH_WAYS);
    expect(await f.read(FRIEND)).toEqual(BOTH_WAYS);
  });

  it("sees a removed friendship gone on the next read, both sides, with no wait", async () => {
    const f = fakeFriends({ pool: true });
    f.set(BOTH_WAYS);
    expect(await f.read(VIEWER)).toEqual(BOTH_WAYS);
    expect(await f.read(FRIEND)).toEqual(BOTH_WAYS);
    f.set([]);
    expect(await f.read(VIEWER)).toEqual([]);
    expect(await f.read(FRIEND)).toEqual([]);
  });

  it("reads once per call, pooled handle or transaction alike", async () => {
    for (const pool of [true, false]) {
      const f = fakeFriends({ pool });
      f.set(BOTH_WAYS);
      await Promise.all([f.read(VIEWER), f.read(VIEWER)]);
      await f.read(VIEWER);
      await policyFriendships(f.db, {
        kind: "user",
        viewerId: VIEWER,
        requestId: "r",
      });
      expect(f.reads()).toBe(4);
    }
  });

  it("passes a failed read through, and the next call reads again", async () => {
    const failing = fakeFriends({ pool: true, fail: true });
    await expect(failing.read(VIEWER)).rejects.toThrow("db down");
    const f = fakeFriends({ pool: true });
    f.set(BOTH_WAYS);
    expect(await f.read(VIEWER)).toEqual(BOTH_WAYS);
  });
});
