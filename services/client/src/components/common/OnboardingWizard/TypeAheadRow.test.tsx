/** VH-8: Type it's quick-add row, for a drink that comes in a bag. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let kind = { typename: "Beer", type: "BEER" };
const searched: string[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    variables?: { text?: string };
  };
  searched.push(body.variables?.text ?? "");
  const data = {
    itemSearch: {
      __typename: "ItemSearchConnection",
      edges: [
        {
          node: {
            __typename: "ItemSearchHit",
            distance: 0.2,
            item: {
              __typename: kind.typename,
              id: "beer-1",
              type: kind.type,
              name: "Wipers Times",
              country: null,
              isFavorite: false,
              favoriteCount: 0,
              myReview: { __typename: "Review", id: "r1", score: 5 },
              score: null,
              images: { edges: [] },
              brands: {
                edges: [
                  {
                    node: {
                      __typename: "ItemBrand",
                      id: "ib1",
                      isPrimary: true,
                      brand: {
                        __typename: "Brand",
                        id: "b1",
                        name: "Kazematten",
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    },
  };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { TypeAheadRow } = await import("./TypeAheadRow");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  preferGetMethod: false,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  searched.length = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const renderRow = async (
  name: string,
  onAdd: (id: string) => void,
  excludeItemIds: readonly string[] = [],
  type: "BEER" | "WINE" = "BEER",
  quantity = 1,
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TypeAheadRow
          type={type}
          name={name}
          inCellar
          quantity={quantity}
          excludeItemIds={excludeItemIds}
          onAdd={(match) => onAdd(match.item.itemId)}
        />
      </Provider>,
    ),
  );
  await flush(400);
  await flush(20);
};

describe("VH-8: the button is read out with the drink's own container", () => {
  for (const [typename, type, words] of [
    ["Coffee", "COFFEE", "Add a bag of Wipers Times"],
    ["Tea", "TEA", "Add a bag of Wipers Times"],
    ["Beer", "BEER", "Add a bottle of Wipers Times"],
  ] as const) {
    test(type, async () => {
      kind = { typename, type };
      await renderRow("Wip", () => {});
      const add = document.querySelector(
        '[data-slot="type-ahead-match"] button',
      );
      assert.equal(add?.getAttribute("aria-label"), words);
    });
  }
});

test("VM-5: the count is read out too", async () => {
  kind = { typename: "Tea", type: "TEA" };
  await renderRow("Wip", () => {}, [], "BEER", 3);
  assert.equal(
    document
      .querySelector('[data-slot="type-ahead-match"] button')
      ?.getAttribute("aria-label"),
    "Add 3 bags of Wipers Times",
  );
});
