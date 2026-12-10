import {
  ItemPage,
  itemPageMetadata,
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/spirits/[itemId]` — the old `SpiritDetails` page, restored as the shared
 * `ItemPage` (`components/item/ItemPage.tsx`).
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  return params.then(({ itemId }) => itemPageMetadata("SPIRIT", itemId));
}

export default async function SpiritItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId } = await params;
  return (
    <ItemPage
      type="SPIRIT"
      itemId={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
