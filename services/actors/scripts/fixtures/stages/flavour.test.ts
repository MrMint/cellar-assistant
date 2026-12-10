/**
 * Stage `flavour`: the plan it writes is deterministic, holds the boards' levels for the boards'
 * items, and leaves the boards' floor cases short exactly as the Taste board draws them.
 */
import {
  FLAVOUR_AXES,
  ITEM_TYPES,
  type ItemType,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import {
  BOARD_LEVELS,
  BOARD_NONE,
  type CastItem,
  hashedLevels,
  MAIN_SAKES_READ,
  MAIN_WINES_UNREAD,
  planFlavourProfiles,
  stage,
  storedAxes,
} from "./flavour.ts";

const item = (type: ItemType, name: string, ratedByMain = true): CastItem => ({
  type,
  id: `${type}-${name}`,
  name,
  ratedByMain,
});

/** A cast shaped like `full`'s: test rated 79 beers, 65 wines, 13 sakes. */
const cast = (): CastItem[] => [
  ...Array.from({ length: 77 }, (_, i) => item("BEER", `Beer ${i}`)),
  item("BEER", "Pliny the Elder"),
  item("BEER", "Bell's Two Hearted IPA"),
  item("BEER", "Boon Oude Geuze Mariage Parfait", false),
  item("BEER", "Founders Breakfast Stout", false),
  ...Array.from({ length: 62 }, (_, i) => item("WINE", `Wine ${i}`)),
  item("WINE", "Ridge Lytton Springs"),
  item("WINE", "Wild Thing! Zinfandel"),
  item("WINE", "Hallowell Cellars Hillside"),
  item("WINE", "Unrated wine", false),
  ...Array.from({ length: 13 }, (_, i) => item("SAKE", `Sake ${i}`)),
  item("SAKE", "Someone else's sake", false),
  ...Array.from({ length: 6 }, (_, i) => item("SPIRIT", `Spirit ${i}`)),
];

const written = (plan: ReturnType<typeof planFlavourProfiles>, id: string) =>
  plan.write.find((w) => w.id === id);

describe("stage flavour", () => {
  it("names itself and reads only the main account", () => {
    expect(stage.name).toBe("flavour");
    expect(stage.users).toEqual([{ key: "me", email: "test@test.com" }]);
  });

  it("is deterministic and independent of input order", () => {
    const items = cast();
    expect(planFlavourProfiles([...items].reverse())).toEqual(
      planFlavourProfiles(items),
    );
  });

  it("draws the boards' levels on the boards' items", () => {
    const plan = planFlavourProfiles(cast());
    for (const [name, board] of Object.entries(BOARD_LEVELS)) {
      expect(written(plan, `${board.type}-${name}`)?.levels).toEqual(
        board.levels,
      );
    }
  });

  it("leaves the boards' none items without a profile", () => {
    const plan = planFlavourProfiles(cast());
    for (const [name, type] of Object.entries(BOARD_NONE)) {
      expect(plan.none).toContainEqual({ type, id: `${type}-${name}` });
      expect(written(plan, `${type}-${name}`)).toBeUndefined();
    }
  });

  it("reads every one of test's beers, 61 of 65 wines and 5 of 13 sakes", () => {
    const items = cast();
    const plan = planFlavourProfiles(items);
    const read = (type: ItemType) =>
      items.filter(
        (i) => i.type === type && i.ratedByMain && written(plan, i.id),
      ).length;
    expect(read("BEER")).toBe(79);
    expect(read("WINE")).toBe(65 - MAIN_WINES_UNREAD);
    expect(read("SAKE")).toBe(MAIN_SAKES_READ);
    // Items test has not rated still get a read, except the boards' none.
    expect(written(plan, "SAKE-Someone else's sake")).toBeDefined();
    expect(written(plan, "WINE-Unrated wine")).toBeDefined();
  });

  it("keeps every lean axis showable: 8 or more of test's read beers know each axis", () => {
    const items = cast();
    const plan = planFlavourProfiles(items);
    for (const axis of FLAVOUR_AXES.BEER) {
      const known = items.filter((i) => {
        const level = written(plan, i.id)?.levels[axis.id];
        return i.type === "BEER" && i.ratedByMain && level != null;
      }).length;
      expect(known, axis.id).toBeGreaterThanOrEqual(8);
    }
  });

  it("hashed levels: every axis of the type, 0–4 or null, some of each", () => {
    const seen = new Set<number | null>();
    for (const type of ITEM_TYPES) {
      for (let n = 0; n < 40; n += 1) {
        const levels = hashedLevels(type, `Item ${n}`);
        expect(Object.keys(levels)).toEqual(
          FLAVOUR_AXES[type].map((a) => a.id),
        );
        for (const level of Object.values(levels)) seen.add(level);
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, null].sort());
  });

  it("stores levels as the actor does: a level and its p", () => {
    expect(storedAxes({ body: 2, fizz: null })).toEqual({
      body: { level: 2, p: 0.9 },
      fizz: { level: null, p: 0.3 },
    });
  });
});
