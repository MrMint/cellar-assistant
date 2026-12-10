/**
 * The flavour lexicon's shape (decisions build, part C): what P5, P11 and the
 * flavour seams rely on, checked without a model.
 */
import { describe, expect, it } from "vitest";
import { MAX_CHECK_IN_TAG_LENGTH, normaliseCheckInTag } from "./check-ins.ts";
import {
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  FLAVOUR_TAGS,
} from "./flavour.ts";
import { ITEM_TYPES } from "./items.ts";

const ID = /^[a-z][a-z0-9_]*$/;

describe("FLAVOUR_LEXICON_VERSION", () => {
  it("is exported as a positive integer", () => {
    expect(Number.isInteger(FLAVOUR_LEXICON_VERSION)).toBe(true);
    expect(FLAVOUR_LEXICON_VERSION).toBeGreaterThan(0);
  });

  it("is 2: tea's decider wording (L48)", () => {
    expect(FLAVOUR_LEXICON_VERSION).toBe(2);
  });
});

describe("FLAVOUR_AXES", () => {
  it("covers exactly the item types", () => {
    expect(Object.keys(FLAVOUR_AXES).sort()).toEqual([...ITEM_TYPES].sort());
  });

  it.each(ITEM_TYPES)("%s has 5 to 7 axes with unique, legal ids", (type) => {
    const axes = FLAVOUR_AXES[type];
    expect(axes.length).toBeGreaterThanOrEqual(5);
    expect(axes.length).toBeLessThanOrEqual(7);
    const ids = axes.map((axis) => axis.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(ID);
    const labels = axes.map((axis) => axis.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
  });

  it.each(ITEM_TYPES)(
    "%s axes have five distinct level texts, low and high matching the ends",
    (type) => {
      for (const axis of FLAVOUR_AXES[type]) {
        expect(axis.levels).toHaveLength(5);
        expect(new Set(axis.levels).size).toBe(5);
        for (const level of axis.levels) expect(level.trim()).not.toBe("");
        expect(axis.low).toBe(axis.levels[0]);
        expect(axis.high).toBe(axis.levels[4]);
      }
    },
  );
});

describe("decider wording (lexicon v2, L48)", () => {
  it.each(ITEM_TYPES)(
    "%s prompt levels, where present, are five non-empty strings beside a prompt",
    (type) => {
      for (const axis of FLAVOUR_AXES[type]) {
        if (axis.promptLevels === undefined) continue;
        expect(axis.promptLevels).toHaveLength(5);
        for (const level of axis.promptLevels) {
          expect(level.trim()).not.toBe("");
        }
        expect(axis.prompt?.trim()).toBeTruthy();
      }
    },
  );

  it("gives every tea axis a prompt and prompt levels, and only tea", () => {
    for (const type of ITEM_TYPES) {
      for (const axis of FLAVOUR_AXES[type]) {
        if (type === "TEA") {
          expect(axis.prompt).toBeDefined();
          expect(axis.promptLevels).toBeDefined();
        } else {
          expect(axis.prompt).toBeUndefined();
          expect(axis.promptLevels).toBeUndefined();
        }
      }
    }
  });

  it("keeps tea's display short: a word or two, levels at most 22 characters", () => {
    for (const axis of FLAVOUR_AXES.TEA) {
      expect(axis.label.split(" ").length).toBeLessThanOrEqual(2);
      for (const level of axis.levels) {
        expect(level.length).toBeLessThanOrEqual(22);
      }
    }
  });

  it("asks tea's strength in the teaprobe's tea1 words", () => {
    const strength = FLAVOUR_AXES.TEA.find((a) => a.id === "strength");
    expect(strength?.label).toBe("Strength");
    expect(strength?.prompt).toBe("Strength and body of the brewed cup");
    expect(strength?.promptLevels).toEqual([
      "Very light and delicate",
      "Light",
      "Medium-bodied",
      "Full and brisk",
      "Very strong and malty",
    ]);
  });
});

describe("the lexicon ruling's overrides", () => {
  it("replaces a shared axis rather than duplicating it", () => {
    for (const type of ITEM_TYPES) {
      const ids = FLAVOUR_AXES[type].map((axis) => axis.id);
      expect(ids.filter((id) => id === "sweetness").length).toBeLessThanOrEqual(
        1,
      );
      expect(ids.filter((id) => id === "roast").length).toBeLessThanOrEqual(1);
    }
  });

  it("gives coffee and tea a sweetness scale without wine's 'dry'", () => {
    for (const type of ["COFFEE", "TEA"] as const) {
      const sweetness = FLAVOUR_AXES[type].find((a) => a.id === "sweetness");
      expect(sweetness?.levels[0]).toBe("Not sweet");
      expect(sweetness?.levels.join(" ")).not.toMatch(/dry/i);
    }
    const wine = FLAVOUR_AXES.WINE.find((a) => a.id === "sweetness");
    expect(wine?.levels[0]).toBe("Bone dry");
  });

  it("scores coffee roast on its own light-to-dark scale", () => {
    const roast = FLAVOUR_AXES.COFFEE.find((a) => a.id === "roast");
    expect(roast?.levels[0]).toBe("Very light roast");
  });
});

describe("FLAVOUR_TAGS", () => {
  it("holds 60 to 150 tags", () => {
    expect(FLAVOUR_TAGS.length).toBeGreaterThanOrEqual(60);
    expect(FLAVOUR_TAGS.length).toBeLessThanOrEqual(150);
  });

  it("has unique, legal ids and unique labels once normalised", () => {
    const ids = FLAVOUR_TAGS.map((tag) => tag.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(ID);
    const labels = FLAVOUR_TAGS.map((tag) => normaliseCheckInTag(tag.label));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("every label is a valid check-in tag (L27 stores the label)", () => {
    for (const tag of FLAVOUR_TAGS) {
      const value = normaliseCheckInTag(tag.label);
      expect(value).not.toBeNull();
      expect(value?.length ?? 0).toBeLessThanOrEqual(MAX_CHECK_IN_TAG_LENGTH);
    }
  });

  it("masks every tag to at least one real type, without repeats", () => {
    for (const tag of FLAVOUR_TAGS) {
      expect(tag.types.length).toBeGreaterThan(0);
      expect(new Set(tag.types).size).toBe(tag.types.length);
      for (const type of tag.types) expect(ITEM_TYPES).toContain(type);
    }
  });

  it("spells the savoury tag's label the US way; the id stays (RA-9)", () => {
    expect(FLAVOUR_TAGS.find((tag) => tag.id === "savoury")?.label).toBe(
      "Savory",
    );
  });

  it.each(ITEM_TYPES)("offers %s at least 20 tags", (type) => {
    expect(
      FLAVOUR_TAGS.filter((tag) => tag.types.includes(type)).length,
    ).toBeGreaterThanOrEqual(20);
  });
});
