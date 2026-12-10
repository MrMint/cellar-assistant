/**
 * F-2 (FR-1): a tier list over 100 entries opens against an API that does not
 * know `items(offset:)`. Page 1 has no `offset`; pages 2..n fall back to the
 * cursor walk and every entry reaches the board.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

type Document = {
  definitions?: {
    kind?: string;
    name?: { value?: string };
    variableDefinitions?: { variable: { name: { value: string } } }[];
  }[];
};

const ENTRIES = 250;
const SIZE = 100;
let apiHasOffset = true;
const asked: { operation: string; declared: string[] }[] = [];

const itemsAt = (at: number) => {
  const hasNextPage = at + SIZE < ENTRIES;
  return {
    totalCount: ENTRIES,
    pageInfo: { hasNextPage, endCursor: hasNextPage ? `c${at}` : null },
    edges: Array.from({ length: Math.min(SIZE, ENTRIES - at) }, (_, i) => ({
      cursor: `e${at + i}`,
      node: { id: `n${at + i}` },
    })),
  };
};

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (
    document: Document,
    variables: { after?: string | null; offset?: number },
  ) => {
    const operation = document.definitions?.find(
      (d) => d.kind === "OperationDefinition",
    );
    const declared = (operation?.variableDefinitions ?? []).map(
      (definition) => definition.variable.name.value,
    );
    asked.push({ operation: operation?.name?.value ?? "", declared });
    if (!apiHasOffset && declared.includes("offset")) {
      throw new Error(
        'GraphQL query failed: Unknown argument "offset" on field "TierList.items".',
      );
    }
    const at =
      variables.offset ??
      (variables.after ? Number(variables.after.slice(1)) + SIZE : 0);
    return {
      tierList: {
        __typename: "TierList",
        id: "t1",
        name: "Reds",
        editHistory: null,
        items: itemsAt(at),
      },
    };
  },
}));
mock.module("@/utilities/auth-server", () => ({
  getViewerId: async () => "u-1",
}));
mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  // ListLoadError's Try again (a client part the page imports).
  useRouter: () => ({ refresh: () => {} }),
}));
mock.module("@/components/tier-list/adapter", () => ({
  tierListDataFrom: (_list: unknown, nodes: { id: string }[]) => ({
    data: { ids: nodes.map((node) => node.id) },
    insightsData: null,
  }),
}));
mock.module("@/components/tier-list/TierListViewPage", () => ({
  TierListViewPage: () => null,
}));

const { default: TierListPage } = await import("./page");

const entryIds = async () => {
  const element = (await TierListPage({
    params: Promise.resolve({ tierListId: "t1" }),
  })) as { props: { data: { ids: string[] } } };
  return element.props.data.ids;
};

describe("/tier-lists/[id] paging (F-2, FR-1)", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  test("pages 2..n by offset against an API that has it", async () => {
    apiHasOffset = true;
    const ids = await entryIds();
    assert.equal(ids.length, ENTRIES);
    assert.equal(asked[0]?.operation, "GetTierList");
    assert.ok(!asked[0]?.declared.includes("offset"));
    assert.equal(
      asked.filter((call) => call.declared.includes("offset")).length,
      2,
    );
  });

  test("every entry against an API without `offset`", async () => {
    apiHasOffset = false;
    const ids = await entryIds();
    assert.deepEqual(
      ids,
      Array.from({ length: ENTRIES }, (_, i) => `n${i}`),
    );
    assert.ok(!asked[0]?.declared.includes("offset"));
  });
});
