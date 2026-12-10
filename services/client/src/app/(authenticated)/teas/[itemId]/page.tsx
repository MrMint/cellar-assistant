import {
  ItemPage,
  itemPageMetadata,
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/teas/[itemId]` — the old `TeaDetails` page, restored as the shared
 * `ItemPage` (`components/item/ItemPage.tsx`).
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  return params.then(({ itemId }) => itemPageMetadata("TEA", itemId));
}

export default async function TeaItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId } = await params;
  return (
    <ItemPage type="TEA" itemId={itemId} {...shelfOrigin(await searchParams)} />
  );
}
