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
const { NearbySection } = await import("./NearbySection");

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
const slotOf = () =>
  container.querySelector("[data-near-slot]")?.getAttribute("data-near-slot");

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <Provider value={client}>
        <NearbySection slot="at-place" cachedLocation={cachedLocation} />
        <NearbySection slot="after-open" cachedLocation={cachedLocation} />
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
