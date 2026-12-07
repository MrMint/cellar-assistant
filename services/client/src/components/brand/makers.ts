/**
 * The `/makers` index's rows (CEL-51, PAR-3): one per maker from
 * `Query.brands` (alphabetical, keyset-paged), each the maker's name, kind
 * and item count, opening `/makers/[id]`. Copy says "maker" (L19); the SDL
 * keeps `brand`. Pure: `makers.test.ts`.
 */

import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import { formatBrandType } from "./brand-type-display";
import { BrandListCardFragment } from "./queries";
import { makerHref } from "./redirect";
import { kindCount } from "./shelf";

export type MakerRow = {
  readonly id: string;
  readonly name: string;
  readonly logoUrl: string | null;
  readonly href: string;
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
  const count = kindCount(brand.itemCount ?? 0, type);
  const kind =
    brand.brandType === null || brand.brandType === undefined
      ? null
      : formatBrandType(brand.brandType);
  return {
    id: brand.id,
    name: brand.name,
    logoUrl: brand.logoUrl ?? null,
    href: makerHref(brand.id),
    description: kind === null ? count : `${kind} · ${count}`,
    label: `${brand.name}, maker, ${count}`,
  };
};
