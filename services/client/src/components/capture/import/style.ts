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
import { MEANS, plain, YIELDS } from "./words";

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
 * "ipa"), and one that yields ({@link YIELDS}) only when no other is there;
 * null when none is in them as whole words.
 */
export function styleIn(
  type: ApiItemType,
  words: string,
  values: readonly string[],
): string | null {
  const text = ` ${plain(words)} `;
  let best: { value: string; rank: number } | null = null;
  for (const value of values) {
    for (const name of namesOf(type, value)) {
      if (!text.includes(` ${name} `)) continue;
      // No name is a thousand letters long.
      const rank = name.length + (YIELDS.has(value) ? 0 : 1_000);
      if (best === null || rank > best.rank) best = { value, rank };
    }
  }
  return best?.value ?? null;
}

/**
 * A row's style under `type`: its Style cell's, else its Kind cell's. One that
 * yields in the first does so to another in the second.
 */
export function styleOf(
  row: Pick<ImportRow, "styleWords">,
  type: ApiItemType,
  lists: StyleLists,
): string | null {
  const values = (row.styleWords ?? []).flatMap(
    (words) => styleIn(type, words, lists[type]) ?? [],
  );
  return values.find((value) => !YIELDS.has(value)) ?? values[0] ?? null;
}
