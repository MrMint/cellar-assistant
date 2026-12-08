import {
  CellarItemPage,
  cellarItemPageMetadata,
} from "@/components/item/CellarItemPage";
import {
  type RouteSearchParams,
  shelfOrigin,
} from "@/components/item/ItemPage";

/**
 * `/cellars/[cellarId]/sakes/[itemId]` — one bottle: `[itemId]` is the
 * `cellar_items.id` again (decision 1). The old `CellarSakeDetails`, restored
 * as the shared `CellarItemPage`; an item id redirects to its bottle.
 */
export function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string; cellarId: string }>;
}) {
  return params.then(({ cellarId, itemId }) =>
    cellarItemPageMetadata("SAKE", cellarId, itemId),
  );
}

export default async function CellarSakeItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string; cellarId: string }>;
  searchParams: RouteSearchParams;
}) {
  const { itemId, cellarId } = await params;
  return (
    <CellarItemPage
      type="SAKE"
      cellarId={cellarId}
      id={itemId}
      {...shelfOrigin(await searchParams)}
    />
  );
}
