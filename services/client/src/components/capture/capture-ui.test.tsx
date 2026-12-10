/**
 * The capture pieces that need a DOM (X05, N21): the success sheet's
 * actions, the type picker as a radio group, and the item page's Add to
 * Cellar sheet end to end over a stubbed `fetch` — defaults, quantity,
 * "Already open?", the Undo toast and what Undo removes.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let refreshes = 0;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {
      refreshes += 1;
    },
  }),
  usePathname: () => "/wines/w1",
  useSearchParams: () => new URLSearchParams(),
}));

window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && 390 >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
let refuseAdd = false;
/** L10: what the Google nearby read answers — a listing, or the budget's no. */
let nearbyBudgetExhausted = false;
/** ITM-18: the item's vintage, as `ItemSummary` reads it (null: none). */
let summaryVintage: string | null = null;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    operationName?: string;
    variables?: Record<string, unknown>;
  };
  const operationName =
    body.operationName ??
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
    "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  const input = variables.input as { cellarItemId?: string } | undefined;
  const placeInput = variables.input as { placeId?: string } | undefined;
  const data =
    operationName === "ItemSummary"
      ? {
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: "w1",
              name: "Ridge",
              vintage: summaryVintage,
            },
          },
        }
      : operationName === "MapGooglePlaceSuggestions"
        ? {
            googlePlaceSuggestions: {
              charged: !nearbyBudgetExhausted,
              reason: nearbyBudgetExhausted ? "monthly budget reached" : null,
              suggestions: {
                edges: nearbyBudgetExhausted
                  ? []
                  : [
                      {
                        node: {
                          googlePlaceId: "g-1",
                          name: "Bar Lumen",
                          secondaryText: "1 Main St",
                          types: ["bar", "point_of_interest"],
                          location: { lat: 37.7749, lng: -122.4194 },
                        },
                      },
                    ],
              },
            },
          }
        : operationName === "MapCreatePlace"
          ? {
              createPlace: {
                __typename: "CreatePlacePayload",
                place: {
                  id: placeInput?.placeId ?? "p-new",
                  reviewStatus: "PENDING",
                },
                nearbyDuplicates: { edges: [] },
              },
            }
          : operationName === "AddItemToCellarFromItem"
            ? {
                addItemToCellar: refuseAdd
                  ? {
                      __typename: "ForbiddenError",
                      code: "FORBIDDEN",
                      message: "Only owners can add to this cellar",
                      reason: null,
                      retryAt: null,
                    }
                  : {
                      __typename: "CellarItem",
                      id: input?.cellarItemId ?? "x",
                      cellarId: variables.cellarId,
                      item: {
                        __typename: "Wine",
                        id: "w1",
                        type: "WINE",
                        name: "Ridge",
                      },
                    },
              }
            : operationName === "RemoveItemFromCellar"
              ? {
                  removeItemFromCellar: {
                    __typename: "RemovedCellarItem",
                    id: variables.cellarItemId,
                  },
                }
              : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { SuccessSheet } = await import("./SuccessSheet");
