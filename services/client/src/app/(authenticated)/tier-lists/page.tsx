import type { Metadata } from "next";
import type { SectionKey } from "@/components/common/CollectionSection";
import {
  type ListPinCounts,
  ListsPinsQuery,
  listsIndexQueryFor,
  NO_PIN_COUNTS,
  pinCountsFromResult,
} from "@/components/tier-list/lists/queries";
import {
  type TierListSectionSeed,
  TierListsPage,
} from "@/components/tier-list/TierListsPage";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { toPage } from "@/lib/paging/paged-connection";

export const metadata: Metadata = { title: "Lists" };

/**
 * `/tier-lists` — the pinned rows' counts (LST-48), then Yours, From friends and Discover (decision D2, X11), each a
 * server-rendered first page of `myTierLists(section:)`, read in parallel. A
 * section that fails renders its error in place.
 */
const SECTIONS: readonly SectionKey[] = ["MINE", "FRIENDS", "DISCOVER"];

async function sectionSeed(section: SectionKey): Promise<TierListSectionSeed> {
  const data = await apiServerQuery(listsIndexQueryFor(section), {
    after: null,
    section,
  });
  const result = unwrapResult(data.myTierLists, "TierListConnection");
  return result.ok
    ? { page: toPage(result.data, (edge) => edge.node), failure: null }
    : {
        page: { rows: [], endCursor: null, hasNextPage: false },
        failure: result.error,
      };
}

/** The pins' counts; a failed read draws the rows without them. */
async function pinCounts(): Promise<ListPinCounts> {
  try {
    return pinCountsFromResult(await apiServerQuery(ListsPinsQuery, {}));
  } catch (error: unknown) {
    console.error("Lists pins read failed:", error);
    return NO_PIN_COUNTS;
  }
}

export default async function TierListsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  // LST-73: `/tier-lists/add` lands here with `?new=1`, New list's sheet
  // open over the index.
  const startNew = (await searchParams).new === "1";
  const [pins, ...seeds] = await Promise.all([
    pinCounts(),
    ...SECTIONS.map(sectionSeed),
  ]);
  const sections = Object.fromEntries(
    SECTIONS.map((section, index) => [section, seeds[index]]),
  ) as Record<SectionKey, TierListSectionSeed>;
  return <TierListsPage sections={sections} pins={pins} startNew={startNew} />;
}
