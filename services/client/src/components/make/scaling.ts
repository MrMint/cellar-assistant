/**
 * ux-c L08 Make mode: scaling a recipe by servings. Pure — `scaling.test.ts`.
 *
 * A recipe states how many it serves (`serving_size`, 1 when it says
 * nothing). Choosing `servings` multiplies every measured line by
 * `servings / base`; a line with no number ("a dash", "to top") cannot be
 * scaled, so it keeps its words.
 */
import { formatQuantity } from "@cellar-assistant/contracts/quantity";
import type { RecipeIngredient } from "@/components/recipe/adapter";

/**
 * The stepper's bounds: one glass to a party pitcher, or what the recipe
 * serves as written when that is more (a tray of 24).
 */
export const MIN_SERVINGS = 1;
export const MAX_SERVINGS = 12;
export const maxServings = (base: number): number =>
  Math.max(MAX_SERVINGS, base);

/** What the recipe serves as written — 1 when it does not say. */
export const baseServings = (servingSize: number | null | undefined): number =>
  typeof servingSize === "number" &&
  Number.isFinite(servingSize) &&
  servingSize >= 1
    ? Math.round(servingSize)
    : 1;

export const clampServings = (servings: number, base = 1): number =>
  Math.min(
    maxServings(base),
    Math.max(
      MIN_SERVINGS,
      Math.round(Number.isFinite(servings) ? servings : 1),
    ),
  );

/** The multiplier for `servings`, from what the recipe serves. */
export const scaleFactor = (servings: number, base: number): number =>
  clampServings(servings, base) / Math.max(1, base);

/** "1 drink", "3 drinks"; a dish counts "servings". */
export const servingsText = (servings: number, food = false): string => {
  const word = food ? "serving" : "drink";
  return `${servings} ${servings === 1 ? word : `${word}s`}`;
};

/**
 * A quantity times `factor`, rounded so it prints cleanly: below 10 to the
 * nearest eighth or third, otherwise to one decimal place (`formatQuantity`
 * prints metric units as decimals and the rest with Unicode fractions).
 */
export const scaleQuantity = (quantity: number, factor: number): number => {
  const scaled = quantity * factor;
  if (scaled < 10) {
    const eighth = Math.round(scaled * 8) / 8;
    const third = Math.round(scaled * 3) / 3;
    const nearest =
      Math.abs(third - scaled) < Math.abs(eighth - scaled) ? third : eighth;
    return nearest || scaled;
  }
  return Math.round(scaled * 10) / 10;
};

const GLYPHS: Readonly<Record<string, number>> = {
  "⅛": 1 / 8,
  "¼": 1 / 4,
  "⅓": 1 / 3,
  "⅜": 3 / 8,
  "½": 1 / 2,
  "⅝": 5 / 8,
  "⅔": 2 / 3,
  "¾": 3 / 4,
  "⅞": 7 / 8,
};

/**
 * The number a printed amount starts with, and the words after it:
 * `"30 ml"` → 30 + "ml", `"1 1/2 oz"` / `"1½ oz"` → 1.5 + "oz",
 * `"¾ oz"` → 0.75 + "oz". Null when it starts with words ("a dash").
 */
export const leadingNumber = (
  text: string,
): { value: number; rest: string } | null => {
  const match =
    /^(?:(\d+(?:\.\d+)?)(?:[\s-]+(\d+)\/(\d+)|\s*([⅛¼⅓⅜½⅝⅔¾⅞]))?|(\d+)\/(\d+)|([⅛¼⅓⅜½⅝⅔¾⅞]))(?=\s|$)\s*(.*)$/.exec(
      text.trim(),
    );
  if (match === null) return null;
  const [, whole, num, den, glyph, soloNum, soloDen, soloGlyph, rest] = match;
  let value = whole === undefined ? 0 : Number(whole);
  if (num !== undefined && den !== undefined)
    value += Number(num) / Number(den);
  if (soloNum !== undefined && soloDen !== undefined)
    value += Number(soloNum) / Number(soloDen);
  const g = glyph ?? soloGlyph;
  if (g !== undefined) value += GLYPHS[g] ?? 0;
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, rest: (rest ?? "").trim() };
};

