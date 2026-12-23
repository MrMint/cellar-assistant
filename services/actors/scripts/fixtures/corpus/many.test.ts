/**
 * Finish-many's people and file (qa2 PR 2): the board's counts, from the data alone. The stages
 * write exactly this list, so a count that moves here moves the screen.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  bottleCounts,
  IMPORT_COUNTS,
  importCsv,
  importFile,
  MANY_COUNTS,
  type ManyNeed,
  manyDrafts,
} from "./many.ts";

const CSV = fileURLToPath(
  new URL(
    "../../../../../packages/board-harness/assets/cellar-200.csv",
    import.meta.url,
  ),
);
const sum = (rows: readonly { readonly quantity: number }[]) =>
  rows.reduce((s, r) => s + r.quantity, 0);

describe("many: To finish with 240 drafts", () => {
  const { drafts, catalog } = manyDrafts();
  const of = (need: ManyNeed) => drafts.filter((d) => d.need === need);

  it("has the board's drafts, ready ones and what the rest lack", () => {
    expect(drafts).toHaveLength(MANY_COUNTS.drafts);
    expect(new Set(drafts.map((d) => d.key)).size).toBe(drafts.length);
    expect(of("READY")).toHaveLength(MANY_COUNTS.ready);
    expect({
      SEVERAL_MATCHES: of("SEVERAL_MATCHES").length,
      NO_YEAR: of("NO_YEAR").length,
      CHECK_NAME: of("CHECK_NAME").length,
      NO_KIND: of("NO_KIND").length,
      NO_NAME: of("NO_NAME").length + of("PHOTO").length,
      NO_CELLAR: of("NO_CELLAR").length,
    }).toEqual(MANY_COUNTS.needs);
  });

  it("sends the board's bottles to each cellar", () => {
    expect(sum(of("READY"))).toBe(MANY_COUNTS.bottles);
    for (const [name, [drinks, bottles]] of Object.entries(
      MANY_COUNTS.cellars,
    )) {
      const there = of("READY").filter((d) => d.cellar === name);
      expect([there.length, sum(there)]).toEqual([drinks, bottles]);
    }
  });

  it("gives every ready draft a name, a style where its kind needs one, and a new drink", () => {
    const known = new Set(catalog.map((i) => i.key));
    for (const d of of("READY")) {
      expect(d.name, d.key).toBeTruthy();
      expect(known.has(d.key), d.key).toBe(false);
      if (d.type === "WINE") expect(d.attrs.style, d.key).toBeTruthy();
      if (d.type === "SPIRIT") expect(d.attrs.spiritType, d.key).toBeTruthy();
    }
  });

  it("matches several drinks of the catalog, two apiece, and no year on No year", () => {
    const known = new Set(catalog.map((i) => i.key));
    for (const d of of("SEVERAL_MATCHES")) {
      expect(new Set(d.candidates).size).toBe(2);
      for (const c of d.candidates ?? []) expect(known.has(c), c).toBe(true);
    }
    for (const d of of("NO_YEAR"))
      expect([d.type, "vintage" in d.attrs]).toEqual(["WINE", false]);
  });
});

describe("many: the 200-row file", () => {
  const { rows, catalog } = importFile();
  const of = (...groups: string[]) =>
    rows.filter((r) => groups.includes(r.group));

  it("has the board's rows and bottles", () => {
    expect(rows).toHaveLength(IMPORT_COUNTS.rows);
    expect(of("NEW", "CATALOG")).toHaveLength(IMPORT_COUNTS.ready);
    expect(sum(of("NEW", "CATALOG"))).toBe(IMPORT_COUNTS.readyBottles);
    expect(of("NEW")).toHaveLength(IMPORT_COUNTS.readyNew);
    expect(of("IN_CELLAR", "IN_DRAFT")).toHaveLength(IMPORT_COUNTS.have);
    expect(sum(of("IN_CELLAR", "IN_DRAFT"))).toBe(IMPORT_COUNTS.haveBottles);
    expect(of("IN_CELLAR")).toHaveLength(IMPORT_COUNTS.inCellar);
    for (const [group, n] of Object.entries(IMPORT_COUNTS.notReady))
      expect(of(group), group).toHaveLength(n);
  });

  it("matches only drinks the catalog holds", () => {
    const known = new Set(catalog.map((i) => i.key));
    expect(known.size).toBe(catalog.length);
    for (const r of of("CATALOG", "IN_CELLAR"))
      expect(known.has(r.item?.key ?? "")).toBe(true);
    for (const r of of("NEW", "IN_DRAFT", "NO_KIND", "NO_YEAR"))
      expect(known.has(r.item?.key ?? "")).toBe(false);
  });

  it("is the file the harness hands to the import", () => {
    // To write it again: `node services/actors/scripts/fixtures/corpus/many-csv.ts`.
    expect(readFileSync(CSV, "utf8")).toBe(importCsv(rows));
  });
});

describe("bottleCounts", () => {
  it("adds up, stays within 1 to 12 and repeats itself", () => {
    const counts = bottleCounts(133, 306, "x");
    expect(counts.reduce((s, n) => s + n, 0)).toBe(306);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...counts)).toBeLessThanOrEqual(12);
    expect(bottleCounts(133, 306, "x")).toEqual(counts);
    expect(() => bottleCounts(3, 2, "x")).toThrow();
  });
});
