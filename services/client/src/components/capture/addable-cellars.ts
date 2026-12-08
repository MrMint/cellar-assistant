import { allAddableCellars } from "@/components/item/page-lists";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import type { AddableCellar } from "./CellarPicker";
import { CaptureCellarCountsQuery } from "./place/queries";
import { CaptureCellarsQuery } from "./queries";

/** Each cellar with its count, where the count read has one. */
export const withCounts = (
  cellars: readonly AddableCellar[],
  counts: ReadonlyMap<string, number>,
): AddableCellar[] =>
  cellars.map((cellar) => {
    const itemCount = counts.get(cellar.id);
    return itemCount === undefined ? cellar : { ...cellar, itemCount };
  });

/**
 * H5-136: `/add?cellar=<id>` naming a cellar the viewer may not add to (a
 * friend's): that id, so the page shows the not-yours sheet over it, as the
 * cellar's own ＋ does (F-28). Undefined for no id, or one of the viewer's.
 */
export const foreignCellarParam = (
  id: string | undefined,
  cellars: readonly Pick<AddableCellar, "id">[],
): string | undefined =>
  id === undefined ||
  id.trim() === "" ||
  cellars.some((cellar) => cellar.id === id)
    ? undefined
    : id;

async function loadCounts(): Promise<Map<string, number>> {
  try {
    const data = await apiServerQuery(CaptureCellarCountsQuery, {});
    const result = unwrapResult(data.myCellars, "CellarConnection");
    if (!result.ok) return new Map();
    return new Map(
      result.data.edges.map(({ node }) => [node.id, node.itemCount]),
    );
  } catch {
    return new Map();
  }
}

/**
 * Every cellar the viewer may add a bottle to (creator or co-owner), past
 * 100. Empty when the read fails: the page still works — the draft card
 * just has no "Into" row and the item is catalogued without a bottle. A
 * failed count read only drops the rows' count line.
 */
export async function loadAddableCellars(): Promise<AddableCellar[]> {
  const [data, counts] = await Promise.all([
    apiServerQuery(CaptureCellarsQuery, {}),
    loadCounts(),
  ]);
  const first = unwrapResult(data.myCellars, "CellarConnection");
  if (!first.ok) return [];
  const cellars = await allAddableCellars(
    apiServerQuery,
    first.data,
    data.me?.id ?? null,
  );
  return withCounts(cellars, counts);
}
