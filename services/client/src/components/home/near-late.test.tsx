/**
 * What comes late on Home moves nothing already drawn (VL-2, VL-4,
 * jq-map-search-2), and a Near that failed keeps its name (VL-6).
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

const { act, useSyncExternalStore } = await import("react");
type Geo = {
  location: { latitude: number; longitude: number } | null;
  permission: string;
  requested: boolean;
  dismissed: boolean;
};
const START: Geo = {
  location: null,
  permission: "unknown",
  requested: false,
  dismissed: false,
};
let geo = START;
const heard = new Set<() => void>();
const setGeo = (patch: Partial<Geo>) => {
  geo = { ...geo, ...patch };
  for (const listener of Array.from(heard)) listener();
};
mock.module("@/components/map/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    ...useSyncExternalStore(
      (listener) => {
        heard.add(listener);
        return () => heard.delete(listener);
      },
      () => geo,
      () => START,
    ),
    request: () => setGeo({ requested: true }),
    dismiss: () => setGeo({ dismissed: true }),
  }),
}));

const { createRoot, hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { cacheExchange } = await import("@urql/exchange-graphcache");
const { graphcacheKeys } = await import("@/lib/api/graphcache-keys.generated");
const { rememberWherePick } = await import("@/components/capture/where");
const { NearbySection, NearHold } = await import("./NearbySection");
const { nearPlacesFromNodes } = await import("./near");
const { HomeSlot } = await import("./HomeLayout");
const { NEAR_HOLD_MS, NEAR_OVER_SCRIPT, NearLimit } =
  await import("./NearLimit");

/** Two bars around whatever point is read: one at your feet, one 390 m on. */
const around = (lat: number, lng: number, count = 2) =>
  Array.from({ length: count }, (_, i) => ({
    __typename: "NearbyPlace",
    distanceMeters: i * 390,
    band: null,
    rank: null,
    place: {
      __typename: "Place",
      id: `p-${lat}-${i}`,
      name: `Bar ${lat} ${i}`,
      primaryCategory: "bar",
      locality: null,
      rating: null,
      priceLevel: null,
      location: { __typename: "LngLat", lat, lng: lng + i * 0.005 },
      enrichment: null,
      photos: { __typename: "PlacePhotoConnection", edges: [] },
    },
  }));