const { TypePicker } = await import("./TypePicker");
const { CellarPicker } = await import("./CellarPicker");
const { AddToCellarActions } = await import(
  "@/components/item/AddToCellarActions"
);
const { Toaster } = await import("@/components/app/Toaster");
const { CAPTURE_PREFS_KEY } = await import("@/lib/capture/capture-prefs");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  // Queries as POST too, so the stub reads every operation from the body.
  preferGetMethod: false,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = async (node: ReactNode) => {
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
};
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
const cellarRow = () =>
  document.querySelector<HTMLElement>('[data-slot="add-cellar-row"]');
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  refreshes = 0;
  refuseAdd = false;
  nearbyBudgetExhausted = false;
  summaryVintage = null;
  window.localStorage.clear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("SuccessSheet (N21's real ending)", () => {
  test("+1 bottle, then Snap another · Open it now (no second 'View bottle')", async () => {
    const calls: string[] = [];
    await render(
      <SuccessSheet
        open
        itemType="WINE"
        itemName="Ridge Lytton Springs"
        cellarName="Home Cellar"
        photo="data:image/png;base64,AAAA"
        onSnapAnother={() => calls.push("snap")}
        onOpenNow={() => calls.push("open")}
        onDone={() => calls.push("done")}
      />,
    );
    await flush(10);
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    const title = document.getElementById(
      dialog.getAttribute("aria-labelledby") ?? "",
    );
    assert.equal(title?.textContent, "+1 bottle");
    assert.match(
      dialog.textContent ?? "",
      /Ridge Lytton Springs is in Home Cellar\./,
    );
    await click(button("Snap another"));
    await click(button("Open it now"));
    // X06: Open it now *is* the bottle's page; a second button saying so
    // would be the same tap twice.
    assert.equal(button("View bottle"), undefined);
    assert.deepEqual(calls, ["snap", "open"]);
  });

  test("without a cellar: the catalog, and no Open it now", async () => {
    await render(
      <SuccessSheet
        open
        itemType="BEER"
        itemName="Spotted Cow"
        onSnapAnother={() => {}}
        onDone={() => {}}
      />,
    );
    await flush(10);
    const dialog = document.querySelector('[role="dialog"]');
    const title = document.getElementById(
      dialog?.getAttribute("aria-labelledby") ?? "",
    );
    assert.equal(title?.textContent, "Added to the catalog");
    assert.equal(button("Open it now"), undefined);
    assert.ok(button("View item"));
    // W-21: nothing was photographed, so nothing is snapped again.
    assert.ok(button("Add another"));
    assert.equal(button("Snap another"), undefined);
  });
});

