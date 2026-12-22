/** FRESH-42: one spelling of a kind of place or drink on every screen. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDrinkStyle, formatPlaceCategory } from "./formatters";

test("a place's kind reads as its page writes it", () => {
  assert.equal(formatPlaceCategory("coffee_shop"), "Coffee shop");
  assert.equal(formatPlaceCategory("cocktail bar"), "Cocktail bar");
  assert.equal(formatPlaceCategory("cafe"), "Café");
  assert.equal(formatPlaceCategory(" "), undefined);
  assert.equal(formatPlaceCategory(null), undefined);
});

test("a drink's style reads as its page writes it", () => {
  assert.equal(formatDrinkStyle("BEER", "CREAM_ALE"), "Cream ale");
  assert.equal(formatDrinkStyle("BEER", "BIERE_DE_GARDE"), "Bière de garde");
  assert.equal(
    formatDrinkStyle("SPIRIT", "AMARO_APERITIF_VERMOUTH"),
    "Amaro, aperitif & vermouth",
  );
  assert.equal(formatDrinkStyle("WINE", "PINOT_NOIR"), "Pinot Noir");
  assert.equal(formatDrinkStyle("WINE", "ROSE"), "Rosé");
  assert.equal(formatDrinkStyle("WINE", "Saint-Julien"), "Saint-Julien");
  assert.equal(formatDrinkStyle("SAKE", "junmai_ginjo"), "Junmai ginjo");
  assert.equal(formatDrinkStyle("TEA", null), undefined);
});
