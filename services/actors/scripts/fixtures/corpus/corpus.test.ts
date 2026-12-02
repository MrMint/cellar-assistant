/**
 * The `scale` corpus, checked as data with no stack (boards-cast plan, S4): it meets L2's shape
 * targets on top of demo's, it is the same on every build, and no string in it is on the owner's
 * private denylist (L1). Photo share is left out until photos land (L4).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ITEMS as DEMO_ITEMS,
  REVIEWS as DEMO_REVIEWS,
  TIER_LISTS as DEMO_TIER_LISTS,
} from "../../demo-seed-data.ts";
import { buildCorpus, demoBottlesOfMe, scaleCorpus, TARGETS } from "./scale.ts";

const c = scaleCorpus();
const within = (n: number, target: number, pct: number): void => {
  expect(n).toBeGreaterThanOrEqual(Math.floor(target * (1 - pct)));
  expect(n).toBeLessThanOrEqual(Math.ceil(target * (1 + pct)));
};

describe("scale corpus: L2 shape on top of demo", () => {
  it("brings the main account to about 240 bottles and 190 ratings", () => {
    within(demoBottlesOfMe() + c.bottles.length, TARGETS.bottles, 0.05);
    const mine = c.reviews.filter((r) => r.user === "me").length;
    within(DEMO_REVIEWS.me.length + mine, TARGETS.ratings, 0.05);
  });

  it("spreads bottles across the six types and several cellars", () => {
    const type = new Map(c.items.map((i) => [i.key, i.type]));
    const types = new Set(c.bottles.map((b) => type.get(b.item)));
    expect([...types].sort()).toEqual(
      ["BEER", "COFFEE", "SAKE", "SPIRIT", "TEA", "WINE"].sort(),
    );
    expect(new Set(c.bottles.map((b) => b.cellar)).size).toBeGreaterThanOrEqual(
      4,
    );
    for (const b of c.bottles)
      expect(c.cellars.map((x) => x.key)).toContain(b.cellar);
  });

  it("logs a year of drinking", () => {
    const days = c.logs.filter((l) => l.user === "me").map((l) => l.daysAgo);
    expect(Math.min(...days)).toBeLessThanOrEqual(7);
    expect(Math.max(...days)).toBeGreaterThanOrEqual(330);
  });

  it("has at least two lists, one of them 113 places in 11/15/42/22/23 (L15)", () => {
    const mine = [
      ...DEMO_TIER_LISTS.filter((t) => t.owner === "me"),
      ...c.tierLists.filter((t) => t.owner === "me"),
    ];
    expect(mine.length).toBeGreaterThanOrEqual(2);
    const places = c.tierLists.find(
      (t) => t.owner === "me" && t.listType === "place",
    );
    expect(places?.entries.length).toBe(113);
    const bands = [5, 4, 3, 2, 1, 0].map(
      (b) => places?.entries.filter(([band]) => band === b).length,
    );
    expect(bands).toEqual([11, 15, 42, 22, 23, 0]);
    const keys = new Set(c.places.map((p) => p.key));
    for (const [, key] of places?.entries ?? [])
      expect(keys.has(key)).toBe(true);
    expect(new Set(places?.entries.map(([, k]) => k)).size).toBe(113);
  });

  it("makes 113 places with distinct names and coordinates", () => {
    expect(c.places).toHaveLength(113);
    expect(new Set(c.places.map((p) => p.name)).size).toBe(113);
    expect(new Set(c.places.map((p) => `${p.lat},${p.lng}`)).size).toBe(113);
  });

  it("gives friends about 40 things in the last 60 days, and two pending requests (L19)", () => {
    const friends = ["test2", "maya", "omar"];
    const recent =
      c.reviews.filter((r) => friends.includes(r.user) && r.daysAgo <= 60)
        .length +
      c.logs.filter((l) => friends.includes(l.user) && l.daysAgo <= 60).length +
      c.moves.length;
    within(recent, TARGETS.friendActivity, 0.15);
    expect(new Set(c.moves.map((m) => m.owner))).toEqual(new Set(friends));
    expect(c.requests.filter((r) => r.to === "me")).toHaveLength(1);
    expect(c.requests.filter((r) => r.from === "me")).toHaveLength(1);
  });
});

describe("scale corpus: long tails", () => {
  it("has long names, missing vintages and unique names per type", () => {
    expect(c.items.some((i) => i.name.length > 70)).toBe(true);
    expect(c.items.some((i) => i.brand.length > 40)).toBe(true);
    expect(
      c.items.filter((i) => i.type === "WINE" && i.attrs.vintage === null)
        .length,
    ).toBeGreaterThanOrEqual(3);
    const demoNames = new Set(DEMO_ITEMS.map((i) => i.name));
    for (const i of c.items) expect(demoNames.has(i.name)).toBe(false);
    expect(new Set(c.items.map((i) => `${i.type}:${i.name}`)).size).toBe(
      c.items.length,
    );
  });

  it("has empty and long notes", () => {
    const mine = c.reviews.filter((r) => r.user === "me");
    expect(mine.some((r) => r.text === undefined)).toBe(true);
    expect(mine.some((r) => (r.text?.length ?? 0) > 300)).toBe(true);
    expect(c.logs.some((l) => (l.note?.length ?? 0) > 300)).toBe(true);
  });

  it("keeps a few items in two cellars", () => {
    const cellars = new Map<string, Set<string>>();
    for (const b of c.bottles)
      cellars.set(b.item, (cellars.get(b.item) ?? new Set()).add(b.cellar));
    const twice = [...cellars.values()].filter((s) => s.size > 1).length;
    expect(twice).toBeGreaterThanOrEqual(3);
    expect(new Set(c.bottles.map((b) => b.key)).size).toBe(c.bottles.length);
  });

  it("has items that are never bought", () => {
    const owned = new Set(c.bottles.map((b) => b.item));
    expect(c.items.some((i) => !owned.has(i.key))).toBe(true);
  });
});

describe("scale corpus: deterministic", () => {
  it("builds the same names, counts and ranks twice", () => {
    expect(JSON.stringify(buildCorpus())).toBe(JSON.stringify(buildCorpus()));
  });
});

/** Every string in the corpus, keys aside. */
const strings = (x: unknown, out: string[] = []): string[] => {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) for (const v of x) strings(v, out);
  else if (x !== null && typeof x === "object")
    for (const v of Object.values(x)) strings(v, out);
  return out;
};

const DENYLIST = process.env.CELLAR_PRIVATE_DENYLIST;

describe("scale corpus: private denylist (L1)", () => {
  it.skipIf(DENYLIST === undefined || DENYLIST === "")(
    "holds no string from the denylist file CELLAR_PRIVATE_DENYLIST names",
    () => {
      const terms = readFileSync(DENYLIST ?? "", "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "" && !l.startsWith("#"));
      expect(terms.length).toBeGreaterThan(0);
      const corpus = strings(c).map((s) => s.toLowerCase());
      const hits: string[] = [];
      for (const term of terms) {
        const t = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(
          `(^|[^\\p{L}\\p{N}])${t}($|[^\\p{L}\\p{N}])`,
          "u",
        );
        // The term itself is not printed: the list is private.
        if (corpus.some((s) => re.test(s)))
          hits.push(`#${terms.indexOf(term) + 1}`);
      }
      expect(hits, "denylist lines found in the corpus").toEqual([]);
    },
  );
});
