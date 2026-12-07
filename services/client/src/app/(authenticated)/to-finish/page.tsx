import type { Metadata } from "next";
import { cellarParam, loadNeedsDetails } from "@/components/drafts/load";
import { NeedsDetailsScreen } from "@/components/drafts/NeedsDetailsScreen";

export const metadata: Metadata = { title: "To finish" };

/**
 * `/to-finish` (MC-tofinish, RA-1, L1): what blocks landing — every saved
 * draft and each un-retried failed label read, newest first, each with its
 * reason; `?cellar=<id>` narrows the list and its count to that cellar. Home's
 * row and a cellar's `ToFinishRow` link here; `/needs-details` redirects here.
 * `now` is read once here, so the rows' "Today" / "Yesterday" render the same
 * on the server and in the browser.
 */
export default async function ToFinishPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cellarId = cellarParam((await searchParams).cellar);
  const loaded = await loadNeedsDetails(cellarId);
  const now = Date.now();
  return (
    <NeedsDetailsScreen
      key={cellarId ?? "all"}
      cellar={loaded.cellar}
      count={loaded.count}
      drafts={loaded.drafts}
      endCursor={loaded.endCursor}
      failed={loaded.failed}
      now={now}
    />
  );
}