describe("CellarPicker New cellar (F-61, CC-5)", () => {
  const cellars = [{ id: "c1", name: "Home Cellar" }];
  const newCellarRow = () =>
    [...document.querySelectorAll("a, button")].find(
      (el) => el.textContent?.trim() === "New cellar",
    );

  test("mid-form, New cellar asks before it leaves the half-typed bottle", async () => {
    await render(
      <CellarPicker
        cellars={cellars}
        value="c1"
        onValueChange={() => {}}
        leaveWarning="What you've typed isn't saved."
      />,
    );
    await click(button("Add to Home Cellar"));
    const row = newCellarRow();
    assert.equal(row?.tagName, "BUTTON", "not a plain link out");
    await click(row);
    const dialog = document.querySelector('[role="alertdialog"]');
    assert.ok(dialog, "a confirm opens");
    assert.match(dialog?.textContent ?? "", /isn't saved/);
    assert.ok(button("Keep editing"));
    assert.ok(button("Leave"));
  });

  test("with nothing typed, New cellar is still the plain link", async () => {
    await render(
      <CellarPicker cellars={cellars} value="c1" onValueChange={() => {}} />,
    );
    await click(button("Add to Home Cellar"));
    assert.equal(newCellarRow()?.tagName, "A");
  });
});

describe("CellarPicker rows (ADD-58: kit row-pick)", () => {
  test("a radio mark and a count line per cellar; the catalog row's copy", async () => {
    await render(
      <CellarPicker
        cellars={[
          { id: "c1", name: "Home Cellar", itemCount: 27 },
          { id: "c2", name: "Bar Cart", itemCount: 1 },
          { id: "c3", name: "My Cellar", itemCount: 0 },
        ]}
        value="c1"
        onValueChange={() => {}}
      />,
    );
    await click(button("Add to Home Cellar"));
    const options = [...document.querySelectorAll('[role="option"]')];
    assert.equal(options.length, 4);
    const marks = options.map((o) =>
      o.querySelector('[data-slot="pick-mark"]')?.getAttribute("data-state"),
    );
    assert.deepEqual(marks, ["on", "off", "off", "off"]);
    assert.match(options[0]?.textContent ?? "", /27 items/);
    assert.match(options[1]?.textContent ?? "", /1 item$/);
    assert.match(options[2]?.textContent ?? "", /Empty$/);
    assert.match(options[3]?.textContent ?? "", /Not kept in a cellar/);
    assert.doesNotMatch(document.body.textContent ?? "", /No bottle kept/);
  });

  test("H5-135, H5-69: the count's noun and '· N open', in cellarLine's words", async () => {
    const { cellarMeta } = await import("./CellarPicker");
    const { countsOf, withCounts } = await import("./addable-cellars");
    const zero = { wine: 0, beer: 0, spirit: 0, coffee: 0, tea: 0, sake: 0 };
    const wine = countsOf({
      itemCount: 27,
      itemCounts: { ...zero, wine: 27 },
      dashboard: { openCount: 5 },
    });
    const mixed = countsOf({
      itemCount: 1,
      itemCounts: { ...zero, beer: 1, wine: 0 },
      dashboard: { openCount: 0 },
    });
    const bags = countsOf({
      itemCount: 3,
      itemCounts: { ...zero, coffee: 2, tea: 1 },
      dashboard: { openCount: 1 },
    });
    const rows = withCounts(
      [
        { id: "c1", name: "Home Cellar" },
        { id: "c2", name: "Bar Cart" },
        { id: "c3", name: "Pantry" },
        { id: "c4", name: "Unread" },
      ],
      new Map([
        ["c1", wine],
        ["c2", mixed],
        ["c3", bags],
      ]),
    );
    assert.deepEqual(rows.map(cellarMeta), [
      "27 bottles · 5 open",
      "1 bottle",
      "3 bags · 1 open",
      null,
    ]);
  });
});

describe("TypePicker (X05: the person says the type)", () => {
  test("six labelled radios in the canonical order; a tap picks one", async () => {
    const picked: string[] = [];
    await render(
      <TypePicker value="WINE" onValueChange={(type) => picked.push(type)} />,
    );
    const group = container.querySelector('[role="radiogroup"]');
    assert.equal(group?.getAttribute("aria-label"), "What are you adding?");
    const radios = [...container.querySelectorAll('[role="radio"]')];
    assert.deepEqual(
      radios.map((r) => r.textContent?.trim()),
      ["Wine", "Beer", "Spirit", "Sake", "Coffee", "Tea"],
    );
    assert.equal(radios[0]?.getAttribute("aria-checked"), "true");
    await click(radios[1]);
    assert.deepEqual(picked, ["BEER"]);
  });
});

describe("Add to Cellar sheet (N21)", () => {
  const cellars = [
    { id: "recent", name: "Bar Cart" },
    { id: "home", name: "Home Cellar", home: true },
  ];

  test("opens on the home cellar; files N bottles, the first open; Undo removes them", async () => {
    // The cellar used last never wins over home (FR-27, F-205).
    window.localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ cellarId: "recent" }),
    );
    await render(
      <>
        <AddToCellarActions itemId="w1" itemType="WINE" cellars={cellars} />
        <Toaster />
      </>,
    );
    await click(button("Add to Cellar"));
    await flush(20);
    assert.equal(
      cellarRow()?.textContent?.trim(),
      "Home Cellar",
      "no page cellar: the home cellar is chosen, as one row",
    );
    await click(button("One more"));
    await click(button("One more"));
    assert.ok(button("Add 3 bottles"));
    await click(document.querySelector('[role="switch"]'));
    await click(button("Add 3 bottles"));
    await flush(50);

    const adds = sent.filter(
      (s) => s.operationName === "AddItemToCellarFromItem",
    );
    assert.equal(adds.length, 3);
    assert.ok(adds.every((a) => a.variables.cellarId === "home"));
    const opened = adds.filter(
      (a) => (a.variables.input as { openAt?: string }).openAt !== undefined,
    );
    assert.equal(opened.length, 1, "only the first bottle is the open one");
    const sheet = document.querySelector('[role="dialog"]');
    assert.ok(
      sheet === null || sheet.getAttribute("data-state") === "closed",
      "the sheet closes",
    );
    assert.equal(refreshes, 1);
    assert.match(
      document.body.textContent ?? "",
      /Added 3 bottles to Home Cellar/,
    );
    assert.match(
      window.localStorage.getItem(CAPTURE_PREFS_KEY) ?? "",
      /"cellarId":"home"/,
    );

    await click(button("Undo"));
    await flush(50);
    const removed = sent
      .filter((s) => s.operationName === "RemoveItemFromCellar")
      .map((s) => s.variables.cellarItemId)
      .sort();
    const filed = adds
      .map((a) => (a.variables.input as { cellarItemId: string }).cellarItemId)
      .sort();
    assert.deepEqual(removed, filed, "Undo removes exactly the bottles filed");
  });

  test("on a bottle's page it opens on that cellar, not the remembered one (ITM-14, ITM-19)", async () => {
    window.localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ cellarId: "home" }),
    );
    await render(
      <>
        <AddToCellarActions
          itemId="w1"
          itemType="WINE"
          cellars={cellars}
          cellarId="recent"
        />
        <Toaster />
      </>,
    );
    await click(button("Add to Cellar"));
    await flush(20);
    assert.equal(cellarRow()?.textContent?.trim(), "Bar Cart");
    await click(button("Add a bottle"));
    await flush(50);
    const adds = sent.filter(
      (s) => s.operationName === "AddItemToCellarFromItem",
    );
    assert.equal(adds.length, 1);
    assert.equal(adds[0]?.variables.cellarId, "recent", "the page's cellar");
  });

  test("the cellar changes only through its list (ITM-14)", async () => {
    await render(
      <AddToCellarActions
        itemId="w1"
        itemType="WINE"
        cellars={cellars}
        cellarId="recent"
      />,
    );
    await click(button("Add to Cellar"));
    await flush(20);
    await click(cellarRow());
    await flush(20);
    const list = document.querySelector('[data-slot="add-cellar-list"]');
    assert.ok(list, "the row opens the cellar list");
    await click(button("Home Cellar"));
    await flush(20);
    assert.equal(cellarRow()?.textContent?.trim(), "Home Cellar");
    await click(button("Add a bottle"));
    await flush(50);
    assert.equal(
      sent.find((s) => s.operationName === "AddItemToCellarFromItem")?.variables
        .cellarId,
      "home",
    );
  });

  test("a dated item names its vintage and offers Other vintage (ITM-18); a beer its noun (ITM-15)", async () => {
    summaryVintage = "2019-01-01";
    await render(
      <AddToCellarActions itemId="w1" itemType="WINE" cellars={cellars} />,
    );
    await click(button("Add to Cellar"));
    await flush(30);
    assert.ok(button("Add the 2019"));
    assert.ok(button("Other vintage"));
    await click(button("One more"));
    assert.ok(button("Add 2 of 2019"));
    assert.match(document.body.textContent ?? "", /Already open/);
    // The switch carries its own name, not just a wrapping label.
    assert.equal(
      document.querySelector('[role="switch"]')?.getAttribute("aria-label"),
      "Already open",
    );
    assert.doesNotMatch(
      document.body.textContent ?? "",
      /Already open\?|set the level/,
    );
  });

  test("a beer: Beers on the stepper, Add a beer (ITM-15)", async () => {
    await render(
      <AddToCellarActions itemId="b1" itemType="BEER" cellars={cellars} />,
    );
    await click(button("Add to Cellar"));
    await flush(30);
    assert.match(document.body.textContent ?? "", /Beers/);
    assert.ok(button("Add a beer"));
    assert.equal(button("Other vintage"), undefined);
  });

  test("the add ends at its toast: no follow-up photo sheet (ITM-96)", async () => {
    await render(
      <>
        <AddToCellarActions itemId="w1" itemType="WINE" cellars={cellars} />
        <Toaster />
      </>,
    );
    await click(button("Add to Cellar"));
    await flush(20);
    await click(button("Add a bottle"));
    await flush(80);
    assert.equal(document.querySelector('[data-slot="rebuy-photo"]'), null);
    assert.ok(!sent.some((s) => s.operationName === "ItemBottleHistory"));
    assert.match(document.body.textContent ?? "", /Added to /);
  });

  test("a refusal keeps the sheet open and says why", async () => {
    refuseAdd = true;
    await render(
      <AddToCellarActions itemId="w1" itemType="WINE" cellars={[cellars[0]]} />,
    );
    await click(button("Add to Cellar"));
    await flush(20);
    assert.equal(cellarRow()?.textContent?.trim(), "Bar Cart");
    await click(button("Add a bottle"));
    await flush(50);
    assert.ok(document.querySelector('[role="dialog"]'));
    assert.match(
      document.querySelector('[role="alert"]')?.textContent ?? "",
      /Only owners can add/,
    );

    // Try again: the same ask re-sends the same bottle id, so a refusal
    // that was really a dropped response can never file a second bottle.
    await click(button("Add a bottle"));
    await flush(50);
    const ids = sent
      .filter((s) => s.operationName === "AddItemToCellarFromItem")
      .map((s) => (s.variables.input as { cellarItemId: string }).cellarItemId);
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1]);
  });

  test("nothing to add to: no button", async () => {
    await render(
      <AddToCellarActions itemId="w1" itemType="WINE" cellars={[]} />,
    );
    assert.equal(button("Add to Cellar"), undefined);
  });
});
