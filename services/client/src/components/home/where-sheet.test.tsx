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

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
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
const { rememberWherePick } = await import("@/components/capture/where");
const { WhereBlock, WhereSheet } =
  await import("@/app/(authenticated)/(home)/WhereBlock");
const { NearbySection } = await import("./NearbySection");

type Sent = { query: string; variables: Record<string, unknown> };
let sent: Sent[] = [];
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
