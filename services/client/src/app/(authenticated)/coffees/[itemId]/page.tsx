import {
  ItemPage,
  itemPageMetadata,
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/coffees/[itemId]` — the old `CoffeeDetails` page, restored as the shared
 * `ItemPage` (`components/item/ItemPage.tsx`).
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  return params.then(({ itemId }) => itemPageMetadata("COFFEE", itemId));
}

export default async function CoffeeItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId } = await params;
  return (
    <ItemPage
      type="COFFEE"
      itemId={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
