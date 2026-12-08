/**
 * seed-5b.ts without a stack: which review bodies are rewritten (ITM-52), the stand-in place
 * photo is a well-formed RGB PNG and the top four are the list's own order (LST-49), and the two
 * Ridge modes write what open-bottle and finish-ask need (H5-45).
 */
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { resolveRuns } from "../registry.ts";
import { recastMode } from "../stages/recast.ts";
import {
  legacyNote,
  PHOTO_COUNT,
  PHOTO_TINTS,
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
