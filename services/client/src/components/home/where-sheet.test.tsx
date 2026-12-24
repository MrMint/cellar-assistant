/**
 * A phone's Home, driven through happy-dom: the where sheet's Search places
 * is a field whose results pick in place, as in the desktop popover (HOME-3);
 * "Where are you?" has no "You're at" over it (FRESH-46); and Near reads
 * around the place you picked, wherever the phone is (HOME-4).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let path = "/";
mock.module("next/navigation", () => ({
  useServerInsertedHTML: () => {},
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => path,
  useSearchParams: () => new URLSearchParams(),
}));

window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { captureHrefFor, PICK_TTL_MS, rememberWherePick, useWhere } =
  await import("@/components/capture/where");
const { WhereBlock, WhereSheet } =
  await import("@/app/(authenticated)/(home)/WhereBlock");
const { NearbySection } = await import("./NearbySection");

type Sent = { query: string; variables: Record<string, unknown> };
let sent: Sent[] = [];
/** Your own place, a few steps from where the phone says it is. */
let atOwnPlace = false;
const ROUTE_PLACE = "0b9f3c1e-6d2a-4b7e-9c55-1a2b3c4d5e6f";
/** Whether the shop's own point can be read. */
let shopFound = true;

const place = (id: string, name: string, lat: number, lng: number) => ({
  __typename: "Place",
  id,
  name,
  primaryCategory: "bar",
  locality: "Demo Town",
  rating: null,
  priceLevel: null,
  location: { __typename: "LngLat", lat, lng },
  enrichment: null,
  photos: { edges: [] },
});

const answer = ({ query, variables }: Sent): unknown => {
  if (query.includes("placeSearch"))
    return {
      placeSearch: {
        __typename: "PlaceSearchConnection",
        edges:
          variables.query === "zzz"
            ? []
            : [{ node: place("p-copper", "Copper Still", 1, 1) }],
      },
    };
  if (query.includes("HomePlacePoint"))
    return {
      place: shopFound
        ? place("p-shop", "Quarry Shop", 43, -89)
        : { __typename: "NotFoundError", message: "gone", code: "NOT_FOUND" },
    };
  if (query.includes("nearbyPlaces")) {
    const { lat } = variables.location as { lat: number };
    const near = lat === 43 ? "Next to the shop" : "Next to the phone";
    return {
      me: {
        __typename: "Me",
        id: "me",
        nearbyPlaces: {
          edges: [
            {
              node: {
                __typename: "NearbyPlace",
                distanceMeters: 90,
                band: null,
                rank: null,
                place: place(`p-${lat}`, near, lat, -89),
              },
            },
          ],
        },
      },
    };
  }
  if (atOwnPlace && query.includes("mapBrowse"))
    return {
      mapBrowse: {
        __typename: "MapEntryConnection",
        edges: [
          {
            node: {
              __typename: "MapPlace",
              id: "p-own",
              name: "Corner Bar",
              location: { __typename: "LngLat", lat: 45, lng: -93 },
            },
          },
        ],
      },
    };
  if (query.includes("CapturePlaceName"))
    return {
      place: { __typename: "Place", id: ROUTE_PLACE, name: "Page Bar" },
    };
  if (query.includes("placeCard"))
    return {
      place: { __typename: "NotFoundError", message: "", code: "NOT_FOUND" },
      placeCard: {
        __typename: "NotFoundError",
        message: "",
        code: "NOT_FOUND",
      },
    };
  if (atOwnPlace && query.includes("myInteraction"))
    return {
      me: { __typename: "Me", id: "me" },
      place: {
        __typename: "Place",
        id: "p-own",
        createdById: "me",
        myInteraction: null,
      },
    };
  return { me: null };
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const render = async (element: React.ReactNode) => {
  const client = new Client({
    url: "http://localhost/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Sent;
      sent.push(body);
      return new Response(JSON.stringify({ data: answer(body) }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });
  await act(async () =>
    root.render(<Provider value={client}>{element}</Provider>),
  );
  await settle();
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent = [];
  shopFound = true;
  atOwnPlace = false;
  path = "/";
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  sessionStorage.clear();
});

describe("the phone's where sheet", () => {
  const type = async (value: string) => {
    const field = document.querySelector<HTMLInputElement>(
      'input[type="search"]',
    );
    assert.ok(field, "a Search places field");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle(400);
  };

  test("Search places finds and picks a place in the sheet (HOME-3)", async () => {
    const picks: unknown[] = [];
    await render(
      <WhereSheet
        open
        onOpenChange={() => {}}
        cellars={[
          {
            id: "c-home",
            name: "Home Cellar",
            itemCount: 34,
            noun: "bottles",
            with: [],
            home: true,
          },
        ]}
        selected="c-home"
        nowhere={false}
        onPickNowhere={() => {}}
        onPickCellar={() => {}}
        onPickPlace={(picked) => picks.push(picked)}
      />,
    );
    assert.equal(document.querySelector('a[href^="/search"]'), null);
    assert.notEqual(document.activeElement?.tagName, "INPUT", "no keyboard");
    await type("copper");
    const options = Array.from(
      document.querySelectorAll<HTMLElement>("[role=option]"),
    );
    assert.deepEqual(
      options.map((option) => option.textContent),
      ["Copper StillBar · Demo Town"],
    );
    await act(async () => options[0]?.click());
    assert.deepEqual(picks, [{ id: "p-copper", name: "Copper Still" }]);
    await type("zzz");
    assert.match(
      document.querySelector("[role=status]")?.textContent ?? "",
      /No place matches/,
    );
  });

  test("Where are you? stands alone (FRESH-46)", async () => {
    await render(<WhereBlock />);
    const words = container.textContent ?? "";
    if (words.includes("Where are you?")) {
      assert.doesNotMatch(words, /You're at/);
    } else assert.fail(words);
  });
});

describe("Not at a place (V3-5)", () => {
  afterEach(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: the app's own location cookie
    document.cookie = "user_location=; path=/; max-age=0";
  });

  test("takes back the location's guess, on Home and on Add's link", async () => {
    // biome-ignore lint/suspicious/noDocumentCookie: the app's own location cookie
    document.cookie = "user_location=45,-93; path=/";
    atOwnPlace = true;
    function PlusHref() {
      return <i data-plus="">{captureHrefFor(useWhere())}</i>;
    }
    const plus = () => container.querySelector("[data-plus]")?.textContent;
    await render(
      <>
        <WhereBlock />
        <PlusHref />
      </>,
    );
    await settle();
    assert.match(container.textContent ?? "", /At Corner Bar/);
    assert.match(plus() ?? "", /place=p-own/);
    // VL-2: as tall as "Where are you?" (88), whichever came first.
    assert.match(
      container.querySelector("[data-slot=where-guess]")?.className ?? "",
      /\bh-22\b/,
    );
    // VQ-12: a long name has two lines on a phone, in that same height.
    assert.match(
      container.querySelector("[data-slot=where-guess] a span")?.className ??
        "",
      /(^| )t-head .*line-clamp-2/,
    );
    // VQ-11, R-273: under 375 px the star gives its room to the words.
    assert.match(
      Array.from(container.querySelectorAll("a"))
        .find((link) => link.textContent === "Rate a drink here")
        ?.querySelector("svg")
        ?.getAttribute("class") ?? "",
      /max-\[375px\]:hidden/,
    );

    const notHere = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Not here?",
    );
    await act(async () => notHere?.click());
    await settle();
    const nowhere = document.querySelector<HTMLElement>("[role=option]");
    assert.equal(nowhere?.textContent, "Not at a place");
    await act(async () => nowhere?.click());
    await settle();
    assert.match(container.textContent ?? "", /Where are you\?/);
    assert.doesNotMatch(container.textContent ?? "", /Corner Bar/);
    assert.doesNotMatch(plus() ?? "", /place=/);

    // It ends on its own, as every pick does.
    await act(async () =>
      rememberWherePick({ kind: "none", at: Date.now() - PICK_TTL_MS - 1 }),
    );
    await settle();
    assert.match(container.textContent ?? "", /Corner Bar/);
  });
});

test("XB-6: Not here? on a picked place never reaches down into its name", async () => {
  rememberWherePick({
    kind: "place",
    id: "p-far",
    name: "Copper Still Cocktail Room",
    at: Date.now(),
  });
  await render(<WhereBlock />);
  await settle();
  assert.match(container.textContent ?? "", /Copper Still Cocktail Room/);
  const notHere = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Not here?",
  );
  assert.match(notHere?.className ?? "", /\bmin-h-11\b/);
  assert.doesNotMatch(notHere?.className ?? "", /(^| )-m[yb]-/);
});

