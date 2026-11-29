import { ImageResponse } from "next/og";
import { loadSharedTierListCard, nodesOf } from "@/components/share/loaders";
import { BrandCard, OG_SIZE, TierListCard } from "@/components/share/og-cards";
import { topEntries } from "@/lib/share/tier-bands";

export const alt = "A ranked list on Cellar Assistant";
export const size = OG_SIZE;
export const contentType = "image/png";
/**
 * Rendered per request, never cached as a static asset: a list made private,
 * or a photo taken down, must stop showing in previews at once — the page
 * itself renders per request for the same reason. Nothing here is under
 * `"use cache"`, and the image reads `params`, so with Cache Components it
 * renders at request time (no segment config needed).
 */
/** The preview card for a shared tier list: its name, author and top three. */
export default async function Image({
  params,
}: {
  params: Promise<{ tierListId: string }>;
}) {
  const { tierListId } = await params;
  const result = await loadSharedTierListCard(tierListId);
  if (!result.ok) return new ImageResponse(<BrandCard />, size);
  const list = result.data;
  return new ImageResponse(
    <TierListCard
      name={list.name}
      listType={list.listType}
      itemCount={list.entries.totalCount ?? nodesOf(list.entries).length}
      ownerDisplayName={list.ownerDisplayName}
      top={topEntries(nodesOf(list.entries), 3)}
    />,
    size,
  );
}
