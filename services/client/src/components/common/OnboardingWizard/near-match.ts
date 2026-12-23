import { readYear } from "@/components/capture/which-one/is-this";
import type { TopCandidate } from "./actors/types";

/** Decisions G (P8: 100% right at p ≥ 0.9): the floor for `Is this it?`. */
export const NEAR_MATCH_FLOOR = 0.9;

/**
 * Decisions G, N14: one look-alike, likely the same item, that the catalogue
 * lookup did not file as an exact match (an exact sure match lands, RA-2).
 * Only when the server says the duplicate check answered for this read
 * (FR-2, `ItemOnboarding.duplicateChecked`): otherwise `confidence` is how
 * close the name was, not how likely it is the same item.
 *
 * F-8 (FR-1, N46 3): the same name at another vintage always asks — never a
 * silent +1 (the catalogue lookup drops other vintages) and never a plain
 * New. Its sheet's primary is `Add the <year>`. That is the name read and the
 * year read, not a score, so it asks with or without the check.
 */
export const isNearMatch = ({
  duplicateChecked,
  candidateCount,
  topCandidate,
  defaults,
}: {
  duplicateChecked: boolean;
  candidateCount: number;
  topCandidate?: TopCandidate;
  defaults?: { values: { name: string; attributes?: Record<string, unknown> } };
}): boolean => {
  if (candidateCount !== 1 || topCandidate === undefined) return false;
  if (sameName(topCandidate.name, defaults?.values.name ?? "")) {
    // H-8: the same name and year is the exact match (RA-2's lane).
    const year = readYear(defaults?.values.attributes?.vintage);
    return year !== undefined && year !== topCandidate.year;
  }
  return duplicateChecked && topCandidate.confidence >= NEAR_MATCH_FLOOR;
};

/**
 * LB42: the server is sure of one drink. One the lookup here didn't file is
 * asked about, as To finish does: never `New`, never the bare form.
 */
export const isSureOfOne = ({
  duplicateChecked = false,
  candidateCount = 0,
  topCandidate,
}: {
  duplicateChecked?: boolean;
  candidateCount?: number;
  topCandidate?: TopCandidate;
}): boolean =>
  duplicateChecked &&
  candidateCount === 1 &&
  topCandidate !== undefined &&
  topCandidate.confidence >= NEAR_MATCH_FLOOR;

const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
