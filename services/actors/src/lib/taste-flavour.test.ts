import {
  FLAVOUR_AXES,
  FLAVOUR_LEAN_MIN_ITEMS,
  type FlavourLevel,
  ITEM_TYPES,
  type ItemType,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import type { TasteRating } from "./taste-agreement.ts";
import { type FlavourAxesLevels, flavourLeanOf } from "./taste-flavour.ts";

/* A small seeded PRNG, so every property run is reproducible from its seed. */
const mulberry32 = (initial: number) => {
  let state = initial;
  return () => {
    state += 0x6d2b79f5;
    return mix(state);
  };
};

const mix = (input: number): number => {
  let t = input;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const SCORES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

type Case = {
  ratings: TasteRating[];
  profiles: Map<string, FlavourAxesLevels>;
};

const randomCase = (seed: number): Case => {
  const rand = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T =>
    xs[Math.floor(rand() * xs.length)] as T;
  const ratings: TasteRating[] = [];
  const profiles = new Map<string, FlavourAxesLevels>();
  const count = Math.floor(rand() * 40);
  for (let i = 0; i < count; i++) {
    const type = pick(ITEM_TYPES);
    const itemId = `item-${seed}-${i}`;
    ratings.push({ type, itemId, score: pick(SCORES), style: null });
    if (rand() < 0.8) {
      profiles.set(
        `${type}:${itemId}`,
        Object.fromEntries(
          FLAVOUR_AXES[type].map((axis) => [
            axis.id,
            rand() < 0.2 ? null : (Math.floor(rand() * 5) as FlavourLevel),
          ]),
        ),
      );
    }
  }
  return { ratings, profiles };
};

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

const allLevels = (type: ItemType, level: FlavourLevel | null) =>
  Object.fromEntries(FLAVOUR_AXES[type].map((axis) => [axis.id, level]));

/** `n` BEER ratings at `score`, each with every axis at `level`. */
const beers = (
  n: number,
  score: number,
  level: FlavourLevel | null,
  prefix: string,
): Case => {
  const ratings: TasteRating[] = [];
  const profiles = new Map<string, FlavourAxesLevels>();
  for (let i = 0; i < n; i++) {
    const itemId = `${prefix}-${i}`;
    ratings.push({ type: "BEER", itemId, score, style: null });
    profiles.set(`BEER:${itemId}`, allLevels("BEER", level));
  }
  return { ratings, profiles };
};

const merge = (...cases: Case[]): Case => ({
  ratings: cases.flatMap((c) => c.ratings),
  profiles: new Map(cases.flatMap((c) => [...c.profiles])),
});

describe("flavourLeanOf — properties over random people", () => {
  it("every lean is within −1..1 and every axis is one of its type's", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      const lean = flavourLeanOf(ratings, profiles);
      for (const entry of lean?.byType ?? []) {
        const ids = FLAVOUR_AXES[entry.type].map((axis) => axis.id);
        for (const { axis, lean: value } of entry.axes) {
          expect(ids, `seed ${seed}`).toContain(axis);
          expect(value, `seed ${seed}`).toBeGreaterThanOrEqual(-1);
          expect(value, `seed ${seed}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("every rated type appears, with its rated and profiled counts; axes only at ≥ 8 profiled", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      const lean = flavourLeanOf(ratings, profiles);
      const anyProfiled = ratings.some((r) =>
        profiles.has(`${r.type}:${r.itemId}`),
      );
      expect(lean === null, `seed ${seed}`).toBe(!anyProfiled);
      if (lean === null) continue;
      for (const type of ITEM_TYPES) {
        const rated = ratings.filter((r) => r.type === type).length;
        const profiled = ratings.filter(
          (r) => r.type === type && profiles.has(`${type}:${r.itemId}`),
        ).length;
        const entry = lean.byType.find((e) => e.type === type);
        if (rated === 0) {
          expect(entry, `seed ${seed} ${type}`).toBeUndefined();
          continue;
        }
        expect(entry?.rated, `seed ${seed} ${type}`).toBe(rated);
        expect(entry?.items, `seed ${seed} ${type}`).toBe(profiled);
        if (profiled < FLAVOUR_LEAN_MIN_ITEMS) {
          expect(entry?.axes, `seed ${seed} ${type}`).toEqual([]);
        }
      }
      expect(lean.byType.map((e) => e.type)).toEqual(
        ITEM_TYPES.filter((t) => lean.byType.some((e) => e.type === t)),
      );
    }
  });

  it("an axis shows only when ≥ 8 profiled items have it non-null (L48)", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      for (const entry of flavourLeanOf(ratings, profiles)?.byType ?? []) {
        for (const { axis } of entry.axes) {
          const known = ratings.filter((r) => {
            if (r.type !== entry.type) return false;
            const level = profiles.get(`${r.type}:${r.itemId}`)?.[axis];
            return level !== null && level !== undefined;
          }).length;
          expect(
            known,
            `seed ${seed} ${entry.type} ${axis}`,
          ).toBeGreaterThanOrEqual(FLAVOUR_LEAN_MIN_ITEMS);
        }
      }
    }
  });

  it("is deterministic and independent of rating order", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      const reversed = [...ratings].reverse();
      expect(flavourLeanOf(reversed, profiles)).toEqual(
        flavourLeanOf(ratings, profiles),
      );
    }
  });

  it("mirroring every level (l → 4 − l) negates every lean", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      const mirrored = new Map(
        [...profiles].map(([key, levels]) => [
          key,
          Object.fromEntries(
            Object.entries(levels).map(([axis, level]) => [
              axis,
              level === null ? null : ((4 - level) as FlavourLevel),
            ]),
          ),
        ]),
      );
      const a = flavourLeanOf(ratings, profiles);
      const b = flavourLeanOf(ratings, mirrored);
      expect(b?.byType.length).toBe(a?.byType.length);
      a?.byType.forEach((entry, i) => {
        entry.axes.forEach(({ axis, lean }, j) => {
          expect(b?.byType[i]?.axes[j]?.axis).toBe(axis);
          expect(b?.byType[i]?.axes[j]?.lean).toBeCloseTo(-lean, 2);
        });
      });
    }
  });

  it("middle ratings (above 2, below 4) never move a lean", () => {
    for (const seed of SEEDS) {
      const { ratings, profiles } = randomCase(seed);
      const middling = ratings.map((r) =>
        r.score > 2 && r.score < 4 ? r : { ...r, score: 3 },
      );
      for (const entry of flavourLeanOf(middling, profiles)?.byType ?? []) {
        expect(entry.axes, `seed ${seed}`).toEqual([]);
      }
    }
  });
});

describe("flavourLeanOf — worked cases", () => {
  it("is null with no ratings, and null when no rated item has a profile", () => {
    expect(flavourLeanOf([], new Map())).toBeNull();
    const eight = beers(FLAVOUR_LEAN_MIN_ITEMS, 5, 4, "eight");
    expect(flavourLeanOf(eight.ratings, new Map())).toBeNull();
  });

  it("below 8 profiled items, the type is listed with no axes", () => {
    const seven = beers(FLAVOUR_LEAN_MIN_ITEMS - 1, 5, 4, "seven");
    expect(flavourLeanOf(seven.ratings, seven.profiles)?.byType).toEqual([
      { type: "BEER", axes: [], items: 7, rated: 7 },
    ]);
  });

  it("does not count rated items without a profile toward the gate", () => {
    const seven = beers(FLAVOUR_LEAN_MIN_ITEMS - 1, 5, 4, "p");
    const unprofiled: TasteRating[] = Array.from({ length: 5 }, (_, i) => ({
      type: "BEER",
      itemId: `bare-${i}`,
      score: 5,
      style: null,
    }));
    expect(
      flavourLeanOf([...seven.ratings, ...unprofiled], seven.profiles)?.byType,
    ).toEqual([{ type: "BEER", axes: [], items: 7, rated: 12 }]);
  });

  it("lists a rated type with no profiles beside one that has them", () => {
    const c = beers(8, 5, 4, "b");
    const wine: TasteRating = {
      type: "WINE",
      itemId: "w",
      score: 4,
      style: null,
    };
    const lean = flavourLeanOf([...c.ratings, wine], c.profiles);
    expect(lean?.byType.map((e) => [e.type, e.items, e.rated])).toEqual([
      ["WINE", 0, 1],
      ["BEER", 8, 8],
    ]);
  });

  it("drops an axis only 7 of 8 profiled items know (L48)", () => {
    const c = merge(beers(4, 5, 4, "love"), beers(4, 1, 0, "hate"));
    const [first] = c.ratings;
    const key = `BEER:${first?.itemId}`;
    const levels = c.profiles.get(key) ?? {};
    c.profiles.set(key, { ...levels, body: null });
    const axes = flavourLeanOf(c.ratings, c.profiles)?.byType[0]?.axes ?? [];
    expect(axes.map((a) => a.axis)).toEqual(
      FLAVOUR_AXES.BEER.map((a) => a.id).filter((id) => id !== "body"),
    );
  });

  it("loves high and dislikes low → leans fully high", () => {
    const c = merge(beers(4, 5, 4, "love"), beers(4, 1, 0, "hate"));
    const lean = flavourLeanOf(c.ratings, c.profiles);
    expect(lean?.byType).toHaveLength(1);
    expect(lean?.byType[0]?.items).toBe(8);
    for (const { lean: value } of lean?.byType[0]?.axes ?? []) {
      expect(value).toBe(1);
    }
    expect(lean?.byType[0]?.axes.map((a) => a.axis)).toEqual(
      FLAVOUR_AXES.BEER.map((a) => a.id),
    );
  });

  it("weights by distance from the person's mean", () => {
    // Mean 3. A 5 (distance 2) on level 4 against a 4 (distance 1) on
    // level 0: (2·1 + 1·(−1)) / 3 = 1/3.
    const c = merge(
      beers(1, 5, 4, "far"),
      beers(1, 4, 0, "near"),
      beers(6, 3, 2, "mid"),
      beers(2, 2.5, 2, "low"),
    );
    // Mean: (5 + 4 + 18 + 5) / 10 = 3.2 → weights 1.8 and 0.8.
    const lean = flavourLeanOf(c.ratings, c.profiles);
    const expected = (1.8 * 1 + 0.8 * -1) / (1.8 + 0.8);
    for (const { lean: value } of lean?.byType[0]?.axes ?? []) {
      expect(value).toBeCloseTo(expected, 3);
    }
  });

  it("leaves out an axis no counted item has a level for", () => {
    const c = merge(beers(8, 5, null, "unsure"), beers(2, 1, null, "meh"));
    const lean = flavourLeanOf(c.ratings, c.profiles);
    expect(lean?.byType[0]?.axes).toEqual([]);
    expect(lean?.byType[0]?.items).toBe(10);
  });
});
