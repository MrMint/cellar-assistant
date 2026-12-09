import { redirect } from "next/navigation";
import { Suspense } from "react";
import { cellarItemsHref } from "./items-href";

/**
 * `/cellars/[cellarId]` — the old overview ("Open and recent", Check in, the
 * check-in history), merged into the cellar home at `/items` (X04, decision
 * D3: "merge it into the cellar page, and make the top a dashboard"). Kept as
 * a redirect so links and bookmarks to it land on the merged page; the
 * `items` layout answers a private or missing cellar with the 404.
 */
async function CellarPageContent({
  params,
  searchParams,
}: {
  params: Promise<{ cellarId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<null> {
  const { cellarId } = await params;
  redirect(cellarItemsHref(cellarId, await searchParams));
}

/** Request-time from the top, so it streams behind Suspense (Cache Components). */
export default function CellarPage(
  props: Parameters<typeof CellarPageContent>[0],
) {
  return (
    <Suspense fallback={null}>
      <CellarPageContent {...props} />
    </Suspense>
  );
}
