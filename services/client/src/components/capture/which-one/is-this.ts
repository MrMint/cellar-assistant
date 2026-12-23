/**
 * `Is this it?` (decisions G, `Add-bottle-duplicate`): one look-alike, likely
 * the same item, beside what the label says. Plain module (`is-this.test.ts`).
 *
 * The primary adds what the label says, never the look-alike's other year:
 * a label of another vintage is added as that vintage, a new item beside the
 * known one (N22 b). The same year (or none on either) is a bottle of the
 * look-alike itself. `Not this` makes the read New (N22 c).
 */
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { hitVerb, TYPE_A_NUMBER } from "@/components/item/add-to-cellar";

export type IsThisRead = {
  name: string;
  /** The label's year (`2010`), when it has one. */
  year?: string;
  maker?: string;
  itemType: ApiItemType;
};

export type IsThisCandidate = {
  name: string;
  year?: string;
  inCellar: boolean;
  /** How many the row says; null while it holds no number. */
  count?: number | null;
};

export type IsThisPrimary =
  /** The label's vintage, as a new item of its own. */
  | { kind: "add-read"; label: string; ariaLabel: string }
  /** A bottle of the look-alike. */
  | { kind: "add-candidate"; label: string; ariaLabel: string };

export const isThisPrimary = (
  read: IsThisRead,
  candidate: IsThisCandidate,
): IsThisPrimary => {
  const { count = 1 } = candidate;
  if (count === null) {
    return {
      kind: "add-candidate",
      label: TYPE_A_NUMBER,
      ariaLabel: TYPE_A_NUMBER,
    };
  }
  if (read.year !== undefined && read.year !== candidate.year) {
    const words = count === 1 ? `the ${read.year}` : `${count} of ${read.year}`;
    return {
      kind: "add-read",
      label: `Add ${words}`,
      ariaLabel: `Yes: add ${words} ${read.name || candidate.name}`,
    };
  }
  const verb =
    count > 1 ? hitVerb(count) : candidate.inCellar ? "Add one more" : "Add";
  return {
    kind: "add-candidate",
    label: verb,
    ariaLabel: `Yes: ${verb.toLowerCase()} ${candidate.name}`,
  };
};

/** The read's line, `2010 · Wine · Grão Vasco`. */
export const readLine = (read: IsThisRead): string =>
  [read.year, itemTypeLabel(read.itemType), read.maker]
    .filter((part): part is string => part !== undefined && part.trim() !== "")
    .join(" · ");

/** The look-alike's bottles line, `1 bottle in Home Cellar`. */
export const heldLine = (
  bottles: number,
  cellarName: string | undefined,
): string | null =>
  bottles === 0 || cellarName === undefined
    ? null
    : `${bottles} ${bottles === 1 ? "bottle" : "bottles"} in ${cellarName}`;

/** The year of a read's vintage value (`2010`, `2010-01-01`), if any. */
export const readYear = (vintage: unknown): string | undefined => {
  if (typeof vintage !== "string" && typeof vintage !== "number") {
    return undefined;
  }
  return /^(\d{4})/.exec(String(vintage))?.[1];
};
