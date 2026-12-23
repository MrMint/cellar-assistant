/**
 * LB29: a drink typed by hand that the catalog has under the very same name
 * is asked about ("Is this it?") before the form makes a second one.
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  itemCardFromFragment,
  primaryBrandName,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import type { ItemFormValues } from "@/components/item/ItemForm";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import {
  type CatalogCandidate,
  normalizeName,
  readVintage,
  sameVintage,
} from "./catalog-match";
import { within } from "./draft-bottles";
import {
  CATALOG_MATCH_MAX_DISTANCE,
  OnboardingCatalogMatchQuery,
} from "./queries";

/** One name can have many years: enough to tell one from several. */
const SAME_NAME_LIMIT = 20;
/** How long Add or Check in waits to hear of one. */
const SAME_NAME_MS = 5_000;

export const candidateOf = (node: {
  readonly distance: number | null;
  readonly item: FragmentOf<typeof ItemCardFragment>;
}): CatalogCandidate => {
  const card = readFragment(ItemCardFragment, node.item);
  return {
    item: itemCardFromFragment(node.item),
    type: card.type,
    source: "search",
    distance: node.distance ?? undefined,
    brandName: primaryBrandName(card),
  };
};

/**
 * The one drink of that kind with the typed name. A typed year picks among
 * several of the name. Null: none has it, or it can't be told which.
 */
export const onlyOneNamed = (
  type: ApiItemType,
  values: ItemFormValues,
  candidates: readonly CatalogCandidate[],
): CatalogCandidate | null => {
  const name = normalizeName(values.name);
  if (name === "") return null;
  const named = candidates.filter(
    (each) => each.type === type && normalizeName(each.item.name) === name,
  );
  const year = readVintage(type, values);
  const ofYear =
    year === undefined
      ? []
      : named.filter((each) => sameVintage(type, year, each.item));
  const [only, ...others] = ofYear.length > 0 ? ofYear : named;
  return only === undefined || others.length > 0 ? null : only;
};

/** Asked of the catalog as it is now. Unheard, it stands in nobody's way. */
export const findTyped = async (
  client: Client,
  type: ApiItemType,
  values: ItemFormValues,
): Promise<CatalogCandidate | null> => {
  const answer = await within(
    client
      .query(
        OnboardingCatalogMatchQuery,
        {
          text: values.name.trim(),
          itemTypes: [type],
          first: SAME_NAME_LIMIT,
          limit: SAME_NAME_LIMIT,
          maxDistance: CATALOG_MATCH_MAX_DISTANCE,
        },
        { requestPolicy: "network-only" },
      )
      .toPromise(),
    SAME_NAME_MS,
  );
  const found = answer?.data?.itemSearch;
  return found?.__typename === "ItemSearchConnection"
    ? onlyOneNamed(
        type,
        values,
        found.edges.map(({ node }) => candidateOf(node)),
      )
    : null;
};
