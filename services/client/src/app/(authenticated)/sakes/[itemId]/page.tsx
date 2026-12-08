import {
  ItemPage,
  itemPageMetadata,
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/sakes/[itemId]` — the old `SakeDetails` page, restored as the shared
 * `ItemPage` (`components/item/ItemPage.tsx`).
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  return params.then(({ itemId }) => itemPageMetadata("SAKE", itemId));
}

export default async function SakeItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId } = await params;
  return (
    <ItemPage
      type="SAKE"
      itemId={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
