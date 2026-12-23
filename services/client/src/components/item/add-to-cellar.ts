/**
 * The item page's Add to cellar sheet (N21, Cellars-Bottles `add`/`wine`), as
 * data: its limits, which cellar it opens on, and its words. Plain module —
 * `add-photo.test.tsx` ("Add to cellar sheet words").
 */
import { defaultCaptureCellarId } from "@/components/capture/home-cellar";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

/**
 * What one of the item comes in, as the board counts it (`UNIT`): a beer is
 * "a beer", wine, spirits and sake are bottles, coffee and tea come in bags.
 */
const UNIT: Readonly<Record<ApiItemType, readonly [string, string]>> = {
  WINE: ["bottle", "bottles"],
  SPIRIT: ["bottle", "bottles"],
  SAKE: ["bottle", "bottles"],
  BEER: ["beer", "beers"],
  COFFEE: ["bag", "bags"],
  TEA: ["bag", "bags"],
};

const article = (word: string): string =>
  `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;

/** "2 beers", "1 bottle". */
export const unitCount = (type: ApiItemType, count: number): string =>
  `${count} ${UNIT[type][count === 1 ? 0 : 1]}`;

/** "beers": what a count row counts, read out. */
export const unitNoun = (type: ApiItemType): string => UNIT[type][1];

/** "Add a beer", "Add 6 beers"; with no usable number, what to do about it. */
export const addCountWords = (
  type: ApiItemType,
  count: number | null,
): string =>
  count === null
    ? TYPE_A_NUMBER
    : addButtonLabel({ type, count, vintage: null, busy: false });

export const TYPE_A_NUMBER = "Type a number";

/** A hit's verb, beside its name: "Add", "Add 6". */
export const hitVerb = (count: number | null): string =>
  count === null || count === 1 ? "Add" : `Add ${count}`;

/** The stepper's label (ITM-15): the type's own noun, "Beers", "Bottles". */
export const stepperLabel = (type: ApiItemType): string => {
  const many = UNIT[type][1];
  return many.charAt(0).toUpperCase() + many.slice(1);
};

/**
 * The primary's words (ITM-15, ITM-18, D20): a dated item names its vintage
 * ("Add the 2019", "Add 3 of 2019"), anything else its noun ("Add a beer",
 * "Add 2 beers"); while it saves, "Adding".
 */
export const addButtonLabel = ({
  type,
  count,
  vintage,
  busy,
}: {
  type: ApiItemType;
  count: number;
  /** The item's vintage year, or null (none, NV, or not read yet). */
  vintage: string | null;
  busy: boolean;
}): string => {
  if (busy) return "Adding";
  if (vintage !== null) {
    return count === 1 ? `Add the ${vintage}` : `Add ${count} of ${vintage}`;
  }
  return count === 1
    ? `Add ${article(UNIT[type][0])}`
    : `Add ${unitCount(type, count)}`;
};

/**
 * The vintage the add names: a year from a `vintage` date ("2019-01-01") or a
 * sake's `vintageYear`; null for none, and for anything that is not a year.
 */
export const vintageYear = (
  value: string | number | null | undefined,
): string | null => {
  if (value === null || value === undefined) return null;
  const year = String(value).slice(0, 4);
  return /^\d{4}$/.test(year) ? year : null;
};

/**
 * Which cellar the sheet opens on (ITM-14, ITM-19): the cellar the page is
 * in, when it is one you can add to — so Add another lands beside the bottle
 * you are looking at — else your home cellar, else the first (FR-27, F-205:
 * the last-used cellar is on no board). Only the picker changes it after
 * that.
 */
export const initialCellarId = (
  pageCellarId: string | null | undefined,
  cellars: readonly { readonly id: string; readonly home?: boolean }[],
): string | null =>
  pageCellarId !== null &&
  pageCellarId !== undefined &&
  cellars.some((cellar) => cellar.id === pageCellarId)
    ? pageCellarId
    : defaultCaptureCellarId(cellars);

/** The Undo toast's line: "Added to Home Cellar", "Added 3 beers to …". */
export const addedMessage = (
  count: number,
  cellarName: string,
  type?: ApiItemType,
): string =>
  count === 1
    ? `Added to ${cellarName}`
    : `Added ${type === undefined ? `${count} bottles` : unitCount(type, count)} to ${cellarName}`;
