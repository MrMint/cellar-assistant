import type { Metadata } from "next";
import { ErrorState } from "@/components/app/EmptyState";
import { MakersList } from "@/components/brand/MakersList";
import { makerRowFromCard } from "@/components/brand/makers";
import { BRANDS_PAGE_SIZE, BrandsListQuery } from "@/components/brand/queries";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { toPage } from "@/lib/paging/paged-connection";

export const metadata: Metadata = { title: "Makers" };

/**
 * `/makers` (L19, CEL-51, PAR-3): the makers index, most items first (L39). The first page is
 * read here; the client pages on. `/brands` with no term redirects here.
 * A typed error from `brands` renders its message.
 */
export default async function MakersPage() {
  const data = await apiServerQuery(BrandsListQuery, {
    first: BRANDS_PAGE_SIZE,
    after: null,
  });
  const result = unwrapResult(data.brands, "BrandConnection");
  if (!result.ok) {
    return (
      <ErrorState title="Couldn't load makers" reason={result.error.message} />
    );
  }
  return (
    <MakersList
      initialPage={toPage(result.data, (edge) => makerRowFromCard(edge.node))}
    />
  );
}
