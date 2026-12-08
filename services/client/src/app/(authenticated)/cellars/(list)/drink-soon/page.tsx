import type { Metadata } from "next";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState } from "@/components/app/EmptyState";
import { Cellar } from "@/components/app/icons";
import { localDay } from "@/components/item/freshness";
import { apiServerQuery } from "@/lib/api/urql-server";
import { now } from "@/lib/clock";
import { DrinkSoonRows } from "../DrinkSoonPanel";
import {
  CellarsDrinkSoonQuery,
  DRINK_SOON_PAGE_ROWS,
  soonRowsFromNodes,
} from "../drink-soon";

export const metadata: Metadata = { title: "Drink soon" };

/**
 * `/cellars/drink-soon`: Drink soon's See all (Cellars-Shelves Doors, "the
 * drink-soon list"). Every row the server lists, in its order (opened past
 * their days, then sealed by the end of their window), each a page row to
 * the bottle. Pushed from the index, so it has a way back and no Me.
 */
export default async function DrinkSoonPage() {
  const data = await apiServerQuery(CellarsDrinkSoonQuery, {
    first: DRINK_SOON_PAGE_ROWS,
  });
  const rows = soonRowsFromNodes(
    data?.me?.drinkSoon.edges.map((edge) => edge.node) ?? [],
    localDay(new Date(now())),
  );
  return (
    <div className="flex flex-col gap-4">
      <AppBar title="Drink soon" parent="/cellars" />
      {rows.length === 0 ? (
        <EmptyState
          illustration={<Cellar aria-hidden strokeWidth={1.5} />}
          title="Nothing to drink soon"
        />
      ) : (
        <DrinkSoonRows rows={rows} />
      )}
    </div>
  );
}
