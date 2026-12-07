/**
 * The `/makers` index's rows (CEL-51, PAR-3): one per maker from
 * `Query.brands` (most items first, ties A to Z — L39; keyset-paged), each
 * the maker's monogram, name, kind and item count, opening `/makers/[id]`. Copy says "maker" (L19); the SDL
 * keeps `brand`. Pure: `makers.test.ts`.
 */

import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import { formatBrandType } from "./brand-type-display";
import { BrandListCardFragment } from "./queries";
import { makerHref } from "./redirect";
import { makerCount } from "./shelf";

export type MakerRow = {
  readonly id: string;
  readonly name: string;
  readonly logoUrl: string | null;
  readonly href: string;
  /** The board's two-letter monogram: "Hoshizora Shuzo" reads "HS". */
  readonly mark: string;
  /** How many items, for ordering a page of search matches the same way. */
  readonly itemCount: number;
  /** "Winery · 3 wines": the kind (when known) and the count in its word. */
  readonly description: string;
  /** "Hoshizora Shuzo, maker, 3 sakes" (Cellars-Shelves § a11y). */
  readonly label: string;
};

export const makerRowFromCard = (
  data: FragmentOf<typeof BrandListCardFragment>,
): MakerRow => {
  const brand = readFragment(BrandListCardFragment, data);
  const type: ApiItemType | null = brand.firstItemType ?? null;
  const itemCount = brand.itemCount ?? 0;
  const count = makerCount(itemCount, type);
  const kind =
    brand.brandType === null || brand.brandType === undefined
      ? null
      : formatBrandType(brand.brandType);
  return {
    id: brand.id,
    name: brand.name,
    logoUrl: brand.logoUrl ?? null,
    href: makerHref(brand.id),
    mark: makerMark(brand.name),
    itemCount,
    description: kind === null ? count : `${kind} · ${count}`,
    label: `${brand.name}, maker, ${itemCount <= 0 ? count.toLowerCase() : count}`,
  };
};

/**
 * The first letters of a maker's first two words (Cellars-Shelves, maker
 * results), skipping "&", "·" and "-": "Domaine de la Romanée" reads "DD",
 * "Krug" reads "K".
 */
export const makerMark = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .filter((word) => /^[^&·-]/.test(word))
    .slice(0, 2)
    .map((word) => (Array.from(word)[0] ?? "").toLocaleUpperCase())
    .join("");

/**
 * Search matches in the index's own order (L39): the most items first, ties
 * A to Z — the board sorts its matches the way it sorts the list.
 */
export const byMostItems = (rows: readonly MakerRow[]): MakerRow[] =>
  rows
    .slice()
    .sort(
      (a, b) =>
        b.itemCount - a.itemCount ||
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );

/** The line under the title: "138 makers · most items first", "3 matches". */
export const makersCountLine = (
  total: number | null,
  searching: boolean,
): string | null => {
  if (total === null || total <= 0) return null;
  if (searching) return total === 1 ? "1 match" : `${total} matches`;
  return `${total === 1 ? "1 maker" : `${total} makers`} · most items first`;
};
