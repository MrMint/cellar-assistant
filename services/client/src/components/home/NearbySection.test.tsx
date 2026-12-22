/**
 * R-19: "Not at a place" reaches Near. Standing at a bar, picking it makes
 * Near "Near you", after Open, with the bar in its rows like any other.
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
  useServerInsertedHTML: () => {},
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { rememberWherePick } = await import("@/components/capture/where");
const { NearbySection, NearHold, NearPending, nearMapHref } =
  await import("./NearbySection");
const { nearPlacesFromNodes } = await import("./near");
const { renderToString } = await import("react-dom/server");
const { HomeColumns, HomeSlot } = await import("./HomeLayout");

const near = (id: string, name: string, lng: number, distance: number) => ({
  node: {
    __typename: "NearbyPlace",
    distanceMeters: distance,
    band: null,
    rank: null,
    place: {
      __typename: "Place",
      id,
      name,
      primaryCategory: "bar",
      locality: null,
      rating: null,
      priceLevel: null,
      location: { __typename: "LngLat", lat: 45, lng },
      enrichment: null,
      photos: { edges: [] },
    },
  },
});
const client = new Client({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async (_url: unknown, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body ?? "{}")) as {
      query: string;
    };
    const data = query.includes("nearbyPlaces")
      ? {
          me: {
            __typename: "Me",
            id: "me",
            nearbyPlaces: {
              edges: [
                near("p-bar", "Old Bar", -93, 0),
                near("p-tea", "Tea House", -92.995, 390),
              ],
            },
          },
        }
      : query.includes("place(id")
        ? {
            place: {
              __typename: "NotFoundError",
              code: "NOT_FOUND",
              message: "no such place",
            },
          }
        : { me: null };
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
const cachedLocation = { latitude: 45, longitude: -93 } as never;
/** What the server read: Old Bar at your feet. */
const served = nearPlacesFromNodes(
  [
    near("p-bar", "Old Bar", -93, 0),
    near("p-tea", "Tea House", -92.995, 390),
  ].map((edge) => edge.node) as never,
);
const slotOf = () =>
  container.querySelector("[data-near-slot]")?.getAttribute("data-near-slot");

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <Provider value={client}>
        <NearbySection
          slot="at-place"
          cachedLocation={cachedLocation}
          initialPlaces={served}
        />
        <NearbySection
          slot="after-open"
          cachedLocation={cachedLocation}
          initialPlaces={served}
        />
      </Provider>,
    ),
  );
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Near, standing at a bar", () => {
  test("Not at a place: Near you, and the bar is a row", async () => {
    assert.equal(slotOf(), "at-place");
    assert.match(container.textContent ?? "", /Near Old Bar/);

    await act(async () => rememberWherePick({ kind: "none", at: Date.now() }));
    await settle();
    const words = container.textContent ?? "";
    assert.equal(slotOf(), "after-open");
    assert.match(words, /Near you/);
    assert.doesNotMatch(words, /Near Old Bar/);
    assert.match(words, /Old Bar/);
    assert.match(words, /Tea House/);
  });
});

describe("Near's place is held until it is in (VB-3)", () => {
  const PICK = {
    kind: "place",
    id: "p-far",
    name: "Far Bar",
    at: Date.now(),
  } as const;
  const hold = () => container.querySelector("[data-near-hold]");

  test("at a picked place the room is there while its point is read", async () => {
    const pending = new Client({
      url: "http://localhost/graphql",
      exchanges: [fetchExchange],
      fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
    });
    await act(async () =>
      root.render(
        <Provider key="pending" value={pending}>
          <NearbySection slot="at-place" cachedLocation={cachedLocation} />
        </Provider>,
      ),
    );
    await act(async () => rememberWherePick({ ...PICK, at: Date.now() }));
    await settle();
    assert.equal(hold()?.getAttribute("data-near-hold"), "on");
    assert.match(container.textContent ?? "", /Near Far Bar/);
  });

  test("a place that can't be read closes it, and nothing stays behind", async () => {
    await act(async () => rememberWherePick({ ...PICK, at: Date.now() }));
    await settle();
    await settle();
    assert.equal(hold(), null);
  });

  test("the server's hold shows only by the mark on <html>", () => {
    const html = renderToString(<NearHold />);
    assert.match(html, /data-near-hold="marked"/);
    assert.match(
      html,
      /class="[^"]*hidden \[\[data-where=place\]_&amp;\]:flex/,
    );
  });

  test("the server's own at-place answer gives way to a pick", () => {
    const initial = [
      { id: "p-bar", name: "Old Bar", distanceMeters: 0 },
      { id: "p-tea", name: "Tea House", distanceMeters: 390 },
    ].map((place, i) => ({
      ...place,
      coordinates: [-93 + i * 0.005, 45] as [number, number],
      primaryCategory: "bar",
      photoUrl: null,
      rank: null,
      band: null,
    }));
    const html = renderToString(
      <Provider value={client}>
        <HomeSlot at="nearAtPlace">
          <NearbySection
            slot="at-place"
            cachedLocation={cachedLocation}
            initialPlaces={initial as never}
          />
        </HomeSlot>
      </Provider>,
    );
    const section = /<section[^>]*data-near-slot[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(section, /\[\[data-where=place\]_&amp;\]:hidden/);
    // "Not at a place" sends Near after Open, which Activity waits for.
    assert.match(html, /data-near-pending="nowhere"/);
    assert.match(
      html,
      /\[\[data-where=none\]_&amp;\]:has-\[&gt;\[data-near-pending=nowhere\]\]:hidden/,
    );
  });

  test("what comes under Near is not drawn while it is on its way", () => {
    const html = renderToString(
      <HomeColumns
        left={<HomeSlot at="activity">Activity</HomeSlot>}
        right={
          <>
            <HomeSlot at="open">Open</HomeSlot>
            <HomeSlot at="nearAfterOpen">
              <NearPending />
            </HomeSlot>
          </>
        }
      />,
    );
    const slot = (name: string) =>
      new RegExp(`home-slot-${name}" class="([^"]*)"`).exec(html)?.[1] ?? "";
    assert.match(slot("open"), /has-\[\[data-near-hold=on\]\]\/home:hidden/);
    assert.match(
      slot("activity"),
      /max-lg:group-has-\[\[data-near-hold=on\]\]\/home:hidden/,
    );
    assert.match(
      slot("activity"),
      /max-lg:group-has-\[\[data-near-pending=always\]\]\/home:hidden/,
    );
    assert.match(html, /home-columns" class="group\/home /);
  });
});

describe("Near's Map link opens the map around the place (VB-4)", () => {
  const places = [
    { coordinates: [-93.005, 45] },
    { coordinates: [-92.99, 45] },
  ] as { coordinates: [number, number] }[];

  test("around the place's own point, close enough to hold the rows", () => {
    const url = new URL(
      nearMapHref({ lat: 45, lng: -93 }, places),
      "http://localhost",
    );
    assert.equal(url.pathname, "/map");
    assert.equal(url.searchParams.get("lat"), "45.00000");
    assert.equal(url.searchParams.get("lng"), "-93.00000");
    assert.ok(Number(url.searchParams.get("z")) > 10);
  });

  test("Near you never puts your position in the address", () => {
    assert.equal(nearMapHref(null, places), "/map");
  });
});