describe("Not at a place, on a place's own page (V3-5, V1-9)", () => {
  test("the page's place still wins", async () => {
    function PlusHref() {
      return <i data-plus="">{captureHrefFor(useWhere())}</i>;
    }
    const plus = () => container.querySelector("[data-plus]")?.textContent;
    rememberWherePick({ kind: "none", at: Date.now() });
    await render(<PlusHref />);
    await settle();
    assert.doesNotMatch(plus() ?? "", /place=/);

    path = `/places/${ROUTE_PLACE}`;
    await render(<PlusHref key="page" />);
    await settle();
    assert.ok(plus()?.includes(`place=${ROUTE_PLACE}`), plus());
  });
});

describe("Near at a place you picked (HOME-4)", () => {
  const cachedLocation = { latitude: 45, longitude: -93 } as never;
  const pick = () =>
    rememberWherePick({
      kind: "place",
      id: "p-shop",
      name: "Quarry Shop",
      at: Date.now(),
    });
  const both = (
    <>
      <NearbySection slot="at-place" cachedLocation={cachedLocation} />
      <NearbySection slot="after-open" cachedLocation={cachedLocation} />
    </>
  );

  test("the rows are near the place, not the phone", async () => {
    pick();
    await render(both);
    await settle();
    const words = container.textContent ?? "";
    assert.match(words, /Near Quarry Shop/);
    assert.match(words, /Next to the shop/);
    assert.doesNotMatch(words, /Next to the phone/);
  });

  test("a place that can't be read is not named: Near you", async () => {
    shopFound = false;
    pick();
    await render(both);
    await settle();
    const words = container.textContent ?? "";
    assert.match(words, /Near you/);
    assert.match(words, /Next to the phone/);
  });
});
