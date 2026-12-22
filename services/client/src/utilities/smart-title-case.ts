import {
  isShouting,
  smartTitleCase,
  titleCaseWords,
} from "@cellar-assistant/contracts/smart-title-case";

// The rule is shared with the API (None of these keeps a read as cased here).
export { isShouting, smartTitleCase, titleCaseWords };

/**
 * What every surface shows for an item name: the stored name, smart title
 * cased if it was stored in capitals. `null`/`undefined` pass through.
 */
export function displayItemName(name: string): string;
export function displayItemName(
  name: string | null | undefined,
): string | undefined;
export function displayItemName(
  name: string | null | undefined,
): string | undefined {
  if (name === null || name === undefined) return undefined;
  return smartTitleCase(name);
}