/** Things counted, not measured: the word follows the number (V3-33). */
const COUNTED: Readonly<Record<string, string>> = {
  barspoon: "barspoons",
  bottle: "bottles",
  can: "cans",
  clove: "cloves",
  cube: "cubes",
  cup: "cups",
  dash: "dashes",
  drop: "drops",
  handful: "handfuls",
  leaf: "leaves",
  part: "parts",
  peel: "peels",
  piece: "pieces",
  pinch: "pinches",
  scoop: "scoops",
  slice: "slices",
  splash: "splashes",
  sprig: "sprigs",
  stick: "sticks",
  strip: "strips",
  tablespoon: "tablespoons",
  teaspoon: "teaspoons",
  twist: "twists",
  wedge: "wedges",
  wheel: "wheels",
};
const SINGLE: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(COUNTED).map(([one, many]) => [many, one]),
);

/** A scaled quantity with its unit: "4 twists", "1 dash", "½ slice". */
const amountOf = (
  quantity: number,
  unit: string | null | undefined,
): string => {
  const word = unit?.trim() ?? "";
  const said =
    quantity > 1
      ? (COUNTED[word.toLowerCase()] ?? word)
      : (SINGLE[word.toLowerCase()] ?? word);
  return formatQuantity(quantity, said);
};

/** `"30 ml"` × 2 → `"60 ml"`; null when it does not start with a number. */
const scaledText = (text: string, factor: number): string | null => {
  const printed = leadingNumber(text);
  if (printed === null) return null;
  const [unit = "", ...rest] = printed.rest.split(/\s+/);
  const head = amountOf(scaleQuantity(printed.value, factor), unit);
  return rest.length === 0 ? head : `${head} ${rest.join(" ")}`;
};

/**
 * A printed range, both ends scaled: `"2-3 dashes"` × 2 → `"4-6 dashes"`.
 * Null when it is not one; the second number must be the larger, so
 * `"1-1/2 oz"` stays one and a half.
 */
const scaledRange = (text: string, factor: number): string | null => {
  const match = /^(.+?)(\s*[-–—]\s*|\s+to\s+)(.+)$/.exec(text);
  if (match === null) return null;
  const [, from = "", between = "", to = ""] = match;
  const low = leadingNumber(from);
  const high = leadingNumber(to);
  if (low === null || high === null || high.value <= low.value) return null;
  return `${scaledText(from, factor)}${between}${scaledText(to, factor)}`;
};

/** One line's amount at `factor`, as the recipe page and Make mode print it. */
export const scaledAmount = (
  ingredient: Pick<RecipeIngredient, "quantity" | "unit" | "amount">,
  factor: number,
): string => {
  const { quantity, unit, amount } = ingredient;
  const words = amount?.trim() ?? "";
  const range = factor === 1 ? null : scaledRange(words, factor);
  if (range !== null) return range;
  if (typeof quantity === "number" && Number.isFinite(quantity)) {
    if (factor === 1) {
      return words === "" ? amountOf(quantity, unit) : words;
    }
    return amountOf(scaleQuantity(quantity, factor), unit);
  }
  if (factor === 1 || words === "") return words;
  // W-3: a line whose only measure is its printed text ("30 ml", "2 dashes",
  // "1 1/2 oz") still starts with a number, so scale that number rather than
  // print "30 ml × 2".
  return scaledText(words, factor) ?? words;
};

/** What Make mode lists for a line: its item, its generic kind, or its label. */
export const ingredientName = (
  ingredient: Pick<RecipeIngredient, "item" | "generic_item" | "kind_label">,
): string => {
  if (ingredient.item) {
    const vintage = ingredient.item.vintage
      ? `${ingredient.item.vintage} `
      : "";
    return `${vintage}${ingredient.item.name}`;
  }
  return (
    ingredient.generic_item?.name ??
    ingredient.kind_label ??
    "Unknown ingredient"
  );
};
