/**
 * The snapshot key changes with what decides a fixture's data, and only with that
 * (boards-cast plan, S3). Built on a temp tree, not the repo, so the cases are exact.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixtureToday } from "./cli.ts";
import { type KeyRoots, ledgerHead, snapshotKey } from "./snapshot-key.ts";

let root = "";
let roots: KeyRoots;
const put = (rel: string, body: string) => {
  const p = join(root, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "s3-snapshot-key-"));
  roots = {
    scriptsDir: join(root, "scripts"),
    migrationsDir: join(root, "migrations"),
  };
  put("scripts/fixtures/registry.ts", "registry");
  put("scripts/fixtures/corpus/items.json", "[1]");
  put("scripts/fixtures/stages/scale.ts", "scale");
  put("scripts/demo-seed.ts", "demo");
  put("scripts/demo-seed-data.ts", "data");
  put("scripts/seed.ts", "seed");
  put("scripts/reference-data.json", "{}");
  put("scripts/operator.ts", "unrelated");
  put("migrations/20260101000000_a/migration.sql", "a");
  put("migrations/20260102000000_b/migration.sql", "b");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const key = (name = "full", today = "2026-12-01") =>
  snapshotKey(name, today, roots);

describe("snapshotKey", () => {
  it("is stable for the same inputs", () => {
    expect(key()).toBe(key());
    expect(key()).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes with the fixture name and with TODAY", () => {
    expect(key("demo")).not.toBe(key("full"));
    expect(key("full", "2026-11-30")).not.toBe(key("full", "2026-12-01"));
  });

  it.each([
    "scripts/fixtures/corpus/items.json",
    "scripts/fixtures/stages/scale.ts",
    "scripts/fixtures/registry.ts",
    "scripts/demo-seed-data.ts",
    "scripts/seed.ts",
    "scripts/reference-data.json",
  ])("changes when %s changes", (rel) => {
    const before = key();
    put(rel, "changed");
    expect(key()).not.toBe(before);
  });

  it("changes when a corpus file is added", () => {
    const before = key();
    put("scripts/fixtures/corpus/places.json", "[]");
    expect(key()).not.toBe(before);
  });

  it("changes with the migration ledger head", () => {
    const before = key();
    put("migrations/20260103000000_c/migration.sql", "c");
    expect(ledgerHead(roots)).toBe("20260103000000_c");
    expect(key()).not.toBe(before);
  });

  it("ignores tests, the README and files outside the corpus", () => {
    const before = key();
    put("scripts/fixtures/registry.test.ts", "test");
    put("scripts/fixtures/README.md", "readme");
    put("scripts/operator.ts", "still unrelated");
    expect(key()).toBe(before);
  });
});

describe("fixtureToday", () => {
  const now = new Date(2026, 11, 2, 9, 0, 0);
  it("defaults to the local date", () => {
    expect(fixtureToday(undefined, now)).toBe("2026-12-02");
    expect(fixtureToday("", now)).toBe("2026-12-02");
  });
  it("accepts today and earlier", () => {
    expect(fixtureToday("2026-12-02", now)).toBe("2026-12-02");
    expect(fixtureToday("2025-06-30", now)).toBe("2025-06-30");
  });
  it("refuses a later date and a malformed one", () => {
    expect(() => fixtureToday("2026-12-03", now)).toThrow(/later than today/);
    expect(() => fixtureToday("12/01/2026", now)).toThrow(/ISO date/);
  });
});
