/**
 * Around a check-in: who sees it (PEOPLE-7), the places Where offers
 * (FRESH-37), and the one next step its toast offers beside Undo (L11:
 * ITEM-10, ITEM-21). The real sheet, hook and toaster over a stubbed
 * `fetch`, so what each tap sends is the assertion.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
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
/** This test's answers, by operation. */
let answers: Record<string, unknown> = {};
/** Unless a test says otherwise, no check-ins to compare an edit with. */
const DEFAULTS: Record<string, unknown> = {
  ItemDrinkLog: {
    item: {
      __typename: "QueryItemSuccess",
      data: {
        __typename: "Wine",
        id: "w1",
        checkIns: { totalCount: 0, edges: [] },
      },
    },
  },
};
globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  const params = new URL(String(url), "http://localhost").searchParams;
  const body = (
    init?.body === undefined
      ? {
          query: params.get("query") ?? undefined,
          variables: JSON.parse(params.get("variables") ?? "{}"),
        }
      : JSON.parse(String(init.body))
  ) as { query?: string; variables?: Record<string, unknown> };
  const operationName =
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ?? "";
  sent.push({ operationName, variables: body.variables ?? {} });
  return new Response(
    JSON.stringify({
      data: answers[operationName] ?? DEFAULTS[operationName] ?? {},
    }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );
}) as typeof fetch;

Object.defineProperty(navigator, "permissions", {
  configurable: true,
  value: {
    query: async () => ({ state: "granted", addEventListener: () => {} }),
  },
});
Object.defineProperty(navigator, "geolocation", {
  configurable: true,
  value: {
    getCurrentPosition: (ok: (fix: unknown) => void) =>
      ok({ coords: { latitude: 43.07, longitude: -89.38, accuracy: 10 } }),
    watchPosition: () => 1,
    clearWatch: () => {},
  },
});

const React = await import("react");
const { act, useState } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { UNITS_KEY } = await import("@/components/user/units");
const { LogDrinkSheet } = await import("./LogDrinkSheet");
const { EMPTY_DRAFT } = await import("./log-draft");
const { useDrinkLogFeedback } = await import("./useDrinkLogFeedback");
const { Toaster } = await import("@/components/app/Toaster");
type Mode = import("./LogDrinkSheet").LogDrinkMode;

const offers = ({
  rated = false,
  mine = true,
  openAt = null as string | null,
} = {}) => ({
  item: {
    __typename: "QueryItemSuccess",
    data: {
      __typename: "Wine",
      id: "w1",
      myReview: rated ? { __typename: "ItemReview", id: "r1" } : null,
      myBottles: {
        __typename: "CellarItemConnection",
        edges: mine
          ? [
              {
                __typename: "CellarItemEdge",
                node: {
                  __typename: "CellarItem",
                  id: "b1",
                  cellarId: "c1",
                  openAt,
                  emptyAt: null,
                },
              },
            ]
          : [],
      },
    },
  },
});
const LOGGED = {
  logDrink: {
    __typename: "LoggedDrinkPayload",
    drinkerCount: 1,
    entryIds: ["l1"],
    entry: { __typename: "ItemCheckIn", id: "l1" },
  },
};
const UPDATED = {
  updateDrinkLog: { __typename: "ItemCheckIn", id: "l1" },
};
const refusal = (typename: string, message: string) => ({
  __typename: typename,
  message,
  code: "FORBIDDEN",
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let changes = 0;

beforeEach(() => {
  sent.length = 0;
  changes = 0;
  answers = { LogDrink: LOGGED, UpdateDrinkLog: UPDATED };
  localStorage.clear();
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  const { toast } = await import("sonner");
  await act(async () => {
    toast.dismiss();
    root.unmount();
  });
  document.body.innerHTML = "";
});

const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const named = (name: string | RegExp) =>
  [
    ...document.querySelectorAll<HTMLElement>("button, input[type=radio]"),
  ].filter((b) => {
    const said = b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
    return typeof name === "string" ? said === name : name.test(said);
  });
const click = async (el: HTMLElement | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => el.click());
  await flush(40);
};
const ops = (name: string) => sent.filter((s) => s.operationName === name);
const page = () => document.body.textContent ?? "";

const onChanged = () => {
  changes += 1;
};
function Harness({ mode }: { mode: Mode }) {
  const [open, setOpen] = useState(true);
  const onSaved = useDrinkLogFeedback({ itemName: "Barolo", onChanged });
  return (
    <>
      <LogDrinkSheet
        open={open}
        onOpenChange={setOpen}
        subject={{
          itemType: "WINE",
          itemId: "w1",
          itemName: "Barolo",
          bottle: { cellarId: "c1", cellarItemId: "b1" },
        }}
        mode={mode}
        onSaved={onSaved}
      />
      <Toaster />
    </>
  );
}
const NEW: Mode = { kind: "new" };
const show = async (mode: Mode = NEW) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
  });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Harness mode={mode} />
      </Provider>,
    ),
  );
  await flush(40);
};
const checkIn = async (stars?: number) => {
  if (stars !== undefined)
    await click(named(new RegExp(`^${stars} stars,`))[0]);
  await click(named("Check in").at(-1));
};

