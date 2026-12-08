/**
 * seed-5b.ts without a stack: which review bodies are rewritten (ITM-52), the stand-in place
 * photo is a well-formed RGB PNG and the top four are the list's own order (LST-49), and the two
 * Ridge modes write what open-bottle and finish-ask need (H5-45).
 */
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FRIENDSHIPS, RECIPES, USERS } from "../../demo-seed-data.ts";
import { EXTRA_USERS } from "../corpus/words.ts";
import { resolveRuns } from "../registry.ts";
import { recastMode } from "../stages/recast.ts";
import {
  DISCOVER_LISTS,
  DISCOVER_PAGE,
  legacyNote,
  PHOTO_COUNT,
  PHOTO_TINTS,
  READY_INSIGHTS,
  RIDGE_MODES,
  tintedPng,
  topOf,
} from "./seed-5b.ts";

describe("legacyNote", () => {
  it("unwraps the demo seed's { text } body, the shape the client reads as no note", () => {
    expect(legacyNote({ text: "Brambly and fresh." })).toBe(
      "Brambly and fresh.",
    );
  });

  it("leaves every shape the client already reads, and empty bodies, alone", () => {
    expect(legacyNote("plain words")).toBeNull();
    expect(legacyNote({ root: { children: [] } })).toBeNull();
    expect(legacyNote({ body: "a body" })).toBeNull();
    expect(legacyNote({ text: "   " })).toBeNull();
    expect(legacyNote({ text: 3 })).toBeNull();
    expect(legacyNote(null)).toBeNull();
    expect(legacyNote(["x"])).toBeNull();
  });
});

describe("place photos", () => {
  it("draws a well-formed RGB PNG of the asked size", () => {
    const png = tintedPng([10, 20, 30], 8, 4);
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBe(8);
    expect(png.readUInt32BE(20)).toBe(4);
    expect(png[25]).toBe(2); // colour type RGB
    const at = png.indexOf("IDAT");
    const raw = inflateSync(
      png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)),
    );
    expect(raw.length).toBe((8 * 3 + 1) * 4);
    expect([...raw.subarray(1, 4)]).toEqual([10, 20, 30]);
  });

  it("takes the top four as the list draws them: band high to low, then position", () => {
    const rows = [
      { name: "c", band: 4, position: 0 },
      { name: "b", band: 5, position: 1 },
      { name: "a", band: 5, position: 0 },
      { name: "d", band: 4, position: 1 },
      { name: "e", band: 3, position: 0 },
    ];
    expect(topOf(rows, PHOTO_COUNT).map((r) => r.name)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(PHOTO_TINTS).toHaveLength(PHOTO_COUNT);
  });
});

describe("Ridge's bottle", () => {
  it("seals it (no open date, full) or leaves it open at 0%", () => {
    expect(RIDGE_MODES["ridge-sealed"]).toEqual({
      openAt: null,
      percentageRemaining: 100,
    });
    expect(RIDGE_MODES["ridge-empty"]).toEqual({ percentageRemaining: 0 });
  });

  it("is a fixture on top of full, each a recast --only mode", () => {
    for (const mode of ["ridge-sealed", "ridge-empty"] as const) {
      const runs = resolveRuns(mode);
      expect(runs.map((r) => r.stage)).toEqual([
        "demo",
        "scale",
        "recast",
        "recast",
      ]);
      expect(recastMode(runs.at(-1)?.args ?? [])).toBe(mode);
    }
    expect(() => recastMode(["--only", "ridge-full"])).toThrow(
      /takes unfriend, befriend, ridge-sealed, ridge-empty/,
    );
  });
});

describe("Discover lists (H5-70)", () => {
  const key = (email: string) =>
    [...USERS, ...EXTRA_USERS].find((u) => u.email === email)?.key;
  it("are one more than Discover's page, so Show more appears", () => {
    expect(DISCOVER_LISTS.length).toBe(DISCOVER_PAGE + 1);
  });
  it("belong to seeded users who are not me and not my friends", () => {
    const mine = new Set<string>(
      FRIENDSHIPS.filter((f) => f.includes("me")).flatMap((f) => [...f]),
    );
    for (const list of DISCOVER_LISTS) {
      const owner = key(list.owner);
      expect(owner, list.owner).toBeDefined();
      expect(mine.has(owner ?? "me"), list.owner).toBe(false);
    }
  });
  it("have distinct names, so their fixture ids don't collide", () => {
    expect(new Set(DISCOVER_LISTS.map((l) => l.name)).size).toBe(
      DISCOVER_LISTS.length,
    );
  });
});

describe("READY_INSIGHTS (H5-74)", () => {
  it("fills every heading the panel draws, palateProfile first since the panel needs it", () => {
    for (const v of Object.values(READY_INSIGHTS))
      expect(v.length).toBeGreaterThan(0);
    expect(Object.keys(READY_INSIGHTS)).toEqual([
      "palateProfile",
      "archetype",
      "archetypeDescription",
      "hotTake",
      "blindSpots",
      "recommendation",
    ]);
  });
});

describe("recipes named for whiskey (H5-54)", () => {
  it("give a name match, since recipe search reads names only without embeddings", () => {
    const named = RECIPES.filter(
      (r) => r.privacy === "PUBLIC" && /whiskey/i.test(r.name),
    );
    expect(named.length).toBeGreaterThanOrEqual(2);
  });
});
