/**
 * The per-viewer friendship cache in `./visibility.ts`: one read per viewer
 * within `FRIENDSHIPS_TTL_MS`, none of it inside a transaction, and dropped
 * by `forgetFriendships`. A fake handle counts the reads; the SQL itself is
 * covered by every visibility test that runs against Postgres.
 */
import type { Friendship } from "@cellar-assistant/policy";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "./db.ts";
import {
  FRIENDSHIPS_TTL_MS,
  forgetFriendships,
  friendshipsOf,
  policyFriendships,
} from "./visibility.ts";

const VIEWER = "00000000-0000-4000-8000-000000000001";
const FRIEND = "00000000-0000-4000-8000-000000000002";

/** A handle whose `select().from().where()` answers `rows` and counts. */
const fakeDb = (options: { pool: boolean; fail?: boolean }) => {
  let reads = 0;
  const rows: Friendship[] = [{ userId: VIEWER, friendId: FRIEND }];
  const handle = {
    select: () => ({
      from: () => ({
        where: () => {
          reads += 1;
          return options.fail === true
            ? Promise.reject(new Error("db down"))
            : Promise.resolve(rows);
        },
      }),
    }),
    ...(options.pool ? { $client: {} } : {}),
  };
  return { db: handle as unknown as DbOrTx, reads: () => reads };
};

afterEach(() => {
  forgetFriendships();
  vi.restoreAllMocks();
});

describe("friendshipsOf's per-viewer cache", () => {
  it("reads once for many asks inside the window, even concurrent ones", async () => {
    const { db, reads } = fakeDb({ pool: true });
    const ctx = {
      kind: "user",
      viewerId: VIEWER,
      requestId: "r",
    } as const;
    await Promise.all([friendshipsOf(db, VIEWER), friendshipsOf(db, VIEWER)]);
    await policyFriendships(db, ctx);
    expect(await friendshipsOf(db, VIEWER)).toEqual([
      { userId: VIEWER, friendId: FRIEND },
    ]);
    expect(reads()).toBe(1);
  });

  it("reads again once the window has passed", async () => {
    const { db, reads } = fakeDb({ pool: true });
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await friendshipsOf(db, VIEWER);
    clock.mockReturnValue(start + FRIENDSHIPS_TTL_MS - 1);
    await friendshipsOf(db, VIEWER);
    expect(reads()).toBe(1);
    clock.mockReturnValue(start + FRIENDSHIPS_TTL_MS);
    await friendshipsOf(db, VIEWER);
    expect(reads()).toBe(2);
  });

  it("reads again after forgetFriendships names the viewer (either side)", async () => {
    const { db, reads } = fakeDb({ pool: true });
    await friendshipsOf(db, VIEWER);
    await friendshipsOf(db, FRIEND);
    forgetFriendships(FRIEND, VIEWER);
    await friendshipsOf(db, VIEWER);
    await friendshipsOf(db, FRIEND);
    expect(reads()).toBe(4);
  });

  it("never caches inside a transaction", async () => {
    const { db, reads } = fakeDb({ pool: false });
    await friendshipsOf(db, VIEWER);
    await friendshipsOf(db, VIEWER);
    expect(reads()).toBe(2);
  });

  it("does not keep a failed read", async () => {
    const failing = fakeDb({ pool: true, fail: true });
    await expect(friendshipsOf(failing.db, VIEWER)).rejects.toThrow("db down");
    const { db, reads } = fakeDb({ pool: true });
    await friendshipsOf(db, VIEWER);
    expect(reads()).toBe(1);
  });
});
