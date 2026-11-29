import { redirect } from "next/navigation";
import { Suspense } from "react";

/**
 * `/cellars/[cellarId]` — the old overview ("Open and recent", Check in, the
 * check-in history), merged into the cellar home at `/items` (X04, decision
 * D3: "merge it into the cellar page, and make the top a dashboard"). Kept as
 * a redirect so links and bookmarks to it land on the merged page; the
 * `items` layout answers a private or missing cellar with the 404.
 */
async function CellarPageContent({
  params,
}: {
  params: Promise<{ cellarId: string }>;
}): Promise<null> {
  const { cellarId } = await params;
  redirect(`/cellars/${encodeURIComponent(cellarId)}/items`);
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
