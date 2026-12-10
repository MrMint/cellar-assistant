/**
 * The fix round's fixture rows (phase 5B fixdata), checked without a stack:
 *  - F-52 (FI2-13): a seeded date reads as the same calendar day in US and European zones;
 *  - F-50 (FI2-11): rewriting a note leaves the review's `updated_at` alone (triggers off);
 *  - F-56 (H5-76): the demo seed writes a note as the plain string the client reads.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeAll, describe, expect, it } from "vitest";
import type { NotesDb } from "./seed-5b.ts";

const SCRIPTS = fileURLToPath(new URL("../../", import.meta.url));
const ZONES = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "Europe/London",
  "Europe/Berlin",
];
const dayIn = (at: Date, timeZone: string) =>
  at.toLocaleDateString("en-CA", { timeZone });

let api: typeof import("./api.ts");
beforeAll(async () => {
  process.env.DATABASE_URL ??= "postgres://u:p@127.0.0.1:1/none";
  process.env.BETTER_AUTH_URL ??= "http://127.0.0.1:1";
  process.env.GRAPHQL_API_URL ??= "http://127.0.0.1:1/graphql";
  process.env.AUTH_TRUSTED_ORIGIN ??= "http://127.0.0.1:1";
  process.env.CELLAR_FIXTURE_TODAY = "2026-12-02";
  api = await import("./api.ts");
});

describe("seeded dates (F-52)", () => {
  it("land on their own calendar day in every US and European zone", () => {
    for (const d of [1, 2, 9, 37, 120, 300]) {
      for (const hour of [
        api.MIDDAY_UTC - 1,
        api.MIDDAY_UTC,
        api.MIDDAY_UTC + 1,
      ]) {
        const at = api.daysAgo(d, hour);
        const utcDay = at.toISOString().slice(0, 10);
        for (const z of ZONES)
          expect(dayIn(at, z), `${d}d ${hour}h ${z}`).toBe(utcDay);
      }
      const plain = api.daysAgo(d);
      for (const z of ZONES)
        expect(dayIn(plain, z)).toBe(plain.toISOString().slice(0, 10));
    }
  });

  it("are never passed an hour that crosses midnight in a US zone", () => {
    const files = [
      join(SCRIPTS, "demo-seed.ts"),
      ...readdirSync(join(SCRIPTS, "fixtures"), { recursive: true })
        .map(String)
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .map((f) => join(SCRIPTS, "fixtures", f)),
    ];
    const literal = /daysAgo\([^()]*(?:\([^()]*\)[^()]*)*,\s*(\d+)\s*\)/g;
    const early: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(literal)) {
        const hour = Number(m[1]);
        if (hour < 15 || hour > 23) early.push(`${f}: ${m[0]}`);
      }
    }
    expect(early).toEqual([]);
  });
});

describe("normalizeReviewNotes (F-50)", () => {
  it("rewrites the notes with triggers off, so updated_at keeps the review's date", async () => {
    const { normalizeReviewNotes } = await import("./seed-5b.ts");
    const dialect = new PgDialect();
    const log: string[] = [];
    let inTx = false;
    const fake: NotesDb = {
      execute: async (q) => {
        const text = dialect.sqlToQuery(q).sql.replace(/\s+/g, " ").trim();
        log.push(`${inTx ? "tx" : "db"}: ${text}`);
        return text.startsWith("select")
          ? {
              rows: [
                { id: "r1", text: { text: "Brambly." } },
                { id: "r2", text: { body: "kept" } },
              ],
            }
          : { rows: [] };
      },
      transaction: async (fn) => {
        inTx = true;
        try {
          return await fn(fake);
        } finally {
          inTx = false;
        }
      },
    };
    expect(await normalizeReviewNotes(fake)).toBe(1);
    const writes = log.filter((l) => !l.includes("select"));
    expect(writes).toEqual([
      "tx: set local session_replication_role = replica",
      "tx: update item_reviews set text = $1::json where id = $2::uuid",
    ]);
  });
});

describe("demo seed notes (F-56)", () => {
  it("sends a review's note as a plain string, never { text }", () => {
    const src = readFileSync(join(SCRIPTS, "demo-seed.ts"), "utf8");
    expect(src).not.toMatch(/text:\s*\{\s*text\s*\}/);
    expect(src).toMatch(/\{\s*text\s*\}\),/);
  });
});
