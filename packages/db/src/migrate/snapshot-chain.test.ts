/**
 * The migrations' drizzle snapshots form one chain with a single head.
 *
 * Two branches that each generate a migration from the same parent leave two
 * heads once both merge. The later-merged one can then carry the earlier
 * timestamp, and a database that already applied the other refuses it as out of
 * order: release 1.8.0's `flavour_profiles` (stamped 2026-12-08 05:05) sorted
 * before `place_user_photos` (2026-12-08 11:07), which production already had,
 * so production's deploy stopped at `db:migrate`.
 *
 * If this fails, the newer branch rebases onto main and regenerates its
 * migration (`bunx drizzle-kit generate` in packages/db), so it chains from the
 * current head and sorts after it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { MIGRATIONS_DIR } from "./ledger.ts";

type Snapshot = { id: string; prevIds?: string[] };

const snapshots = readdirSync(MIGRATIONS_DIR)
  .sort()
  .filter((name) => statSync(join(MIGRATIONS_DIR, name)).isDirectory())
  .map((name) => ({ name, path: join(MIGRATIONS_DIR, name, "snapshot.json") }))
  .filter(({ path }) => existsSync(path))
  .map(({ name, path }) => ({
    name,
    snapshot: JSON.parse(readFileSync(path, "utf8")) as Snapshot,
  }));

describe("the migration snapshot chain", () => {
  test("has exactly one head", () => {
    const parents = new Set(snapshots.flatMap((s) => s.snapshot.prevIds ?? []));
    const heads = snapshots
      .filter((s) => !parents.has(s.snapshot.id))
      .map((s) => s.name);
    expect(heads).toEqual([snapshots.at(-1)?.name]);
  });

  test("its head is the newest migration, so nothing sorts after it", () => {
    const newest = snapshots.at(-1);
    const previous = snapshots.at(-2);
    expect(newest?.snapshot.prevIds).toContain(previous?.snapshot.id);
  });
});
