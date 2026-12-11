import { styleLabel } from "@cellar-assistant/contracts/taste";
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
import type { ListBottle } from "./model";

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

/** A `CellarListGroup` node → one tile of the list. */
export const listBottleFromNode = (
  cellarId: string,
  data: FragmentOf<typeof CellarListGroupFragment>,
): ListBottle => {
  const group = readFragment(CellarListGroupFragment, data);
  const cell = cellarGroupCell(group);
  const card = readFragment(CellarItemGroupCardFragment, group);
  const lead = readFragment(CellarBottleCardFragment, card.lead);
  const item = readFragment(ItemCardFragment, lead.item);
  const review = group.lead.item.myReview;
  const owner = group.lead.ownerReview ?? null;
  const bottle = cell.bottle;
  return {
    key: cell.item.id,
    itemId: cell.item.itemId,
    type: cell.type,
    name: cell.item.name,
    maker: primaryBrandName(item) ?? null,
    makerId: primaryBrandId(item),
    year: itemCardFromItem(item).vintage ?? null,
    style: styleWords(subtitleDescriptor(item)),
    photoUrl: cell.item.displayImageUrl ?? null,
    photoPlaceholder: cell.item.placeholder ?? null,
    plate: cell.item.plate ?? null,
    rating: cell.item.myScore ?? null,
    ownerRating: group.lead.ownerScore ?? null,
    publicScore: cell.item.score ?? null,
    publicCount: cell.item.reviewCount ?? null,
    favorite: cell.item.isFavorite ?? false,
    open: bottle.openAt !== null && bottle.emptyAt === null,
    percent: bottle.percentageRemaining ?? 100,
    count: cell.group?.count ?? 1,
    match: cell.group?.match ?? null,
    note: review === null ? null : noteWords(review.text),
    noteDate: review?.updatedAt ?? null,
    ownerNote: owner === null ? null : noteWords(owner.text),
    ownerNoteDate: owner?.updatedAt ?? null,
    bottleIds: group.bottleIds,
    addedAt: bottle.createdAt ?? null,
    href: cellarBottleHref(cellarId, cell),
  };
};
