import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brandsRedirectHref } from "@/components/brand/redirect";

/**
 * `/brands` (L19, CEL-51): the index is `/makers` now, so a bare `/brands`
 * goes there; an old `?q=` keeps its search redirect (`/search` with the
 * Brands section). `/brands/[brandId]` redirects to `/makers/[brandId]`.
 */
export const metadata: Metadata = { title: "Makers" };

async function BrandsPageContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<null> {
  const { q } = await searchParams;
  redirect(brandsRedirectHref(q));
}

/** Request-time from the top, so it streams behind Suspense (Cache Components). */
export default function BrandsPage(
  props: Parameters<typeof BrandsPageContent>[0],
) {
  return (
    <Suspense fallback={null}>
      <BrandsPageContent {...props} />
    </Suspense>
  );
}
