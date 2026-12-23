/**
 * H-177: an answer can go stale again before React draws it (another read of
 * the same field), and graphcache may then send nothing more. Each sheet that
 * waits for the server must open on that answer all the same, and ask once.
 * The real sheets, urql client and graphcache.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/cellars/c",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { PourSheet } = await import("@/components/pour/PourSheet");
const { ItemEditSheet } = await import("../ItemForm");
const { ThisBottleDialog } = await import("../ThisBottleDialog");

const wine = {
  __typename: "Wine",
  id: "w",
  type: "WINE",
  name: "Barolo",
  description: null,
  country: null,
  vintage: null,
  wineStyle: "RED",
  variety: null,
  region: "Piedmont",
  alcoholContentPercentage: 13,
  vineyardDesignation: null,
  specialDesignation: null,
  barcode: null,
  createdById: "me",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  score: { __typename: "ItemScore", average: null, count: 0 },
  unconfirmedFields: [],
  correction: {
    __typename: "ItemCorrection",
    canRereadLabel: false,
    canSuggestDetails: false,
  },
  brands: { __typename: "ItemBrandConnection", edges: [] },
  myReview: { __typename: "ItemReview", id: "r", score: 4 },
  tierListEntries: { __typename: "TierListItemConnection", edges: [] },
};
const bottle = {
  __typename: "CellarItem",
  id: "b",
  openAt: "2026-01-02T00:00:00Z",
  emptyAt: null,
  packagedOn: null,
  acquiredOn: "2026-01-01",
  drinkFrom: null,
  drinkUntil: null,
  priceAmount: null,
  priceCurrency: null,
  location: "Shelf 1",
  percentageRemaining: 40,
  item: { __typename: "Wine", id: "w", type: "WINE", wineStyle: "RED" },
};

const reads: string[] = [];
let came = 0;
let gate = Promise.resolve();
const serve = async (_url: unknown, init?: RequestInit) => {
  const { query } = JSON.parse(String(init?.body)) as { query: string };
  const name = /query (\w+)/.exec(query)?.[1] ?? "";
  const stray = name === "Stray";
  // The form's own lists of choices: not what is looked at here.
  if (!stray && !/cellar\(|\bitem\(/.test(query))
    return new Response(JSON.stringify({ errors: [{ message: "no" }] }));
  if (!stray) {
    reads.push(name);
    await gate;
    came += 1;
  }
  // The stray puts another record, never read, under the same field.
  const data = query.includes("cellar(")
    ? {
        cellar: {
          __typename: "Cellar",
          id: "c",
          item: stray ? { __typename: "CellarItem", id: "other" } : bottle,
        },
      }
    : {
        me: { __typename: "Viewer", id: "me" },
        item: {
          __typename: "QueryItemSuccess",
          data: stray ? { __typename: "Wine", id: "other" } : wine,
        },
      };
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
};

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  window.sessionStorage.clear();
  reads.length = 0;
  came = 0;
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const nothing = () => {};
const strayItem = `query Stray { item(id: "w", type: WINE) {
  __typename ... on QueryItemSuccess { data { __typename id } } } }`;
const strayBottle = `query Stray { cellar(id: "c") {
  __typename ... on Cellar { id item(id: "b") { __typename id } } } }`;
const sheets = {
  "This bottle": {
    node: (
      <ThisBottleDialog
        open
        onOpenChange={nothing}
        itemType="WINE"
        bottle={{
          id: "b",
          cellarId: "c",
          cellarName: "Home",
          emptyAt: null,
          percentageRemaining: 100,
        }}
      />
    ),
    stray: strayBottle,
    asks: ["BottleFreshness", "PourBottleLevel"],
    ready: () =>
      [...document.querySelectorAll("input")].some(
        (one) => one.value === "Shelf 1",
      ),
  },
  "Edit item": {
    node: <ItemEditSheet open onOpenChange={nothing} itemId="w" type="WINE" />,
    stray: strayItem,
    asks: ["ItemCorrection", "ItemSummary", "ItemUncheckedFields"],
    ready: () =>
      [...document.querySelectorAll("input")].some(
        (one) => one.value === "Barolo",
      ),
  },
  "How was it?": {
    node: (
      <PourSheet
        open
        onOpenChange={nothing}
        bottle={{
          cellarId: "c",
          cellarItemId: "b",
          openAt: null,
          percentageRemaining: 0,
          start: "rate",
        }}
        subject={{ itemType: "WINE", itemId: "w", itemName: "Barolo" }}
      />
    ),
    stray: strayItem,
    asks: ["PourFollowUp"],
    ready: () => /Keep 4\.0/.test(document.body.textContent ?? ""),
  },
};

for (const [name, { node, stray, asks, ready }] of Object.entries(sheets)) {
  test(`${name} opens on the server's answer, even gone stale before it is drawn`, async () => {
    const { client } = makeApiClient({ fetch: serve as typeof fetch });
    let answer = nothing;
    gate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await act(async () =>
      root.render(<Provider value={client}>{node}</Provider>),
    );
    assert.equal(ready(), false, "nothing before the server answers");
    // One `act`, so React draws only what is left at its end.
    await act(async () => {
      answer();
      while (came < asks.length)
        await new Promise((done) => setTimeout(done, 5));
      await new Promise((done) => setTimeout(done, 50));
      await client.query(stray, {}, { requestPolicy: "network-only" });
    });
    await act(() => new Promise((done) => setTimeout(done, 100)));
    assert.ok(ready(), document.body.textContent ?? "");
    assert.deepEqual([...new Set(reads)].sort(), asks);
    assert.equal(reads.length, asks.length, "each is asked once");
  });
}
