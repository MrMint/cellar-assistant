import { allAddableCellars } from "@/components/item/page-lists";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import type { AddableCellar } from "./CellarPicker";
import { homeCellarIdOf } from "./home-cellar";
import { CaptureCellarsQuery } from "./queries";

/**
 * The picker rows' count line (ADD-58, H5-135, "27 bottles · 5 open"):
 * bottles still in each of the viewer's cellars, the kinds that name them,
 * and how many are open. Read beside `CaptureCellarsQuery`, in parallel.
 * H5-181: `openCount` is the cellar's own field, so this read no longer asks
 * each cellar for its whole dashboard (and its year of check-ins).
 */
export const AddableCellarCountsQuery = graphql(
  `
  query AddableCellarCounts {
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            itemCount
            openCount
            itemCounts {
              wine
              beer
              spirit
              coffee
              tea
              sake
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** What the count read says of one cellar: the row's meta line (H5-135). */
export type CellarCounts = Pick<
  AddableCellar,
  "itemCount" | "noun" | "openCount"
>;

/** Each cellar with its counts, where the count read has them. */
export const withCounts = (
  cellars: readonly AddableCellar[],
  counts: ReadonlyMap<string, CellarCounts>,
): AddableCellar[] =>
  cellars.map((cellar) => {
    const found = counts.get(cellar.id);
    return found === undefined ? cellar : { ...cellar, ...found };
  });

type KindCounts = Readonly<
  Record<"wine" | "beer" | "spirit" | "coffee" | "tea" | "sake", number>
>;

const BAGGED = new Set(["coffee", "tea"]);

/**
 * The boards' `unitOf`, as `where.ts`'s `cellarNoun` says it for the where
 * sheet (that module is a client one, so this server read can't import it):
 * only coffee and tea are bags, one kind is bottles, more are items.
 */
export const nounOf = (counts: KindCounts): CellarCounts["noun"] => {
  const kinds = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([kind]) => kind);
  if (kinds.length > 0 && kinds.every((kind) => BAGGED.has(kind))) {
    return "bags";
  }
  return kinds.length === 1 ? "bottles" : "items";
};

/**
 * One count node as the picker's row needs it. H5-181: the node carries
 * `Cellar.openCount`; the `dashboard` shape is still read for
 * `capture-ui.test.tsx`, which this stream does not own (hand-off
 * H5C-be-read-3 drops it).
 */
export const countsOf = (
  node: {
    readonly itemCount: number;
    readonly itemCounts: KindCounts;
  } & (
    | { readonly openCount: number }
    | { readonly dashboard: { readonly openCount: number } }
  ),
): CellarCounts => ({
  itemCount: node.itemCount,
  noun: nounOf(node.itemCounts),
  openCount: "openCount" in node ? node.openCount : node.dashboard.openCount,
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

async function loadCounts(): Promise<Map<string, CellarCounts>> {
  try {
    const data = await apiServerQuery(AddableCellarCountsQuery, {});
    const result = unwrapResult(data.myCellars, "CellarConnection");
    if (!result.ok) return new Map();
    return new Map(
      result.data.edges.map(({ node }) => [node.id, countsOf(node)]),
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
  const viewerId = data.me?.id ?? null;
  const cellars = await allAddableCellars(apiServerQuery, first.data, viewerId);
  return withHome(
    withCounts(cellars, counts),
    homeCellarIdOf(
      first.data.edges.map(({ node }) => ({
        ...node,
        itemCount: counts.get(node.id)?.itemCount ?? null,
      })),
      viewerId,
    ),
  );
}

/** FR-27: the home cellar marked, so capture defaults to it. */
export const withHome = (
  cellars: readonly AddableCellar[],
  homeId: string | undefined,
): AddableCellar[] =>
  cellars.map((cellar) =>
    cellar.id === homeId ? { ...cellar, home: true } : cellar,
  );
