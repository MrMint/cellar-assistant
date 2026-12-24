import type { Metadata } from "next";
import { loadAddableCellars } from "@/components/capture/addable-cellars";
import { cellarParam, loadNeedsDetails } from "@/components/drafts/load";
import { NeedsDetailsScreen } from "@/components/drafts/NeedsDetailsScreen";

export const metadata: Metadata = { title: "To finish" };

/**
 * `/to-finish` (MC-tofinish, RA-1, L1): what blocks landing — every saved
 * draft and each un-retried failed label read, newest first, each with its
 * reason; `?cellar=<id>` narrows the list and its count to that cellar. Home's
 * row and a cellar's `ToFinishRow` link here; `/needs-details` redirects here.
 * The rows' "Today" / "Yesterday" are the viewer's own days, read in the
 * browser after mount (C-2). Pending menu matches list beside the drafts on
 * the every-cellar view (L73), and what is ready goes in from one panel there
 * (Finish-many).
 */
export default async function ToFinishPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cellarId = cellarParam((await searchParams).cellar);
  // F-177: the draft sheet's `Adding to` names the draft's cellar and offers
  // the others. A failed read only drops that line.
  const [loaded, cellars] = await Promise.all([
    loadNeedsDetails(cellarId),
    loadAddableCellars().catch(() => []),
  ]);
  return (
    <NeedsDetailsScreen
      key={cellarId ?? "all"}
      cellar={loaded.cellar}
      cellars={cellars.map(({ id, name }) => ({ id, name }))}
      count={loaded.count}
      drafts={loaded.drafts}
      endCursor={loaded.endCursor}
      failed={loaded.failed}
      menuMatches={loaded.menuMatches}
      many={loaded.many}
    />
  );
}