describe("the sheet says who sees it (PEOPLE-7)", () => {
  test("friends see the check-in", async () => {
    await show();
    assert.match(page(), /Friends see this, its place and who was there/);
  });
});

describe("the check-in's toast offers the missing step (L11)", () => {
  test("a score on an unrated item can become your rating, with Undo (ITEM-10)", async () => {
    answers.CheckInOffers = offers({ mine: false });
    answers.AddItemReview = {
      addItemReview: { __typename: "ItemReview", id: "r1" },
    };
    answers.DeleteItemReview = {
      deleteItemReview: { __typename: "DeletedItemReview", id: "r1" },
    };
    await show();
    await checkIn(3);
    assert.equal(ops("AddItemReview").length, 0, "only on a tap");
    await click(named(/Use as my rating: 3.0 for Barolo$/)[0]);
    const [added] = ops("AddItemReview");
    assert.equal(added?.variables.itemId, "w1");
    const input = added?.variables.input as { score: number; reviewId: string };
    assert.deepEqual(Object.keys(input).sort(), ["reviewId", "score"]);
    assert.equal(input.score, 3);
    assert.match(page(), /Rated 3.0 · Barolo/);
    await click(named("Undo")[0]);
    assert.equal(
      ops("DeleteItemReview")[0]?.variables.reviewId,
      input.reviewId,
    );
  });

  test("a refused rating says so and claims nothing", async () => {
    answers.CheckInOffers = offers({ mine: false });
    answers.AddItemReview = {
      addItemReview: refusal("ConflictError", "You already rated this"),
    };
    await show();
    await checkIn(3);
    await click(named(/Use as my rating: 3.0 for Barolo$/)[0]);
    assert.match(page(), /Couldn’t save your rating/);
    assert.doesNotMatch(page(), /Rated 3.0/);
  });

  test("nothing is offered without a score, or over a rating you have", async () => {
    answers.CheckInOffers = offers({ mine: false });
    await show();
    await checkIn();
    assert.match(page(), /Checked in Barolo/);
    assert.equal(named(/Use as my rating/).length, 0);
    await act(async () => root.render(null));

    answers.CheckInOffers = offers({ rated: true, mine: false });
    await show();
    await checkIn(3);
    assert.equal(named(/Use as my rating/).length, 0);
  });

  test("a sealed bottle of yours can be opened, then the rating is offered (ITEM-21)", async () => {
    answers.CheckInOffers = offers();
    answers.OpenCellarItem = {
      openCellarItem: { __typename: "CellarItem", id: "b1" },
    };
    answers.UpdateCellarItem = {
      updateCellarItem: { __typename: "CellarItem", id: "b1" },
    };
    await show();
    await checkIn(3);
    assert.equal(ops("OpenCellarItem").length, 0, "only on a tap");
    await click(named(/Open it: Barolo$/)[0]);
    assert.deepEqual(ops("OpenCellarItem")[0]?.variables, {
      cellarId: "c1",
      cellarItemId: "b1",
    });
    assert.match(page(), /Opened Barolo/);
    assert.equal(named(/Use as my rating: 3.0 for Barolo$/).length, 1);
    await click(named("Undo")[0]);
    assert.deepEqual(ops("UpdateCellarItem")[0]?.variables.input, {
      openAt: null,
    });
  });

  test("an open bottle, or one in a cellar that isn't yours, is not offered", async () => {
    answers.CheckInOffers = offers({ openAt: "2026-10-01T00:00:00Z" });
    await show();
    await checkIn();
    assert.equal(named(/Open it: Barolo$/).length, 0);
    await act(async () => root.render(null));

    answers.CheckInOffers = offers({ mine: false });
    await show();
    await checkIn();
    assert.equal(named(/Open it: Barolo$/).length, 0);
  });

  test("a refused opening says so and does not refresh as if it had", async () => {
    answers.CheckInOffers = offers();
    answers.OpenCellarItem = {
      openCellarItem: refusal("ForbiddenError", "This cellar isn’t yours"),
    };
    await show();
    await checkIn();
    const before = changes;
    await click(named(/Open it: Barolo$/)[0]);
    assert.match(page(), /Couldn’t open it/);
    assert.match(page(), /This cellar isn’t yours/);
    assert.equal(changes, before);
  });

  test("rating a glass by editing its check-in offers the same", async () => {
    answers.CheckInOffers = offers();
    await show({ kind: "edit", entryId: "l1", initial: EMPTY_DRAFT });
    await click(named(/^4 stars,/)[0]);
    await click(named("Save")[0]);
    assert.match(page(), /Check-in updated/);
    assert.equal(named(/Use as my rating: 4.0 for Barolo$/).length, 1);
    assert.equal(named(/Open it: Barolo$/).length, 0);
  });
});

