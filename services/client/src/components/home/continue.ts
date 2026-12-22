/**
 * Continue (X10): `me.openBottles` as the cards draw them.
 *
 * Pure — `continue.test.ts`.
 */

import type { PlateStyleFields } from "@/components/app/LabelPlate";
import { bottlePhotoOf } from "@/components/cellar/bottle-photo";
import {
  type ApiItemType,
  cellarItemHref,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import type { ResultOf } from "@/lib/api/graphql";
import { type LabelPlateData, labelPlateFrom } from "@/lib/items/label-plate";
import { formatItemVintage } from "@/utilities";
import { formatDrinkStyle } from "@/utilities/formatters";
import { displayItemName } from "@/utilities/smart-title-case";
import type { HomeContinueQuery } from "./queries";

type BottleNode = NonNullable<
  ResultOf<typeof HomeContinueQuery>["me"]
>["openBottles"]["edges"][number]["node"];

export type OpenBottle = {
  /** `cellar_items.id`. */
  readonly id: string;
  readonly cellarId: string;
  readonly cellarName: string | null;
  /** The bottle page. */
  readonly href: string;
  readonly itemId: string;
  readonly type: ApiItemType;
  /** "2016 Barolo" for a wine with a year. */
  readonly title: string;
  /** The plain name, for the drink log and its toast. */
  readonly name: string;
  readonly photoUrl: string | null;
  readonly placeholder: string | null;
  readonly plate: LabelPlateData;
  /** B03: what picks the plate's vessel (a can for an IPA). */
  readonly styleFields: PlateStyleFields;
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly percentageRemaining: number;
  /** The field the drink-soon table reads (D29), per type. */
  readonly style: string | null;
  /** `style` as a person reads it (F-127): `AMARO_A…` is "Amaro", never the enum. */
  readonly styleName: string | null;
  readonly form: string | null;
  /** The owner's own score (`myReview`), or null when not rated yet. */
  readonly rating: number | null;
  /** HOM-55: the item is one of the owner's favorites (the tile's heart). */
  readonly favorite: boolean;
  /** The primary brand, the tile's maker line. */
  readonly maker: string | null;
};

const isApiItemType = (value: string): value is ApiItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** One node, or null when the item edge was nulled (no longer visible). */
export const openBottleFromNode = (node: BottleNode): OpenBottle | null => {
  const item = node.item;
  if (item === null || item === undefined || !isApiItemType(item.type)) {
    return null;
  }
  const type = item.type;
  const name = displayItemName(item.name);
  const photo = bottlePhotoOf(node);
  const vintage =
    item.__typename === "Wine"
      ? formatItemVintage("WINE", item.vintage)
      : undefined;
  const style =
    item.__typename === "Wine"
      ? item.wineStyle
      : item.__typename === "Sake"
        ? item.category
        : item.__typename === "Spirit"
          ? item.spiritType
          : item.__typename === "Tea"
            ? item.category
            : item.__typename === "Beer"
              ? item.beerStyle
              : null;
  const styleFields: PlateStyleFields = {
    style:
      (item.__typename === "Wine"
        ? item.wineStyle
        : item.__typename === "Beer"
          ? item.beerStyle
          : item.__typename === "Spirit"
            ? item.spiritType
            : null) ?? null,
    variety: item.__typename === "Wine" ? (item.variety ?? null) : null,
    form: item.__typename === "Tea" ? (item.form ?? null) : null,
  };
  const plate = labelPlateFrom({
    type,
    name: item.name,
    country: item.country,
    ...(item.__typename === "Wine" ||
    item.__typename === "Beer" ||
    item.__typename === "Spirit"
      ? {
          vintage: item.vintage,
          alcoholContentPercentage: item.alcoholContentPercentage,
        }
      : {}),
    ...(item.__typename === "Sake"
      ? {
          vintageYear: item.vintageYear,
          alcoholContentPercentage: item.alcoholContentPercentage,
        }
      : {}),
    ...(item.__typename === "Wine" ||
    item.__typename === "Sake" ||
    item.__typename === "Tea"
      ? { region: item.region }
      : {}),
  });
  return {
    id: node.id,
    cellarId: node.cellarId,
    cellarName: node.cellar?.name ?? null,
    href: cellarItemHref(node.cellarId, type, node.id),
    itemId: item.id,
    type,
    title: vintage === undefined ? name : `${vintage} ${name}`,
    name,
    photoUrl: photo?.url ?? null,
    placeholder: photo?.placeholder ?? null,
    plate,
    styleFields,
    openAt: node.openAt,
    emptyAt: node.emptyAt,
    percentageRemaining: node.percentageRemaining,
    style: style ?? null,
    styleName: formatDrinkStyle(type, style) ?? null,
    form: item.__typename === "Tea" ? (item.form ?? null) : null,
    rating: item.myReview?.score ?? null,
    favorite: item.isFavorite ?? false,
    maker: makerOf(item.brands?.edges.map((edge) => edge.node) ?? []),
  };
};

/** The primary brand's name, else the first one's. */
const makerOf = (
  links: readonly {
    readonly isPrimary: boolean | null;
    readonly brand: { readonly name: string } | null;
  }[],
): string | null =>
  (links.find((link) => link.isPrimary === true) ?? links[0])?.brand?.name ??
  null;

export const openBottlesFromNodes = (
  nodes: readonly BottleNode[],
): OpenBottle[] =>
  nodes.flatMap((node) => {
    const bottle = openBottleFromNode(node);
    return bottle === null ? [] : [bottle];
  });

/**
 * The Open head's "See all" (F-38, Landing: "See all (Open) → Open in
 * Cellars"): the open bottles of the one cellar holding them all, or the
 * Cellars index when they span several (no cross-cellar Open view exists).
 */
export const openSeeAllHref = (bottles: readonly OpenBottle[]): string => {
  const only = bottles[0]?.cellarId;
  return only !== undefined &&
    bottles.every((bottle) => bottle.cellarId === only)
    ? `/cellars/${only}/items?open=1`
    : "/cellars";
};
