/**
 * The pinned list pages' row models (Social-Lists `pin-top`, `pin-favorites`,
 * `pin-want`): what a row says, the strip's cells, and Top rated's star
 * groups. Plain functions, so the pages' rules are tested without a render.
 */

import type { AppIcon } from "@/components/app/icons";
import type { CountCell } from "@/components/app/parts/CountStrip";
import { formatKitScore } from "@/components/app/parts/Stars";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ItemCardItem } from "@/components/item/ItemCard/types";
import { itemHref } from "@/components/item-api/itemTypes";

/** One row's model: what `PinnedRow` draws. */
export type PinnedRowModel = {
  readonly key: string;
  readonly href: string;
  readonly name: string;
  /** "Beer · Maker", "Izakaya · Madison", "Recipe · 4 min". */
  readonly meta: string;
  /** The owner's own stars, leading the meta line ("4.5 ★ ·"). */
  readonly rating?: number | null;
  readonly photoUrl: string | null;
  readonly photoPlaceholder?: string | null;
  /** The well's glyph when there is no photo. */
  readonly glyph: AppIcon;
};

/** Joins a meta line's parts, skipping the empty ones: "Beer · Maker". */
export const metaLine = (
  parts: readonly (string | null | undefined)[],
): string =>
  parts
    .filter((part): part is string => !!part && part.trim() !== "")
    .join(" · ");

/** The strip's kinds in the boards' order: Beer, Wine, Spirit, Coffee, Tea, Sake. */
export const PINNED_KINDS: readonly ApiItemType[] = [
  "BEER",
  "WINE",
  "SPIRIT",
  "COFFEE",
  "TEA",
  "SAKE",
];

/** The strip's kind cells, in board order, one per kind with a count. */
export const kindCells = (
  countOf: (kind: ApiItemType) => number | null | undefined,
): CountCell<ApiItemType>[] =>
  PINNED_KINDS.map((kind) => ({
    value: kind,
    label: itemTypeTokens[kind].label,
    count: countOf(kind) ?? 0,
  }));

/** An item row of a pinned page: the item's own fields, plus its maker. */
export type PinnedItem = {
  readonly type: ApiItemType;
  readonly item: ItemCardItem;
  /** The primary maker's name, for "Beer · Maker". */
  readonly maker?: string;
};

/**
 * An item → a row: the name, "Kind · Maker", the photo or the kind's glyph,
 * and (on Favorites) the owner's own stars leading the meta line.
 */
export const itemPinnedRow = (
  { type, item, maker }: PinnedItem,
  rating: number | null = null,
): PinnedRowModel => ({
  key: item.id,
  href: itemHref(type, item.id),
  name: item.name,
  meta: metaLine([itemTypeTokens[type].label, maker]),
  rating,
  photoUrl: item.displayImageUrl ?? null,
  photoPlaceholder: item.placeholder ?? null,
  glyph: itemTypeTokens[type].glyph,
});

/** A Top rated group: its stars and its rows, best first. */
export type StarGroup<T> = {
  readonly stars: number;
  /** "5.0" */
  readonly label: string;
  readonly rows: readonly T[];
};

/**
 * Top rated's groups (`pin-top`: "5.0 ★ 21"): rows grouped by their score
 * to the half star, best first, each group in the board's own order. A row
 * with no score goes in no group.
 */
export const groupByStars = <T>(
  rows: readonly T[],
  scoreOf: (row: T) => number | null | undefined,
): StarGroup<T>[] => {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const score = scoreOf(row);
    if (score === null || score === undefined || Number.isNaN(score)) continue;
    const stars = Math.round(score * 2) / 2;
    const group = groups.get(stars);
    if (group === undefined) groups.set(stars, [row]);
    else group.push(row);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => b - a)
    .map(([stars, grouped]) => ({
      stars,
      label: formatKitScore(stars),
      rows: grouped,
    }));
};

/** A count with its noun: "1 item", "4 items". */
export const counted = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;
