import { entryPath, type FormEntry } from "@/components/item/itemFormLayout";
import { type EnumKey, formatEnumValue } from "@/hooks/enum-options";

/**
 * The enum a layout entry's value is a member of, so its guess reads as the
 * picker below it does ("Rosé", not "ROSE"). Free text has none.
 */
const enumKeyOf = (entry: FormEntry): EnumKey | undefined => {
  if (entry.kind === "country") return "country";
  if (entry.kind !== "attribute") return undefined;
  const { field } = entry;
  if (field.kind === "static") return field.options;
  if (field.kind === "reference") return field.reference;
  return undefined;
};

/**
 * The guess banner's line ("Guessed: Dockside Rosé · Rosé"): each guessed
 * field's read value in layout order, the maker after the description, with
 * an enum's display label in place of its raw value (F-213).
 */
export const guessedLineOf = (
  layout: readonly FormEntry[],
  guessed: ReadonlySet<string>,
  baseline: Readonly<Record<string, string>>,
): string =>
  layout
    .flatMap((entry): [string, EnumKey | undefined][] => {
      const own: [string, EnumKey | undefined] = [
        entryPath(entry),
        enumKeyOf(entry),
      ];
      return entry.kind === "description"
        ? [own, ["brandName", undefined]]
        : [own];
    })
    .filter(([path]) => guessed.has(path))
    .map(([path, key]) => {
      const value = baseline[path] ?? "";
      return key === undefined || value.trim() === ""
        ? value
        : formatEnumValue(key, value);
    })
    .filter((value) => value.trim() !== "")
    .join(" · ");
