/**
 * `lib/api.ts`: the stack a fixture script writes to has no default (FR-4, C-5), `gql` keeps its
 * substitutions, and every `CELLAR_*` variable the fixture scripts read reaches them under
 * `bun run test`, whose turbo task runs in strict env mode (C-10).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { settleAnchor } from "../stages/demo.ts";
import { boardDaysAgo, dayBack, gql, readEnv, seedNow } from "./api.ts";

const STACK = {
  DATABASE_URL: "postgres://cellar:cellar@localhost:15433/cellar",
  BETTER_AUTH_URL: "http://localhost:13002",
  GRAPHQL_API_URL: "http://localhost:13001/graphql",
  AUTH_TRUSTED_ORIGIN: "http://localhost:13000",
};
const NOW = Date.parse("2026-11-20T15:00:00Z");

describe("readEnv", () => {
  it("refuses to run with no stack named, naming every missing setting", () => {
    expect(() => readEnv([], {}, NOW)).toThrow(
      /no default stack; set DATABASE_URL \(or --database-url\), BETTER_AUTH_URL \(or --auth-url\), GRAPHQL_API_URL \(or --api-url\), AUTH_TRUSTED_ORIGIN \(or --origin\)/,
    );
  });

  it("refuses when any one is missing or empty, never falling back to the shared lane", () => {
    for (const k of Object.keys(STACK)) {
      const without = { ...STACK, [k]: undefined };
      expect(() => readEnv([], without, NOW)).toThrow(new RegExp(k));
      expect(() => readEnv([], { ...STACK, [k]: "" }, NOW)).toThrow(
        new RegExp(k),
      );
    }
  });

  it("reads the variables, and a flag wins over its variable", () => {
    const e = readEnv(
      ["node", "scale.ts", "--database-url", "postgres://x/y"],
      STACK,
      NOW,
    );
    expect(e).toMatchObject({
      databaseUrl: "postgres://x/y",
      authUrl: STACK.BETTER_AUTH_URL,
      apiUrl: STACK.GRAPHQL_API_URL,
      origin: STACK.AUTH_TRUSTED_ORIGIN,
    });
    expect(e.today.getTime()).toBe(NOW);
    const flags = readEnv(
      [
        "--database-url",
        "d",
        "--auth-url",
        "a",
        "--api-url",
        "g",
        "--origin",
        "o",
      ],
      {},
      NOW,
    );
    expect(flags).toMatchObject({
      databaseUrl: "d",
      authUrl: "a",
      apiUrl: "g",
      origin: "o",
    });
  });

  it("pins today from CELLAR_FIXTURE_TODAY, never later than now", () => {
    const at = (v: string) =>
      readEnv([], { ...STACK, CELLAR_FIXTURE_TODAY: v }, NOW).today;
    expect(at("2026-06-01").toISOString()).toBe("2026-06-01T12:00:00.000Z");
    expect(at("2026-11-21").getTime()).toBe(NOW);
    expect(() => at("2026-11-23")).toThrow(/later than today/);
    expect(() => at("June")).toThrow(/not an ISO date/);
  });
});

describe("gql", () => {
  it("keeps its substitutions", () => {
    const PAGE = 100;
    const ERR = "... on ActorError { code }";
    expect(gql`query { a(first: ${PAGE}) { ${ERR} } }`).toBe(
      "query { a(first: 100) { ... on ActorError { code } } }",
    );
    expect(gql`query { b }`).toBe("query { b }");
  });
});

describe("turbo's actors#test env", () => {
  const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
  const FIXTURES = fileURLToPath(new URL("../", import.meta.url));
  // turbo.json is JSONC; its comments are whole lines.
  const turbo = JSON.parse(
    readFileSync(join(ROOT, "turbo.json"), "utf8")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n"),
  ) as { tasks: Record<string, { env?: string[] }> };
  const listed = new Set(
    turbo.tasks["@cellar-assistant/actors#test"]?.env ?? [],
  );

  const read = new Set<string>();
  const walk = (dir: string): void => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else if (d.name.endsWith(".ts")) {
        for (const m of readFileSync(p, "utf8").matchAll(
          /process\.env(?:\.|\[["'])(CELLAR_[A-Z_]+)/g,
        ))
          read.add(m[1] ?? "");
      }
    }
  };
  walk(FIXTURES);

  it("finds the variables the fixture scripts read", () => {
    expect(read.has("CELLAR_FIXTURE_LIVE_TEST")).toBe(true);
  });

  for (const name of [...read].sort()) {
    it(`passes ${name} through`, () => {
      expect(listed.has(name)).toBe(true);
    });
  }
});

describe("the boards' days (F-201, RV2-11)", () => {
  // The boards' day, and a wall clock well after it.
  const today = seedNow("2026-12-02", Date.parse("2026-12-08T15:00:00Z"));
  const wall = Date.parse("2026-12-08T15:00:00Z");
  const local = (d: Date) =>
    d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const at = (d: number, kind: Parameters<typeof boardDaysAgo>[1], h = 18) =>
    local(dayBack(today, boardDaysAgo(d, kind), h, wall));

  it("puts demo's drink logs and bottles on the day the boards draw", () => {
    // Ridge: a check-in 68 days back is Sep 26 on Cellars-Pour; bottles 420 back are Oct 9, 2025.
    expect(at(68, "demoLog", 22)).toBe("2026-09-26");
    expect(at(420, "demoAcquired")).toBe("2025-10-09");
  });

  it("puts scale's opened and finished bottles on the day the boards draw", () => {
    // Cellars-Shelves' finished diary: a bottle emptied a day back reads Nov 30, not Dec 1.
    expect(at(1, "scaleEmptied", 19)).toBe("2026-11-30");
    expect(at(4, "scaleOpened", 17)).toBe("2026-11-27");
  });

  it("leaves every other row on its offset, at local midday in US zones", () => {
    expect(local(dayBack(today, 205, 19, wall))).toBe("2026-05-11");
    expect(local(dayBack(today, 0, 18, wall))).toBe("2026-12-02");
  });
});

describe("the seed's today (L33)", () => {
  it("seedNow is the fixture day at noon UTC, and the wall clock without one", () => {
    expect(seedNow("2026-11-02", NOW)).toBe(Date.parse("2026-11-02T12:00:00Z"));
    expect(seedNow(undefined, NOW)).toBe(NOW);
    expect(seedNow("", NOW)).toBe(NOW);
  });

  it("seedNow never dates past the wall clock (logDrink refuses a future drankAt)", () => {
    expect(seedNow("2026-11-21", NOW)).toBe(NOW);
    expect(seedNow("2027-01-01", NOW)).toBe(NOW);
    expect(() => seedNow("soon", NOW)).toThrow(/not an ISO date/);
  });

  it("settleDates counts back from the fixture day, never from a later one", () => {
    const day = new Date("2026-11-02T12:00:00Z");
    expect(settleAnchor(day, NOW)).toEqual(day);
    expect(settleAnchor(new Date("2027-01-01T12:00:00Z"), NOW).getTime()).toBe(
      NOW,
    );
  });
});