let failing: boolean | "rows" = false;
let asks = 0;
let found = 9;
const client = (exchanges = [fetchExchange]) =>
  new Client({
    url: "http://localhost/graphql",
    exchanges,
    preferGetMethod: false,
    fetch: (async (_url: unknown, init?: RequestInit) => {
      const { query, variables } = JSON.parse(String(init?.body)) as {
        query: string;
        variables: { location: { lat: number; lng: number } };
      };
      asks += 1;
      if (failing && (failing !== "rows" || query.includes("nearbyPlaces")))
        throw new TypeError("no connection");
      const data = query.includes("nearbyPlaces")
        ? {
            me: {
              __typename: "Me",
              id: "me",
              nearbyPlaces: {
                __typename: "NearbyPlaceConnection",
                edges: around(
                  variables.location.lat,
                  variables.location.lng,
                  found,
                ).map((node) => ({ __typename: "NearbyPlaceEdge", node })),
              },
            },
          }
        : {
            me: null,
            place: {
              __typename: "Place",
              id: "p-mill",
              location: { __typename: "LngLat", lat: 47, lng: -95 },
            },
          };
      return new Response(JSON.stringify({ data }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
const render = async (served?: { lat: number; lng: number }) => {
  const props = {
    cachedLocation: served
      ? { latitude: served.lat, longitude: served.lng }
      : null,
    initialPlaces: served
      ? nearPlacesFromNodes(around(served.lat, served.lng) as never)
      : undefined,
  };
  await act(async () =>
    root.render(
      <Provider value={client()}>
        <NearbySection slot="at-place" {...props} />
        <NearbySection slot="after-open" {...props} />
      </Provider>,
    ),
  );
  await settle();
};
const near = () => container.querySelector("[data-near-slot]");

beforeEach(() => {
  geo = START;
  failing = false;
  found = 9;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  delete document.documentElement.dataset.nearOver;
  delete document.documentElement.dataset.where;
});

/** Home's side column as the server sends it, adopted after the 4 s limit. */
const lateHome = async (served?: number) => {
  const props = {
    cachedLocation: served ? { latitude: 43, longitude: -89 } : null,
    initialPlaces: served
      ? nearPlacesFromNodes(around(43, -89, served) as never)
      : undefined,
  };
  const app = (
    <Provider value={client()}>
      <NearLimit />
      <HomeSlot at="nearAtPlace">
        <NearbySection slot="at-place" {...props} />
      </HomeSlot>
      <HomeSlot at="open">Open</HomeSlot>
      <HomeSlot at="nearAfterOpen">
        <NearbySection slot="after-open" {...props} />
      </HomeSlot>
    </Provider>
  );
  await act(async () => root.unmount());
  container.innerHTML = renderToString(app);
  new Function("setTimeout", NEAR_OVER_SCRIPT)((end: () => void) => end());
  await act(async () => {
    root = hydrateRoot(container, app);
  });
  await settle();
};

describe("the one table of Near's places (R-229 to R-231)", () => {
  test("R-229: a guessed place after slow scripts keeps its real height", async () => {
    geo = { ...START, permission: "granted", requested: true };
    await lateHome(3);
    assert.equal(near()?.getAttribute("data-near-slot"), "at-place");
    assert.doesNotMatch(near()?.className ?? "", /min-h-/);
  });

  test("R-229: with no other place near, slow scripts draw nothing", async () => {
    geo = { ...START, permission: "granted", requested: true };
    failing = true;
    await lateHome(1);
    assert.doesNotMatch(container.textContent ?? "", /No other places/);
  });

  test("R-230: a Near that drew nothing at a place comes after Open, late", async () => {
    geo = { ...START, permission: "granted", requested: true };
    failing = "rows";
    const props = {
      cachedLocation: { latitude: 43, longitude: -89 },
      initialPlaces: nearPlacesFromNodes(around(43, -89, 1) as never),
    };
    await act(async () =>
      root.render(
        <Provider value={client()}>
          <NearbySection slot="at-place" {...props} />
          <NearbySection slot="after-open" {...props} />
        </Provider>,
      ),
    );
    assert.equal(near(), null);
    failing = false;
    await act(async () =>
      setGeo({ location: { latitude: 45, longitude: -93 } }),
    );
    await settle();
    assert.equal(near()?.getAttribute("data-near-slot"), "after-open");
    assert.ok(near()?.hasAttribute("data-near-late"));
  });

  test("R-231: a place picked after the limit goes above Open", async () => {
    await lateHome();
    assert.equal(document.documentElement.dataset.nearOver, "all");
    await act(async () =>
      rememberWherePick({
        kind: "place",
        id: "p-mill",
        name: "Mill Coffee",
        at: Date.now(),
      }),
    );
    await settle();
    assert.equal(near()?.getAttribute("data-near-slot"), "at-place");
    assert.match(near()?.textContent ?? "", /^Near Mill Coffee/);
    assert.equal(
      near()?.matches(":root[data-near-over=all]:not([data-where=place]) *"),
      false,
    );
    await act(async () => rememberWherePick({ kind: "none", at: Date.now() }));
    assert.equal(document.documentElement.dataset.where, "none");
  });
});

describe("the room held for a place (R-272)", () => {
  const pickMill = (at = Date.now()) =>
    rememberWherePick({ kind: "place", id: "p-mill", name: "Mill Coffee", at });

  test("picked after a slow start, two rows: no room under them", async () => {
    found = 2;
    await lateHome();
    await act(async () => pickMill());
    await settle();
    assert.equal(near()?.getAttribute("data-near-slot"), "at-place");
    assert.equal(near()?.querySelectorAll("[data-slot=near-row]").length, 2);
    assert.doesNotMatch(near()?.className ?? "", /min-h-/);
  });

  test("picked before the page: what is under it was drawn, so it stays", async () => {
    found = 2;
    pickMill(Date.now() - 60 * 60 * 1000);
    document.documentElement.dataset.where = "place";
    await lateHome();
    assert.ok(document.documentElement.dataset.nearOver);
    assert.match(near()?.className ?? "", /min-h-/);
  });
});

test("H-123: Near failed at once: Try again asks", async () => {
  geo = {
    ...START,
    permission: "granted",
    requested: true,
    location: { latitude: 45, longitude: -93 },
  };
  failing = true;
  const graph = client([
    cacheExchange({ keys: graphcacheKeys }),
    fetchExchange,
  ]);
  await act(async () =>
    root.render(
      <Provider value={graph}>
        <NearbySection slot="at-place" />
        <NearbySection slot="after-open" />
      </Provider>,
    ),
  );
  await settle();
  assert.match(container.textContent ?? "", /Couldn.t load places/);
  failing = false;
  asks = 0;
  const again = Array.from(container.querySelectorAll("button")).find((b) =>
    /try again/i.test(b.textContent ?? ""),
  );
  await act(async () => again?.click());
  await settle();
  assert.equal(asks, 1);
  assert.match(container.textContent ?? "", /Bar 45/);
});

describe("a live location that comes late (VL-2)", () => {
  test("now at a place: Near is named for it, where it already was", async () => {
    // The cookie's spot is 60 m from anything: not at a place.
    geo = { ...START, permission: "granted", requested: true };
    await act(async () =>
      root.render(
        <Provider value={client()}>
          {(["at-place", "after-open"] as const).map((slot) => (
            <NearbySection
              key={slot}
              slot={slot}
              cachedLocation={{ latitude: 43.001, longitude: -89 }}
              initialPlaces={nearPlacesFromNodes(around(43, -89) as never)}
            />
          ))}
        </Provider>,
      ),
    );
    assert.equal(near()?.getAttribute("data-near-slot"), "after-open");
    await act(async () =>
      setGeo({ location: { latitude: 45, longitude: -93 } }),
    );
    await settle();
    assert.match(container.textContent ?? "", /Near Bar 45 0/);
    assert.equal(near()?.getAttribute("data-near-slot"), "after-open");
  });

  test("no longer at the place: Near stays over Open, no taller", async () => {
    const height = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get: () => 120,
    });
    try {
      geo = { ...START, permission: "granted", requested: true };
      failing = true;
      await render({ lat: 43, lng: -89 });
      assert.equal(near()?.getAttribute("data-near-slot"), "at-place");
      const rows = () => container.querySelectorAll("[data-slot=near-row]");
      assert.equal(rows().length, 1);

      failing = false;
      await act(async () =>
        setGeo({ location: { latitude: 45, longitude: -93 } }),
      );
      await settle();
      assert.equal(near()?.getAttribute("data-near-slot"), "at-place");
      assert.match(container.textContent ?? "", /Bar 45/);
      assert.equal(rows().length, 1);
      assert.equal((near() as HTMLElement).style.minHeight, "120px");

      const more = Array.from(container.querySelectorAll("button")).find((b) =>
        /show more/i.test(b.textContent ?? ""),
      );
      await act(async () => more?.click());
      assert.equal(rows().length, 6);
    } finally {
      if (height)
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", height);
    }
  });

  test("a first location, once Activity is drawn, goes under it", async () => {
    geo = { ...START, permission: "granted", requested: true };
    await render();
    assert.equal(near(), null);
    await act(async () =>
      setGeo({ location: { latitude: 45, longitude: -93 } }),
    );
    await settle();
    assert.ok(near()?.hasAttribute("data-near-late"));
    const slot = renderToString(<HomeSlot at="nearAfterOpen">x</HomeSlot>);
    assert.match(slot, /max-lg:has-\[\[data-near-late\]\]:order-10/);
  });
});

describe("the ask for location (VL-4)", () => {
  test("Activity waits until it is known whether the ask comes", async () => {
    await render();
    assert.ok(container.querySelector("[data-near-pending=always]"));
    await act(async () => setGeo({ permission: "prompt" }));
    assert.equal(container.querySelector("[data-near-pending]"), null);
    assert.match(container.textContent ?? "", /Use my location/);
  });

  test("refused: nothing waits and nothing is asked", async () => {
    await render();
    await act(async () => setGeo({ permission: "denied" }));
    assert.equal(container.innerHTML, "");
  });
});

describe("the hold's limit on a full load (jq-map-search-2)", () => {
  const run = (html: string): string | undefined => {
    container.innerHTML = html;
    let after = 0;
    let end = () => {};
    new Function("setTimeout", NEAR_OVER_SCRIPT)(
      (done: () => void, ms: number) => {
        after = ms;
        end = done;
      },
    );
    assert.equal(after, NEAR_HOLD_MS);
    end();
    return document.documentElement.dataset.nearOver;
  };

  test("placeholders React never hydrated are ended by the page", () => {
    assert.equal(run('<i data-near-pending="always"></i>'), "all");
    const root = document.documentElement.dataset;
    delete root.nearOver;
    // R-229: the server's hold is in the page unseen unless a place is picked.
    const served =
      '<i data-near-hold="marked"></i><i data-near-pending="nowhere"></i>';
    assert.equal(run(served), undefined);
    root.where = "place";
    assert.equal(run(served), "hold");
    delete root.nearOver;
    root.where = "none";
    assert.equal(run(served), "all");
  });

  test("Near was in: no mark", () => {
    assert.equal(run("<p>Near you</p>"), undefined);
  });

  test("Open and Activity wait only without the mark", () => {
    const open = renderToString(<HomeSlot at="open">x</HomeSlot>);
    const activity = renderToString(<HomeSlot at="activity">x</HomeSlot>);
    for (const html of [open, activity]) {
      for (const [rule] of html.matchAll(
        /\S*data-near-(?:hold=marked|pending)\S*hidden/g,
      )) {
        assert.match(rule, /:root:not\(\[data-near-over\]\)/);
      }
    }
    assert.match(activity, /data-near-pending=always/);
  });

  test("past the limit, a Near with no room held goes last", () => {
    const html = renderToString(<HomeSlot at="nearAtPlace">x</HomeSlot>);
    assert.match(
      html,
      /:root\[data-near-over=all\]:not\(\[data-where=place\]\)_&amp;\]:order-last/,
    );
  });

  test("a hold that takes over after the limit does not hold again", async () => {
    await act(async () =>
      rememberWherePick({
        kind: "place",
        id: "p",
        name: "Far",
        at: Date.now(),
      }),
    );
    await act(async () => root.render(<NearHold over />));
    assert.ok(container.querySelector("[data-near-hold=late]"));
  });
});

for (const what of [true, "rows"] as const)
  test(`VL-6: a picked place's Near keeps its name when the read fails (${what})`, async () => {
    geo = { ...START, permission: "granted", requested: true };
    failing = what;
    await act(async () =>
      rememberWherePick({
        kind: "place",
        id: "p-mill",
        name: "Mill Coffee",
        at: Date.now(),
      }),
    );
    await render({ lat: 43, lng: -89 });
    const words = container.textContent ?? "";
    assert.match(words, /Near Mill Coffee/);
    assert.match(words, /Couldn.t load places/);
    assert.doesNotMatch(words, /Near you/);

    failing = false;
    const again = Array.from(container.querySelectorAll("button")).find((b) =>
      /try again/i.test(b.textContent ?? ""),
    );
    await act(async () => again?.click());
    await settle();
    assert.match(container.textContent ?? "", /Bar 47/);
  });

test("VL-8: a slot whose boundary streamed in empty takes no gap", () => {
  const html = renderToString(<HomeSlot at="toFinish">x</HomeSlot>);
  assert.match(html, /not\(template,script\)\)\)\]:hidden/);
});

test("R-232: nothing to finish takes no gap", () => {
  const html = renderToString(<HomeSlot at="toFinish">x</HomeSlot>);
  assert.match(html, /has-\[&gt;#waiting:empty\]:hidden/);
});
