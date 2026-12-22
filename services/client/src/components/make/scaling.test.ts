import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  baseServings,
  clampServings,
  ingredientName,
  MAX_SERVINGS,
  scaledAmount,
  scaleFactor,
  scaleQuantity,
  servingsText,
} from "./scaling";

describe("Make mode scaling (ux-c L08)", () => {
  test("a recipe that says nothing serves one", () => {
    assert.equal(baseServings(null), 1);
    assert.equal(baseServings(undefined), 1);
    assert.equal(baseServings(0), 1);
    assert.equal(baseServings(4), 4);
  });

  test("servings are clamped to the stepper's range", () => {
    assert.equal(clampServings(0), 1);
    assert.equal(clampServings(99), MAX_SERVINGS);
    assert.equal(clampServings(Number.NaN), 1);
    assert.equal(clampServings(2.6), 3);
  });

  test("the factor is servings over what the recipe serves", () => {
    assert.equal(scaleFactor(3, 1), 3);
    assert.equal(scaleFactor(2, 4), 0.5);
    assert.equal(scaleFactor(6, 4), 1.5);
  });

  test("scaled quantities round to something a jigger can pour", () => {
    assert.equal(scaleQuantity(0.75, 3), 2.25);
    assert.equal(scaleQuantity(1, 1 / 3), 1 / 3);
    assert.equal(scaleQuantity(30, 3), 90);
    assert.equal(scaleQuantity(22.5, 1.5), 33.8);
  });

  test("measured lines scale; their printed text is kept at 1×", () => {
    const gin = { quantity: 30, unit: "ml", amount: "30 ml" };
    assert.equal(scaledAmount(gin, 1), "30 ml");
    assert.equal(scaledAmount(gin, 2), "60 ml");
    const oz = { quantity: 0.75, unit: "oz", amount: "¾ oz" };
    assert.equal(scaledAmount(oz, 2), "1½ oz");
  });

  test("thirds and eighths stay thirds and eighths (RECIPES-5)", () => {
    const line = (quantity: number, unit: string) => ({
      quantity,
      unit,
      amount: null,
    });
    assert.equal(scaledAmount(line(1 / 3, "cup"), 2), "⅔ cup");
    assert.equal(scaledAmount(line(0.333, "cup"), 3), "1 cup");
    assert.equal(scaledAmount(line(2 / 3, "oz"), 2), "1⅓ oz");
    assert.equal(scaledAmount(line(1 / 8, "tsp"), 3), "⅜ tsp");
  });

  test("what is counted follows its number (V3-33)", () => {
    const twist = { quantity: 1, unit: "twist", amount: "1 twist" };
    assert.equal(scaledAmount(twist, 1), "1 twist");
    assert.equal(scaledAmount(twist, 4), "4 twists");
    assert.equal(
      scaledAmount({ quantity: 2, unit: "dashes", amount: "2 dashes" }, 0.5),
      "1 dash",
    );
    const mint = { quantity: null, unit: null, amount: "1 leaf of mint" };
    assert.equal(scaledAmount(mint, 3), "3 leaves of mint");
    // A measure keeps its unit.
    assert.equal(
      scaledAmount({ quantity: 1, unit: "oz", amount: "1 oz" }, 4),
      "4 oz",
    );
  });

  test("a range scales both ends (RECIPES-25)", () => {
    const words = (amount: string) => ({ quantity: null, unit: null, amount });
    assert.equal(scaledAmount(words("2-3 dashes"), 2), "4-6 dashes");
    assert.equal(scaledAmount(words("2 to 3 dashes"), 2), "4 to 6 dashes");
    assert.equal(scaledAmount(words("½–¾ oz"), 2), "1–1½ oz");
    assert.equal(scaledAmount(words("1-1/2 oz"), 2), "3 oz");
    assert.equal(scaledAmount(words("2-3 dashes"), 1), "2-3 dashes");
  });

  test("a recipe for 24 is made as written, and counts servings for food", () => {
    assert.equal(clampServings(24, 24), 24);
    assert.equal(scaleFactor(24, 24), 1);
    assert.equal(servingsText(1), "1 drink");
    assert.equal(servingsText(2, true), "2 servings");
  });

  test("a line with no number keeps its words (RECIPES-25)", () => {
    const dash = { quantity: null, unit: null, amount: "2 dashes" };
    assert.equal(scaledAmount(dash, 1), "2 dashes");
    assert.equal(scaledAmount(dash, 3), "6 dashes");
    const top = { quantity: null, unit: null, amount: "to top" };
    assert.equal(scaledAmount(top, 3), "to top");
    assert.equal(
      scaledAmount({ quantity: null, unit: null, amount: null }, 3),
      "",
    );
  });

  test("W-3: a printed amount with no quantity scales its number", () => {
    const gin = { quantity: null, unit: null, amount: "30 ml" };
    assert.equal(scaledAmount(gin, 2), "60 ml");
    assert.equal(
      scaledAmount({ quantity: null, unit: null, amount: "1 1/2 oz" }, 2),
      "3 oz",
    );
    assert.equal(
      scaledAmount({ quantity: null, unit: null, amount: "¾ oz gin" }, 2),
      "1½ oz gin",
    );
    assert.equal(
      scaledAmount({ quantity: null, unit: null, amount: "22.5 ml" }, 2),
      "45 ml",
    );
  });

  test("names come from the item, then the generic kind, then the label", () => {
    assert.equal(
      ingredientName({
        item: { id: "i", name: "Campari", type: "SPIRIT" },
        generic_item: null,
      }),
      "Campari",
    );
    assert.equal(
      ingredientName({ item: null, generic_item: { id: "g", name: "Gin" } }),
      "Gin",
    );
    assert.equal(
      ingredientName({ item: null, generic_item: null, kind_label: "Ice" }),
      "Ice",
    );
  });
});
