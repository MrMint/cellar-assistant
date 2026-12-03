/**
 * The photo lists (boards-cast plan, MC-photos and L4): `WANTED.json` names corpus items, about
 * half of them, each with a search phrase; `ATTRIBUTION.json` names corpus items and files that
 * are on disk, each with a source, an author and an open licence.
 */
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scaleCorpus } from "../corpus/scale.ts";
import { PHOTOS_DIR, readAttribution, readWanted } from "./photos.ts";

const keys = new Set(scaleCorpus().items.map((i) => i.key));

describe("photos/WANTED.json", () => {
  const wanted = readWanted();
  it("names only corpus items, once each, with a query", () => {
    for (const w of wanted) {
      expect(keys.has(w.item), w.item).toBe(true);
      expect(w.query.trim()).not.toBe("");
    }
    expect(new Set(wanted.map((w) => w.item)).size).toBe(wanted.length);
  });
  it("asks for about half of the items", () => {
    expect(wanted.length / keys.size).toBeGreaterThanOrEqual(0.4);
    expect(wanted.length / keys.size).toBeLessThanOrEqual(0.6);
  });
});

describe("photos/ATTRIBUTION.json", () => {
  it("names corpus items and files on disk, under an open licence", () => {
    for (const a of readAttribution()) {
      expect(keys.has(a.item), a.item).toBe(true);
      expect(existsSync(`${PHOTOS_DIR}${a.file}`), a.file).toBe(true);
      expect(a.source).not.toBe("");
      expect(a.author).not.toBe("");
      expect(a.licence).toMatch(/^(CC0|Public domain|CC BY(-SA)?( [0-9.]+)?)$/);
    }
  });
});
