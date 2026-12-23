/**
 * Cellars-desktop § Keys, the index: J / K walk the cards in reading order,
 * the arrows only once a card has focus (else they are the page's to
 * scroll), and the walk stops at either end.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

const { Cellars, CELLARS_INDEX_KEYS, deskOnly, stepCard } =
  await import("./Cellars");

const links = () =>
  ["a", "b", "c"].map((id) => {
    const a = document.createElement("a");
    a.id = id;
    return a;
  });

describe("index keys: J / K and the arrows (Cellars-desktop)", () => {
  test("with no card focused, J takes the first and K the last", () => {
    const all = links();
    assert.equal(stepCard(all, document.body, 1, false)?.id, "a");
    assert.equal(stepCard(all, document.body, -1, false)?.id, "c");
  });

  test("an arrow with no card focused is left to the page", () => {
    assert.equal(stepCard(links(), document.body, 1, true), null);
  });

  test("from a card, the next or previous one, stopping at the ends", () => {
    const all = links();
    assert.equal(stepCard(all, all[0] ?? null, 1, true)?.id, "b");
    assert.equal(stepCard(all, all[1] ?? null, -1, false)?.id, "a");
    assert.equal(stepCard(all, all[2] ?? null, 1, false)?.id, "c");
    assert.equal(stepCard(all, all[0] ?? null, -1, true)?.id, "a");
  });

  test("no cards, no step", () => {
    assert.equal(stepCard([], document.body, 1, false), null);
  });

  test("the keys dialog lists the board's index keys", () => {
    assert.deepEqual(
      CELLARS_INDEX_KEYS.rows.map((row) => row.keys),
      ["J K", "Enter", "Shift N", "R", "D"],
    );
  });

  test("F-77 (C-core-8): below md the index keys decline, so R never jumps to Recipes on a narrow iPad", () => {
    let ran = 0;
    const handler = () => {
      ran += 1;
      return true;
    };
    assert.equal(deskOnly(false, handler)({ key: "r" } as never), false);
    assert.equal(ran, 0, "a phone or narrow tablet never runs the key");
    assert.equal(deskOnly(true, handler)({ key: "r" } as never), true);
    assert.equal(ran, 1);
  });
});

test("CELLAR-13: a refresh after Undo shows the cellar on the page already open", async () => {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { Client, Provider } = await import("urql");
  const client = new Client({ url: "http://test.invalid", exchanges: [] });
  const seed = (names: string[]) => ({
    page: {
      rows: names.map((name) => ({
        cursor: name,
        node: {
          __typename: "Cellar",
          id: name,
          name,
          createdById: "me",
          coOwnerIds: [],
          createdBy: null,
          coOwners: { edges: [] },
          itemCounts: {
            __typename: "ItemTypeCounts",
            beer: 0,
            wine: 0,
            spirit: 0,
            coffee: 0,
            sake: 0,
            tea: 0,
            total: 0,
          },
        },
      })) as never[],
      endCursor: null,
      hasNextPage: false,
      totalCount: names.length,
    },
    failure: null,
  });
  const none = seed([]);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (names: string[]) =>
    act(async () =>
      root.render(
        <Provider value={client}>
          <Cellars
            userId="me"
            sections={{ MINE: seed(names), FRIENDS: none, DISCOVER: none }}
          />
        </Provider>,
      ),
    );
  await show(["Garage"]);
  assert.doesNotMatch(host.textContent ?? "", /Basement/);
  await show(["Garage", "Basement"]);
  assert.match(host.textContent ?? "", /Basement/);
  await show(["Garage"]);
  assert.doesNotMatch(host.textContent ?? "", /Basement/);
  await act(async () => root.unmount());
  host.remove();
});

test("R-9: a refresh keeps the cellars Show more brought, and drops the one deleted", async () => {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { Client, Provider, fetchExchange } = await import("urql");
  const zero = { beer: 0, wine: 0, spirit: 0, coffee: 0, sake: 0, tea: 0 };
  const edge = (id: string) => ({
    __typename: "CellarEdge",
    cursor: id,
    node: {
      __typename: "Cellar",
      id,
      name: id,
      createdById: "me",
      coOwnerIds: [],
      createdBy: null,
      coOwners: { __typename: "UserProfileConnection", edges: [] },
      itemCounts: { __typename: "ItemTypeCounts", ...zero, total: 0 },
    },
  });
  const seed = (ids: string[], hasNextPage: boolean, failed = false) => ({
    page: {
      rows: ids.map(edge) as never[],
      endCursor: ids.at(-1) ?? null,
      hasNextPage,
      totalCount: ids.length,
    },
    failure: failed
      ? ({ __typename: "TransportError", message: "down" } as never)
      : null,
  });
  // The page after Garage's, however often it is read.
  const answers: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        data: {
          myCellars: {
            __typename: "CellarConnection",
            totalCount: 3,
            edges: [edge("Loft")],
            pageInfo: {
              __typename: "PageInfo",
              endCursor: "Loft",
              hasNextPage: false,
            },
          },
        },
      }),
      { headers: { "content-type": "application/json" } },
    );
  const client = new Client({
    url: "http://test.invalid/graphql",
    exchanges: [fetchExchange],
    fetch: answers,
  });
  const none = seed([], false);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const show = (mine: ReturnType<typeof seed>) =>
    act(async () => {
      root.render(
        <Provider value={client}>
          <Cellars
            userId="me"
            sections={{ MINE: mine, FRIENDS: none, DISCOVER: none }}
          />
        </Provider>,
      );
      await settle();
    });
  const cards = () =>
    ["Attic", "Garage", "Loft"].filter((name) =>
      [...host.querySelectorAll('[data-slot="cellar-card"]')].some((card) =>
        card.textContent?.includes(name),
      ),
    );
  await show(seed(["Attic", "Garage"], true));
  const more = [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Show more"),
  );
  await act(async () => {
    more?.click();
    await settle();
  });
  assert.deepEqual(cards(), ["Attic", "Garage", "Loft"]);
  await show(seed(["Garage"], true));
  assert.deepEqual(cards(), ["Garage", "Loft"]);
  // A refresh whose read failed has no rows to take.
  await show(seed([], false, true));
  assert.deepEqual(cards(), ["Garage", "Loft"]);
  await act(async () => root.unmount());
  host.remove();
});

test("V3-22: with everything finished, nothing is left; a new cellar has nothing yet", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Client, Provider } = await import("urql");
  const client = new Client({ url: "http://test.invalid", exchanges: [] });
  const zero = { beer: 0, wine: 0, spirit: 0, coffee: 0, sake: 0, tea: 0 };
  const page = (finishedCount: number | null) => ({
    page: {
      rows:
        finishedCount === null
          ? []
          : ([
              {
                cursor: "c",
                node: {
                  __typename: "Cellar",
                  id: "c",
                  name: "Garage",
                  createdById: "me",
                  coOwnerIds: [],
                  createdBy: null,
                  coOwners: { edges: [] },
                  itemCounts: { ...zero, total: 0 },
                  finishedCount,
                },
              },
            ] as never[]),
      endCursor: null,
      hasNextPage: false,
      totalCount: finishedCount === null ? 0 : 1,
    },
    failure: null,
  });
  const html = (
    finished: number,
    allBottles?: { bottles: number; open: number },
  ) =>
    renderToStaticMarkup(
      <Provider value={client}>
        <Cellars
          userId="me"
          allBottles={allBottles}
          drinkSoon={<p>Drink soon</p>}
          sections={{
            MINE: page(finished),
            FRIENDS: page(null),
            DISCOVER: page(null),
          }}
        />
      </Provider>,
    );
  assert.match(html(3), /Nothing left in Garage/);
  assert.match(html(0), /Nothing in Garage yet/);
  // A11: the page hands no counts for one cellar, so there is no row.
  assert.doesNotMatch(html(0), /cellars-all-bottles/);
  assert.match(
    html(0, { bottles: 225, open: 34 }),
    /href="\/cellars\/all".*225 bottles · 34 open.*Drink soon/,
  );
});
