import { type CellarSectionSeed, Cellars } from "@/components/cellar/Cellars";
import { GetCellarIndexQuery } from "@/components/cellar/fragments";
import { sectionPageSize } from "@/components/cellar-api/pagination";
import type { SectionKey } from "@/components/common/CollectionSection";
import { localDay } from "@/components/item/freshness";
import { AllBottlesCountsQuery } from "@/lib/api/all-bottles";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { now } from "@/lib/clock";
import { toPage } from "@/lib/paging/paged-connection";
import { getViewerId } from "@/utilities/auth-server";
import { DrinkSoonPanel } from "./DrinkSoonPanel";
import {
  CellarsDrinkSoonQuery,
  DRINK_SOON_PANEL_ROWS,
  DRINK_SOON_READ,
  readDrinkSoonNodes,
  soonRowsFromNodes,
} from "./drink-soon";

/**
 * The Cellars index: Yours, From friends and Discover (decision D2, X11),
 * each a server-rendered first page of `myCellars(section:)`, with Drink
 * soon at the top. `/cellars` is this; `/cellars/[id]/edit` draws its sheet
 * over this too (F-162, FI2-30: the board's backdrop is the index).
 *
 * The three section reads share one token exchange (`getApiToken()` is
 * `cache()`d per request) and start together, beside the viewer's id, which
 * comes from the session the `(authenticated)` layout already read
 * (`getServerSession()` is `cache()`d per request): no GraphQL `me` read just
 * for the id. A section that fails renders its error in place; the other two
 * still render.
 */
const SECTIONS: readonly SectionKey[] = ["MINE", "FRIENDS", "DISCOVER"];

const EMPTY_PAGE = { rows: [], endCursor: null, hasNextPage: false };

async function sectionSeed(section: SectionKey): Promise<CellarSectionSeed> {
  const data = await apiServerQuery(GetCellarIndexQuery, {
    first: sectionPageSize(section),
    after: null,
    section,
  });
  const result = unwrapResult(data.myCellars, "CellarConnection");
  return result.ok
    ? { page: toPage(result.data), failure: null }
    : { page: EMPTY_PAGE, failure: result.error };
}

/**
 * Drink soon's first rows and how many there are (RA-18 (4)). A failed read
 * leaves the panel out: it is the index's extra, and the cellars still load.
 */
const readDrinkSoon = () =>
  readDrinkSoonNodes((after) =>
    apiServerQuery(CellarsDrinkSoonQuery, { first: DRINK_SOON_READ, after }),
  ).catch(() => []);

/** All bottles' counts. A failed read leaves its row out, as Drink soon's. */
const readAllCounts = () =>
  apiServerQuery(AllBottlesCountsQuery, {})
    .then((data) => data.me?.collectionStats ?? null)
    .catch(() => null);

export async function CellarsIndex() {
  const [viewerId, soon, counts, ...seeds] = await Promise.all([
    getViewerId(),
    readDrinkSoon(),
    readAllCounts(),
    ...SECTIONS.map(sectionSeed),
  ]);
  const sections = Object.fromEntries(
    SECTIONS.map((section, index) => [section, seeds[index]]),
  ) as Record<SectionKey, CellarSectionSeed>;
  // After the reads, which waited for the request (F-25, H-43).
  const today = localDay(new Date(now()));
  const rows = soonRowsFromNodes(soon, today);

  return (
    <Cellars
      userId={viewerId}
      sections={sections}
      allBottles={
        // One cellar is already all of them.
        counts !== null && counts.cellarCount > 1
          ? { bottles: counts.itemCounts.total, open: counts.openCounts.total }
          : null
      }
      drinkSoon={
        <DrinkSoonPanel
          rows={rows.slice(0, DRINK_SOON_PANEL_ROWS)}
          total={rows.length}
        />
      }
    />
  );
}
