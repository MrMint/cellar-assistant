import { formatCount } from "@/components/cellar/list/model";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  itemCardFromItem,
  primaryBrandName,
  subtitleDescriptor,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { itemHref } from "@/components/item-api/itemTypes";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import type { LabelPlateData } from "@/lib/items/label-plate";
import { sentenceCase } from "./brand-type-display";
import { BrandItemLinkFragment } from "./queries";

/** A stored style in sentence case: "ZINFANDEL" reads "Zinfandel" (CEL-47). */
const styleOf = (style: string | null | undefined): string | null => {
  if (style === null || style === undefined || style === "") return null;
  return style === style.toUpperCase() && /[A-Z]/.test(style)
    ? sentenceCase(style)
    : style;
};

/** One drink on a brand's page (lot-cellars-shelves-16): a kit tile. */
export type BrandTile = {
  key: string;
  itemId: string;
  type: ApiItemType;
  name: string;
  maker: string | null;
  style: string | null;
  /** "2019", "NV": the year the tile meta leads with (FI2-22); null for none. */
  year: string | null;
  photoUrl: string | null;
  /** The photo's stored placeholder, blurred while it loads. */
  photoPlaceholder: string | null;
  plate: LabelPlateData | null;
  rating: number | null;
  favorite: boolean;
  href: string;
  /** Your cellars holding a bottle of it (never anyone else's). */
  cellars: { id: string; name: string }[];
};

/** An `ItemBrand` link → its tile. */
export const brandTileFromLink = (
  data: FragmentOf<typeof BrandItemLinkFragment>,
): BrandTile => {
  const link = readFragment(BrandItemLinkFragment, data);
  const source = readFragment(ItemCardFragment, link.item);
  const card = itemCardFromItem(source);
  const seen = new Set<string>();
  const cellars = (link.item.myBottles?.edges ?? []).flatMap(({ node }) => {
    const cellar = node.cellar;
    if (cellar === null || cellar === undefined || seen.has(cellar.id)) {
      return [];
    }
    seen.add(cellar.id);
    return [{ id: cellar.id, name: cellar.name }];
  });
  return {
    key: link.id,
    itemId: link.item.id,
    type: link.item.type,
    name: card.name,
    maker: primaryBrandName(source) ?? null,
    style: styleOf(subtitleDescriptor(source)),
    year: card.vintage ?? null,
    photoUrl: card.displayImageUrl ?? null,
    photoPlaceholder: card.placeholder ?? null,
    plate: card.plate ?? null,
    rating: card.myScore ?? null,
    favorite: card.isFavorite ?? false,
    href: itemHref(link.item.type, link.item.id),
    cellars,
  };
};

/**
 * The segment's cells: All, then "In <cellar>" for each of your cellars
 * holding any of the brand, most first.
 */
export const shelfCellars = (
  tiles: readonly BrandTile[],
): { id: string; name: string; count: number }[] => {
  const counts = new Map<string, { id: string; name: string; count: number }>();
  for (const tile of tiles) {
    for (const cellar of tile.cellars) {
      const entry = counts.get(cellar.id) ?? { ...cellar, count: 0 };
      entry.count += 1;
      counts.set(cellar.id, entry);
    }
  }
  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
};

const KIND_NOUNS: Record<ApiItemType, readonly [string, string]> = {
  WINE: ["wine", "wines"],
  BEER: ["beer", "beers"],
  SPIRIT: ["spirit", "spirits"],
  COFFEE: ["coffee", "coffees"],
  SAKE: ["sake", "sakes"],
  TEA: ["tea", "teas"],
};

/**
 * A count in the kind's own word (CEL-46): "1 wine", "23 beers"; "4 items"
 * when the kind is unknown or mixed.
 */
export const kindCount = (n: number, kind: ApiItemType | null): string => {
  const [one, many] = kind === null ? ["item", "items"] : KIND_NOUNS[kind];
  return `${formatCount(n)} ${n === 1 ? one : many}`;
};

/**
 * A maker's count wherever it shows (W-12, L7): in the kind's own word, and a
 * maker with nothing reads "No bottles yet" rather than "0 items".
 */
export const makerCount = (n: number, kind: ApiItemType | null): string =>
  n <= 0 ? "No bottles yet" : kindCount(n, kind);

/**
 * The maker's count line (CEL-46): "23 beers" for one kind; each kind's own
 * count ("3 wines · 2 spirits") when every item is loaded; else "40 items".
 */
export const brandSubtitle = (
  tiles: readonly Pick<BrandTile, "type">[],
  total: number,
): string => {
  const kinds = Array.from(new Set(tiles.map((t) => t.type)));
  const [only] = kinds;
  if (kinds.length === 1 && only !== undefined) return kindCount(total, only);
  if (kinds.length > 1 && tiles.length === total) {
    return kinds
      .map((kind) =>
        kindCount(tiles.filter((t) => t.type === kind).length, kind),
      )
      .join(" · ");
  }
  return makerCount(total, null);
};