describe("Where offers places before a search (FRESH-37)", () => {
  const nearby = (id: string, name: string, distanceMeters: number) => ({
    __typename: "NearbyPlaceEdge",
    node: {
      __typename: "NearbyPlace",
      distanceMeters,
      band: null,
      rank: null,
      place: {
        __typename: "Place",
        id,
        name,
        primaryCategory: "bar",
        rating: null,
        priceLevel: null,
        location: { __typename: "LngLat", lng: -89.38, lat: 43.07 },
        enrichment: null,
        photos: { __typename: "PlacePhotoConnection", edges: [] },
      },
    },
  });

  test("the place you said you are at, then the near ones; none is filled in", async () => {
    // The device's units: without a choice they follow the locale.
    localStorage.setItem(UNITS_KEY, "km");
    localStorage.setItem(
      "ca-home-where-pick",
      JSON.stringify({
        kind: "place",
        id: "p2",
        name: "Kon-Tiki",
        at: Date.now(),
      }),
    );
    answers.HomeNearbyPlaces = {
      me: {
        __typename: "Viewer",
        id: "me",
        nearbyPlaces: {
          __typename: "NearbyPlaceConnection",
          edges: [
            nearby("p1", "Lyndale Tap", 850),
            nearby("p2", "Kon-Tiki", 900),
          ],
        },
      },
    };
    await show();
    await click(named("Where")[0]);
    const rows = [
      ...document.querySelectorAll('[aria-label="Places near you"] button'),
    ];
    assert.equal(rows.length, 2);
    assert.match(
      rows[0]?.textContent ?? "",
      /Kon-Tiki.*Where you said you are/,
    );
    assert.match(rows[1]?.textContent ?? "", /Lyndale Tap.*850\sm/);
    await click(rows[1] as HTMLElement);
    await checkIn();
    const input = ops("LogDrink")[0]?.variables.input as { placeId?: string };
    assert.equal(input.placeId, "p1");
  });
});

describe("a check-in with nothing to offer", () => {
  function Cocktail() {
    const announce = useDrinkLogFeedback({ itemName: "Negroni", onChanged });
    return (
      <>
        <button
          type="button"
          onClick={() =>
            announce({ entryId: "log1", drinkerCount: 1, kind: "new" })
          }
        >
          Log it
        </button>
        <Toaster />
      </>
    );
  }

  test("a cocktail from a menu says it was checked in, with Undo alone", async () => {
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
    });
    await act(async () =>
      root.render(
        <Provider value={client}>
          <Cocktail />
        </Provider>,
      ),
    );
    await click(named("Log it")[0]);
    assert.match(page(), /Checked in Negroni/);
    assert.equal(named("Undo").length, 1);
    assert.equal(named(/Open it|Use as my rating/).length, 0);
  });
});
