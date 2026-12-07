/**
 * The photo lists (boards-cast plan, MC-photos and L4): `WANTED.json` names corpus items, about
 * half of them, each with a search phrase; `ATTRIBUTION.json` names corpus items and files that
 * are on disk, each with a source, an author and an open licence.
 */
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ITEMS as DEMO_ITEMS } from "../../demo-seed-data.ts";
import { LABELLED } from "../corpus/labelled.ts";
import { scaleCorpus } from "../corpus/scale.ts";
import {
  loadStandIns,
  PHOTOS_DIR,
  readAttribution,
  readWanted,
  STAND_INS,
} from "./photos.ts";

const keys = new Set(scaleCorpus().items.map((i) => i.key));
/** A photo of a real product demo already has attaches to demo's item. */
const demoKeys = new Set(DEMO_ITEMS.map((i) => i.key));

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
      expect(keys.has(a.item) || demoKeys.has(a.item), a.item).toBe(true);
      expect(existsSync(`${PHOTOS_DIR}${a.file}`), a.file).toBe(true);
      expect(a.source).not.toBe("");
      expect(a.author).not.toBe("");
      expect(a.licence).toMatch(/^(CC0|Public domain|CC BY(-SA)?( [0-9.]+)?)$/);
    }
  });

  it("puts each photo on an item named for its label (FR-8, W-4)", () => {
    const items = new Map(scaleCorpus().items.map((i) => [i.key, i]));
    for (const a of readAttribution()) {
      const item = items.get(a.item);
      if (item === undefined) continue; // a demo item: a real product already
      const label = LABELLED[a.item];
      expect(label, `${a.file} → ${a.item} has no label reading`).toBeDefined();
      expect(item.name).toBe(label?.name);
      expect(item.brand).toBe(label?.brand);
      // A label that can't be read names no producer.
      if (label?.legible === false) expect(item.brand).toBe("");
    }
  });

  it("reads every label once: no reading without a photo, one item per product", () => {
    const photographed = new Set(readAttribution().map((a) => a.item));
    for (const key of Object.keys(LABELLED))
      expect(photographed.has(key), key).toBe(true);
    const names = Object.values(LABELLED).map((l) => l.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("stand-in photos (phase 5A seed, CEL-22)", () => {
  const corpus = scaleCorpus().items;
  const all = [...corpus, ...DEMO_ITEMS];
  it("names six wines, each exactly one item, with a file on disk and no photo of its own", () => {
    expect(STAND_INS).toHaveLength(6);
    const own = new Set(readAttribution().map((a) => a.item));
    for (const s of STAND_INS) {
      const hits = all.filter((i) => i.name === s.name);
      expect(hits, s.name).toHaveLength(1);
      expect(hits[0]?.type).toBe("WINE");
      expect(own.has(hits[0]?.key ?? ""), s.name).toBe(false);
      expect(existsSync(`${PHOTOS_DIR}${s.file}`), s.file).toBe(true);
    }
  });

  it("refuses to put a wine's stand-in on an item of another type", async () => {
    await expect(
      loadStandIns("me@x", () => ({ id: "i", type: "BEER" }), [
        { name: "Cloudy Bay Sauvignon Blanc", file: "x_w050.jpg" },
      ]),
    ).rejects.toThrow(/is a BEER, not a wine/);
  });
});
