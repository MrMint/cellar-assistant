/**
 * D14: a file's words for a style ("Scotch", "Rosé", "Junmai Ginjo") as one of
 * the values its kind has. The values are the server's own reference lists, so
 * nothing is sent that it would refuse; words no value fits come to nothing,
 * and the row says so.
 */
import { DRAFT_KINDS } from "@cellar-assistant/contracts/draft-needs";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  type AttributeField,
  ITEM_FORM_RULES,
} from "@/components/item-api/itemFormRules";
import { formatDrinkStyle } from "@/utilities/formatters";
import type { ImportRow } from "./columns";

/** Each kind's style values, as the server lists them. */
export type StyleLists = Readonly<Record<ApiItemType, readonly string[]>>;

/** The field that holds a kind's style. */
export const styleFieldOf = (type: ApiItemType): AttributeField | undefined =>
  ITEM_FORM_RULES[type].attributes.find(
    (field) => field.key === DRAFT_KINDS[type].styleKey,
  );

export const needsStyle = (type: ApiItemType): boolean =>
  DRAFT_KINDS[type].styleRequired;

export const styleWord = (type: ApiItemType, value: string): string =>
  formatDrinkStyle(type, value) ?? value;

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Words that mean a value without being its name. */
const MEANS: Partial<
  Record<ApiItemType, readonly (readonly [string, readonly string[]])[]>
> = {
  WINE: [
    [
      "SPARKLING",
      ["champagne", "cava", "prosecco", "cremant", "franciacorta", "sekt"],
    ],
    ["FORTIFIED", ["port", "sherry", "madeira", "marsala"]],
    ["DESSERT", ["sauternes", "tokaji", "icewine", "ice wine"]],
  ],
  SPIRIT: [
    [
      "WHISKEY",
      ["whisky", "scotch", "bourbon", "rye", "single malt", "irish whiskey"],
    ],
    [
      "WHISKY",
      ["whiskey", "scotch", "bourbon", "rye", "single malt", "irish whiskey"],
    ],
    ["BRANDY", ["cognac", "armagnac", "calvados", "grappa", "pisco"]],
    ["RUM", ["rhum", "ron"]],
  ],
};

/** Everything that says `value`: its name, and each part of "Amaro & vermouth". */
const namesOf = (type: ApiItemType, value: string): string[] => {
  const word = styleWord(type, value);
  return [
    word,
    ...word.split(/,|&|\/|\band\b/),
    value,
    ...(MEANS[type]?.find(([of]) => of === value)?.[1] ?? []),
  ]
    .map(plain)
    .filter((name) => name !== "");
};

/**
 * The value these words name, the longest name first ("double ipa" before
 * "ipa"); null when none is in them as whole words.
 */
export function styleIn(
  type: ApiItemType,
  words: string,
  values: readonly string[],
): string | null {
  const text = ` ${plain(words)} `;
  let best: { value: string; length: number } | null = null;
  for (const value of values) {
    for (const name of namesOf(type, value)) {
      if (!text.includes(` ${name} `)) continue;
      if (best === null || name.length > best.length)
        best = { value, length: name.length };
    }
  }
  return best?.value ?? null;
}

/** A row's style under `type`: its Style cell's, else its Kind cell's. */
export function styleOf(
  row: Pick<ImportRow, "styleWords">,
  type: ApiItemType,
  lists: StyleLists,
): string | null {
  for (const words of row.styleWords ?? []) {
    const value = styleIn(type, words, lists[type]);
    if (value !== null) return value;
  }
  return null;
}
