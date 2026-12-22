import {
  drinkWindow,
  lookupShelfLife,
  openedDrinkSoon,
  type StyleFields,
  sealedDrinkSoon,
  sealedShelfLife,
} from "@cellar-assistant/contracts/shelf-life";
import { styleLabel } from "@cellar-assistant/contracts/taste";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  plainTextFromRichText,
  richTextFromReviewText,
} from "@/components/common/rich-text";
import {
  itemCardFromItem,
  primaryBrandName,
  subtitleDescriptor,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import { cellarBottleHref, cellarGroupCell } from "../adapter";
import {
  CellarBottleCardFragment,
  CellarItemGroupCardFragment,
  CellarListGroupFragment,
} from "../fragments";
import { type HeldBottle, type ListBottle, soonestOf } from "./model";

/** The owner's note as plain words, or null. */
export const noteWords = (text: unknown): string | null => {
  const rich = richTextFromReviewText(text);
  if (rich === null) return null;
  const words = plainTextFromRichText(rich).trim();
  return words === "" ? null : words;
};

/** F-4: the stored style (`PALE_ALE`) as words, null when there is none. */
const styleWords = (raw: string | null | undefined): string | null =>
  raw === null || raw === undefined || raw.trim() === ""
    ? null
    : styleLabel(raw);

/** The primary brand's id (or the first's), as `primaryBrandName` picks. */
const primaryBrandId = (item: {
  brands?: {
    edges: readonly {
      node: { isPrimary?: boolean | null; brand?: { id: string } | null };
    }[];
  } | null;
}): string | null => {
  const nodes = item.brands?.edges.map((edge) => edge.node) ?? [];
  const chosen = nodes.find((node) => node.isPrimary === true) ?? nodes[0];
  return chosen?.brand?.id ?? null;
};

/** What the shelf-life table reads, as the server's Drink soon reads it. */
const shelfLifeFields = (item: {
  __typename?: string;
  wineStyle?: string | null;
  spiritType?: string | null;
  category?: string | null;
  form?: string | null;
}): StyleFields => ({
  style: item.wineStyle ?? item.spiritType ?? item.category ?? null,
  form: item.form ?? null,
});

type BottleRow = {
  id: string;
  openAt: string | null;
  emptyAt: string | null;
  percentageRemaining: number | null;
  packagedOn: string | null;
  acquiredOn: string | null;
  drinkFrom: string | null;
  drinkUntil: string | null;
  location: string | null;
};

/**
 * One bottle of a tile. CELLAR-9: its drink-by date is the owner's own or
 * the style's typical one, and an open bottle's counts from its opening:
 * the same table and the same rule as Drink soon on the Cellars page.
 */
const heldBottle = (
  row: BottleRow,
  type: ApiItemType,
  fields: StyleFields,
  vintageYear: number | null,
  now: number,
): HeldBottle => {
  const open = row.openAt !== null && row.emptyAt === null;
  const held = {
    id: row.id,
    location: row.location?.trim() || null,
    open,
    finished: row.emptyAt !== null,
    percent: row.percentageRemaining ?? 100,
  };
  if (row.emptyAt !== null) return { ...held, drinkBy: null, due: null };
  const dates = {
    packagedOn: row.packagedOn,
    acquiredOn: row.acquiredOn,
    openedAt: row.openAt,
    vintageYear,
    drinkFrom: open ? null : row.drinkFrom,
    drinkUntil: open ? null : row.drinkUntil,
  };
  const window = drinkWindow(
    dates,
    open
      ? lookupShelfLife(type, fields, "opened")
      : sealedShelfLife(type, fields, dates),
  );
  const soon = open
    ? openedDrinkSoon(type, fields, row, now)
    : sealedDrinkSoon(
        type,
        fields,
        dates,
        new Date(now).toISOString().slice(0, 10),
      );
  return {
    ...held,
    drinkBy: window?.until ?? null,
    due: soon === null ? null : soon.urgency === "past" ? "past" : "soon",
  };
};

/** A `CellarListGroup` node → one tile of the list. */
export const listBottleFromNode = (
  cellarId: string,
  data: FragmentOf<typeof CellarListGroupFragment>,
  now: number = Date.now(),
): ListBottle => {
  const group = readFragment(CellarListGroupFragment, data);
  const cell = cellarGroupCell(group);
  const card = readFragment(CellarItemGroupCardFragment, group);
  const lead = readFragment(CellarBottleCardFragment, card.lead);
  const item = readFragment(ItemCardFragment, lead.item);
  const review = group.lead.item.myReview;
  const owner = group.lead.ownerReview ?? null;
  const bottle = cell.bottle;
  const year = itemCardFromItem(item).vintage ?? null;
  const fields = shelfLifeFields(item);
  const bottles = group.bottleIds.map((id, at) =>
    heldBottle(
      {
        id,
        openAt: group.bottleOpenAt?.[at] ?? null,
        emptyAt: group.bottleEmptyAt?.[at] ?? null,
        percentageRemaining: group.bottlePercentages?.[at] ?? null,
        packagedOn: group.bottlePackagedOn?.[at] ?? null,
        acquiredOn: group.bottleAcquiredOn?.[at] ?? null,
        drinkFrom: group.bottleDrinkFrom?.[at] ?? null,
        drinkUntil: group.bottleDrinkUntil?.[at] ?? null,
        location: group.bottleLocations?.[at] ?? null,
      },
      cell.type,
      fields,
      Number(year) || null,
      now,
    ),
  );
  return {
    key: cell.item.id,
    itemId: cell.item.itemId,
    type: cell.type,
    name: cell.item.name,
    maker: primaryBrandName(item) ?? null,
    makerId: primaryBrandId(item),
    year,
    style:
      styleWords(subtitleDescriptor(item)) ??
      // H-48: a spirit with no style of its own says its kind ("Tequila").
      ("spiritType" in item ? styleWords(item.spiritType) : null),
    wineStyle: "wineStyle" in item ? styleWords(item.wineStyle) : null,
    photoUrl: cell.item.displayImageUrl ?? null,
    photoPlaceholder: cell.item.placeholder ?? null,
    plate: cell.item.plate ?? null,
    rating: cell.item.myScore ?? null,
    ownerRating: group.lead.ownerScore ?? null,
    publicScore: cell.item.score ?? null,
    publicCount: cell.item.reviewCount ?? null,
    favorite: cell.item.isFavorite ?? false,
    open: bottle.openAt !== null && bottle.emptyAt === null,
    openCount: cell.group?.openCount,
    percent: bottle.percentageRemaining ?? 100,
    count: cell.group?.count ?? 1,
    match: cell.group?.match ?? null,
    note: review === null ? null : noteWords(review.text),
    noteDate: review?.updatedAt ?? null,
    ownerNote: owner === null ? null : noteWords(owner.text),
    ownerNoteDate: owner?.updatedAt ?? null,
    bottleIds: group.bottleIds,
    bottles,
    ...soonestOf(bottles),
    addedAt: bottle.createdAt ?? null,
    href: cellarBottleHref(cellarId, cell),
  };
};
