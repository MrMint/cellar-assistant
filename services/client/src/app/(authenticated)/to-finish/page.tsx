import type { Metadata } from "next";
import { cellarParam, loadNeedsDetails } from "@/components/drafts/load";
import { NeedsDetailsScreen } from "@/components/drafts/NeedsDetailsScreen";

export const metadata: Metadata = { title: "To finish" };

/**
 * Lead stub (phase 5A, L24): `/to-finish` serves today's Needs details list
 * until stream `fin` lands the To finish list (MC-tofinish) here.
 */
export default async function ToFinishPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cellarId = cellarParam((await searchParams).cellar);
  const loaded = await loadNeedsDetails(cellarId);
  return (
    <NeedsDetailsScreen
      key={cellarId ?? "all"}
      cellar={loaded.cellar}
      count={loaded.count}
      drafts={loaded.drafts}
      endCursor={loaded.endCursor}
      failed={loaded.failed}
    />
  );
}
