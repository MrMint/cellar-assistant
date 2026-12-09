import {
  CellarItemPage,
  cellarItemPageMetadata,
} from "@/components/item/CellarItemPage";
import {
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/cellars/[cellarId]/wines/[itemId]` — one bottle: `[itemId]` is the
 * `cellar_items.id` again (decision 1). The old `CellarWineDetails`, restored
 * as the shared `CellarItemPage`; an item id redirects to its bottle.
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string; cellarId: string }>;
}) {
  return params.then(({ cellarId, itemId }) =>
    cellarItemPageMetadata("WINE", cellarId, itemId),
  );
}

export default async function CellarWineItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string; cellarId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId, cellarId } = await params;
  return (
    <CellarItemPage
      type="WINE"
      cellarId={cellarId}
      id={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
