import { allAddableCellars } from "@/components/item/page-lists";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import type { AddableCellar } from "./CellarPicker";
import { CaptureCellarsQuery } from "./queries";

/**
 * The picker rows' count line (ADD-58, "27 items"): bottles still in each
 * of the viewer's cellars. Read beside `CaptureCellarsQuery`, in parallel.
 */
export const CaptureCellarCountsQuery = graphql(
  `
  query CaptureCellarCounts {
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Each cellar with its count, where the count read has one. */
export const withCounts = (
  cellars: readonly AddableCellar[],
  counts: ReadonlyMap<string, number>,
): AddableCellar[] =>
  cellars.map((cellar) => {
    const itemCount = counts.get(cellar.id);
    return itemCount === undefined ? cellar : { ...cellar, itemCount };
  });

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
