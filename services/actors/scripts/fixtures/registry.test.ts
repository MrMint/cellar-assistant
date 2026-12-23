/**
 * The fixture registry composes, and reading a stage's info runs nothing (boards-cast plan, S3).
 *
 * Composition is checked against stub stage files this test writes, so it holds before S4's
 * stages land; the same checks run against the real `stages/` once every file is there.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renews } from "./run.ts";

const spawned: string[] = [];
const connected: string[] = [];

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      spawned.push(`${name} ${String(args[0])}`);
      throw new Error(`${name} called while importing a stage`);
    };
  return {
    ...real,
    default: real,
    spawn: record("spawn"),
    spawnSync: record("spawnSync"),
    exec: record("exec"),
    execSync: record("execSync"),
    execFile: record("execFile"),
    execFileSync: record("execFileSync"),
    fork: record("fork"),
  };
});

vi.mock("pg", async (orig) => {
  const real = await orig<typeof import("pg")>();
  class Client {
    constructor() {
      connected.push("pg.Client");
      throw new Error("pg.Client constructed while importing a stage");
    }
  }
  class Pool {
    constructor() {
      connected.push("pg.Pool");
      throw new Error("pg.Pool constructed while importing a stage");
    }
  }
  return { ...real, default: { ...real, Client, Pool }, Client, Pool };
});

const {
  FIXTURES,
  STAGES_DIR,
  fixtureUsers,
  loadStageInfo,
  resolveRuns,
  validate,
} = await import("./registry.ts");
const { SEED_USERS } = await import("./types.ts");

const stageNames = [
  ...new Set(FIXTURES.flatMap((f) => f.runs.map((r) => r.stage))),
];

let stubDir = "";

beforeAll(() => {
  stubDir = mkdtempSync(join(tmpdir(), "s3-fixture-stages-"));
  for (const name of stageNames) {
    writeFileSync(
      join(stubDir, `${name}.ts`),
      [
        `export const stage = { name: ${JSON.stringify(name)}, line: "stub",`,
        `  users: [{ key: "me", email: "me@example.test" }, { key: ${JSON.stringify(`${name}-friend`)}, email: ${JSON.stringify(`${name}@example.test`)} }] };`,
        "if (import.meta.main) { throw new Error('stub stage ran'); }",
        "",
      ].join("\n"),
    );
  }
});

afterAll(() => {
  if (stubDir !== "") rmSync(stubDir, { recursive: true, force: true });
});

describe("registry", () => {
  it("names every fixture once", () => {
    const names = FIXTURES.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        "first-run",
        "demo",
        "full",
        "empty-cellar",
        "drafts-waiting",
      ]),
    );
  });

  it("composes bases first, in order (L16)", () => {
    const stages = (n: string) => resolveRuns(n).map((r) => r.stage);
    expect(stages("first-run")).toEqual([]);
    expect(stages("demo")).toEqual(["demo"]);
    expect(stages("full")).toEqual(["demo", "scale", "recast", "flavour"]);
    expect(stages("empty-cellar")).toEqual([
      "demo",
      "scale",
      "recast",
      "flavour",
      "empty-cellar",
    ]);
    expect(stages("drafts-waiting")).toEqual(["drafts"]);
  });

  it("finds every run's stage (stub stages)", () => {
    expect(validate(FIXTURES, stubDir)).toEqual([]);
  });

  it.skipIf(!stageNames.every((n) => existsSync(join(STAGES_DIR, `${n}.ts`))))(
    "finds every run's stage (the real stages/)",
    () => {
      expect(validate()).toEqual([]);
    },
  );

  it("reports a duplicate name, an unknown base, a cycle and a missing stage", () => {
    const problems = validate(
      [
        { name: "a", line: "", runs: [] },
        { name: "a", line: "", runs: [] },
        { name: "b", line: "", base: "nope", runs: [] },
        { name: "c", line: "", base: "d", runs: [] },
        { name: "d", line: "", base: "c", runs: [] },
        { name: "e", line: "", runs: [{ stage: "missing-stage" }] },
      ],
      stubDir,
    );
    expect(problems.join("\n")).toMatch(/duplicate fixture name "a"/);
    expect(problems.join("\n")).toMatch(/b: no fixture named "nope"/);
    expect(problems.join("\n")).toMatch(/c: fixture base cycle/);
    expect(problems.join("\n")).toMatch(/e: stage "missing-stage" has no file/);
  });

  it("lets a stage rename a seed account it names by email", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s3-fixture-rename-"));
    try {
      writeFileSync(
        join(dir, "one.ts"),
        'export const stage = { name: "one", line: "x", users: [{ key: "me", email: "test@test.com" }, { key: "maya", email: "maya@example.test" }] };\n',
      );
      const users = await fixtureUsers(
        "x",
        [{ name: "x", line: "", runs: [{ stage: "one" }] }],
        dir,
      );
      expect(users).toEqual([
        { key: "me", email: "test@test.com" },
        { key: "test2", email: "test2@test.com" },
        { key: "maya", email: "maya@example.test" },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists the seed users first, then each stage's, once per key", async () => {
    const users = await fixtureUsers("full", FIXTURES, stubDir);
    expect(users.slice(0, 2)).toEqual([...SEED_USERS]);
    expect(users.map((u) => u.key)).toEqual([
      "test",
      "test2",
      "me",
      "demo-friend",
      "scale-friend",
      "recast-friend",
      "flavour-friend",
    ]);
  });
});

describe("restoring a snapshot", () => {
  it("renews the canning dates of every fixture Drink tonight is drawn on", () => {
    for (const name of [
      "cellars-at-places",
      "tonight-skips",
      "tonight-one",
      "tonight-all-skipped",
    ])
      expect(renews(name), name).toBe(true);
    expect(renews("full")).toBe(false);
  });
});

describe("importing a stage's info", () => {
  it("makes no network call, spawns nothing and opens no database", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("fetch while importing a stage"));
    try {
      const dirs = [stubDir];
      if (existsSync(STAGES_DIR)) dirs.push(STAGES_DIR);
      let loaded = 0;
      for (const dir of dirs) {
        for (const name of stageNames) {
          if (!existsSync(join(dir, `${name}.ts`))) continue;
          const info = await loadStageInfo(name, dir);
          expect(info.name).toBe(name);
          expect(info.line.length).toBeGreaterThan(0);
          loaded++;
        }
      }
      expect(loaded).toBeGreaterThanOrEqual(stageNames.length);
      // Anything a stage started on import gets a moment to reach the spies.
      await new Promise((r) => setTimeout(r, 50));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(spawned).toEqual([]);
      expect(connected).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
