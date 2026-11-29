import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brandsRedirectHref } from "@/components/brand/redirect";

/**
 * `/brands` — there is no brand index any more (L37, 40f): makers are found
 * through search, so this opens `/search` with the Brands section, carrying
 * the old `?q=` term. A brand's own page stays at `/brands/[brandId]`.
 */
export const metadata: Metadata = { title: "Brands" };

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
