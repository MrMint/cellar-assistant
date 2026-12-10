import {
  ItemPage,
  itemPageMetadata,
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/beers/[itemId]` — the old `BeerDetails` page, restored as the shared
 * `ItemPage` (`components/item/ItemPage.tsx`).
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  return params.then(({ itemId }) => itemPageMetadata("BEER", itemId));
}

export default async function BeerItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId } = await params;
  return (
    <ItemPage
      type="BEER"
      itemId={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
