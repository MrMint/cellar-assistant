import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Maker" };

/**
 * `/brands/[brandId]` → `/makers/[brandId]` (L19: Makers is a client rename;
 * the SDL and actors keep `brand`). Old links and bookmarks land on the
 * maker's page.
 */
export default async function BrandRedirectPage({
  params,
}: {
  params: Promise<{ brandId: string }>;
}) {
  const { brandId } = await params;
  redirect(`/makers/${encodeURIComponent(brandId)}`);
}
