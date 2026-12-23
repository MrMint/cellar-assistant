/**
 * fix-final-map-panel: the desktop map panel's list states, mounted for real
 * (happy-dom).
 *
 * - F-180 (V2-fid-2, V2-b-5): before the map has a view nothing has
 *   answered, so the list is a skeleton, never "In view 0" and the empty
 *   state with Add a place.
 * - F-186 (V2-fid-6): an empty list's map draws only its head and the empty
 *   state: no band chips, no "In view", no sort.
 * - F-188 (V2-fid-8): offline, the last places stay listed under the offline
 *   line.
 * - F-189 (V2-fid-9): "Recently added" orders the rows by `addedAt`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/map" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: noop,
    push: noop,
    refresh: noop,
    prefetch: noop,
    back: noop,
  }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));

let lost = false;
const realShell = { ...(await import("@/components/shell/ShellMessage")) };
mock.module("@/components/shell/ShellMessage", () => ({
  ...realShell,
  useConnectionLost: () => lost,
}));
// The strip's own enter animation is motion's (happy-dom cancels it with an
// AbortError on unmount); its words are the real strip's.
const realStrip = {
  ...(await import("@/components/app/overlays/OfflineStrip")),
};
mock.module("@/components/app/overlays/OfflineStrip", () => ({
  ...realStrip,
  OfflineStrip: () =>
    lost ? <realStrip.OfflineStripView state="offline" /> : null,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MapPanel } = await import("./MapPanel");
const { MapDeskProvider } = await import("./map-desk");
const { forgetKeptPlaces } = await import("./kept-places");
type MapList = import("../hooks/useMapList").MapList;
type PlaceResult = import("../types").PlaceResult;
type Desk = Parameters<typeof MapDeskProvider>[0]["initial"];

const place = (id: string, name: string, lng = 0): PlaceResult =>
  ({
    id,
    name,
    primary_category: "cafe",
    categories: ["cafe"],
    location: { coordinates: [lng, 0] },
  }) as unknown as PlaceResult;

const BOUNDS = { west: -1, east: 1, south: -1, north: 1 };

const listOf = (over: Partial<MapList> = {}): MapList => ({
  places: [],
  counts: { coffee: 0, food: 0, bar: 0, other: 0 } as MapList["counts"],
  clustered: 0,
  inView: over.places?.length ?? 0,
  total: over.places?.length ?? 0,
  title: "In view",
  query: "",
  loading: false,
  failed: false,
  retry: noop,
  ranks: new Map(),
  listId: null,
  bar: null,
  bands: [],
  setBands: noop,
  kinds: [],
  setKinds: noop,
  mine: false,
  mineAvailable: true,
  setMine: noop,
  search: "",
  setSearch: noop,
  resetKey: 0,
  clearSearch: noop,
  globalSearch: false,
  setGlobalSearch: noop,
  listName: null,
  own: { points: [], loaded: true },
  beyond: { total: 0, edges: {} as MapList["beyond"]["edges"], points: [] },
  towns: [],
  bounds: BOUNDS,
  ...over,
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const mount = async (
  list: MapList,
  initial?: Desk,
  selectedId: string | null = null,
) => {
  await act(async () => {
    root.render(
      <MapDeskProvider initial={initial}>
        <MapPanel
          list={list}
          origin={null}
          theme="light"
          onThemeChange={noop}
          onOpen={noop}
          onAddPlace={noop}
          selectedId={selectedId}
        />
      </MapDeskProvider>,
    );
  });
};

const text = () => container.textContent ?? "";
const names = () =>
  Array.from(container.querySelectorAll('[data-slot="map-list-open"]')).map(
    (el) => el.textContent,
  );

beforeEach(() => {
  lost = false;
  forgetKeptPlaces();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.sessionStorage.clear();
});

const two = [place("a", "Alpha Café"), place("b", "Bravo Bar")];

describe("before the first answer (F-180)", () => {
  test("a map with no view yet shows the skeleton, not the empty state", async () => {
    await mount(listOf({ bounds: null }));
    assert.ok(container.querySelector('[aria-busy="true"]'));
    assert.doesNotMatch(text(), /No places in view/);
    assert.doesNotMatch(text(), /Add a place/);
    // No count while nothing has answered (DSB-15).
    assert.doesNotMatch(text(), /In view0/);
  });

  test("before your places frame the first view, an empty answer is still loading", async () => {
    // The default view answers before the map fits your places (measured
    // at 1280: "In view 0" for ~300 ms, then 25 rows).
    await mount(listOf({ own: { points: [], loaded: false } }));
    assert.ok(container.querySelector('[aria-busy="true"]'));
    assert.doesNotMatch(text(), /No places in view/);
  });

  test("while the map flies to your places, an empty answer is still loading", async () => {
    const own = {
      points: [{ id: "a", lat: 5, lng: 5, count: 1 }],
      loaded: true,
    } as unknown as MapList["own"];
    await mount(listOf({ own }));
    assert.ok(container.querySelector('[aria-busy="true"]'));
    assert.doesNotMatch(text(), /No places in view/);
    // Then the framed view answers: rows, and the opening is over.
    await mount(listOf({ own, places: two }));
    assert.deepEqual(names(), ["Alpha Café", "Bravo Bar"]);
    await mount(listOf({ own }));
    assert.match(text(), /No places in view/);
  });

  test("once the view has answered with nothing, the empty state shows", async () => {
    await mount(listOf());
    assert.match(text(), /No places in view/);
  });
});

describe("the Visited filter (F-77, FR-11)", () => {
  test("is a lit chip; an empty view says so, and Clear Visited clears it", async () => {
    let cleared = 0;
    await mount(
      listOf({
        visited: true,
        clearVisited: () => {
          cleared += 1;
        },
      }),
    );
    const chip = [
      ...container.querySelectorAll('[data-slot="filter-chip"]'),
    ].find((el) => el.textContent === "Visited");
    assert.equal(chip?.getAttribute("aria-pressed"), "true");
    assert.match(text(), /No visited places in view/);
    assert.doesNotMatch(text(), /No places in view/);
    const clear = [...container.querySelectorAll("button")].find(
      (el) => el.textContent === "Clear Visited",
    );
    await act(async () => clear?.click());
    await act(async () => (chip as HTMLElement | undefined)?.click());
    assert.equal(cleared, 2);
  });

  test("off, no Visited chip and the plain empty state", async () => {
    await mount(listOf());
    assert.doesNotMatch(text(), /Visited/);
    assert.match(text(), /No places in view/);
  });
});

describe("an empty list's map (F-186)", () => {
  const bar = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Empty list",
    meta: "Private",
    count: 0,
  } as unknown as NonNullable<MapList["bar"]>;

  test("draws only the head and the empty state with Add a place", async () => {
    await mount(listOf({ bar, listId: bar.id, bounds: null }));
    assert.match(text(), /No places on this list yet/);
    assert.ok(container.querySelector(`a[href="/tier-lists/${bar.id}?add=1"]`));
    assert.equal(
      container.querySelector('[data-slot="map-band-filters"]'),
      null,
    );
    assert.equal(container.querySelector('[aria-keyshortcuts="S"]'), null);
    assert.doesNotMatch(text(), /In view/);
  });
});

describe("offline (F-188)", () => {
  test("keeps the last places listed under the offline line", async () => {
    await mount(listOf({ places: two }));
    assert.deepEqual(names(), ["Alpha Café", "Bravo Bar"]);
    lost = true;
    await mount(listOf({ places: [] }));
    assert.deepEqual(names(), ["Alpha Café", "Bravo Bar"]);
    assert.match(text(), /Offline\. You can look, but not save/);
    assert.doesNotMatch(text(), /No places in view/);
  });

  test("F-278: offline, Home and back to Map (the panel mounts again) still lists the kept places", async () => {
    await mount(listOf({ places: two }));
    assert.deepEqual(names(), ["Alpha Café", "Bravo Bar"]);
    // Going Home unmounts the map route; offline, it mounts again on its
    // narrow first view, whose cached answer holds one place.
    await act(async () => root.unmount());
    root = createRoot(container);
    lost = true;
    await mount(listOf({ places: [two[1] ?? place("x", "x")] }));
    assert.deepEqual(names(), ["Alpha Café", "Bravo Bar"]);
    assert.match(text(), /Offline\. You can look, but not save/);
    assert.match(text(), /In view\s*2/);
  });

  test("R-476: the count stays what it was, and one line says how many are listed", async () => {
    await mount(listOf({ places: two, inView: 130, hasMore: true }));
    lost = true;
    await mount(listOf({ places: [] }));
    assert.match(text(), /In view\s*130/);
    assert.equal(
      container.querySelector('[data-slot="map-list-rest"]')?.textContent,
      "Offline, 2 of 130 are listed.",
    );
  });

  test("R-476: with every place listed there is no such line", async () => {
    await mount(listOf({ places: two }));
    lost = true;
    await mount(listOf({ places: [] }));
    assert.match(text(), /In view\s*2/);
    assert.equal(container.querySelector('[data-slot="map-list-rest"]'), null);
  });

  test("with nothing kept, says it is offline, never no places", async () => {
    lost = true;
    await mount(listOf({ places: [] }));
    assert.match(text(), /You’re offline/);
    assert.doesNotMatch(text(), /No places in view/);
  });

  test("offline from a cold load: the offline empty state, never a countless skeleton (F-249)", async () => {
    lost = true;
    // Nothing has answered: your places never load, the view never fills.
    await mount(
      listOf({ places: [], loading: true, own: { points: [], loaded: false } }),
    );
    assert.equal(container.querySelector('[aria-busy="true"]'), null);
    assert.match(text(), /You’re offline/);
    assert.match(text(), /come back/);
    assert.doesNotMatch(text(), /In view/);
  });
});

describe("the error state (F-287)", () => {
  test("a failed load draws the alert glyph above its line, as the board", async () => {
    await mount(listOf({ failed: true }));
    const alert = container.querySelector('[role="alert"]');
    assert.match(alert?.textContent ?? "", /Couldn’t load places/);
    const glyph = alert?.querySelector('[data-slot="map-error-glyph"] svg');
    assert.ok(glyph, "an alert glyph");
    assert.equal(glyph?.getAttribute("aria-hidden"), "true");
  });
});

describe("the loading chip and the skeleton agree (F-245)", () => {
  test("while the opening holds the skeleton, the map's chip shows", async () => {
    const { MapLoadingChip } = await import("../core/MapStatusPill");
    const own = {
      points: [{ id: "a", lng: 0, lat: 0, count: 1 }],
      loaded: true,
    };
    // The first answer is in (not loading) but empty, mid-flight to your
    // places: MapPanel holds the skeleton, so the chip must say so too.
    const list = listOf({ places: [], loading: false, own });
    await act(async () => {
      root.render(
        <MapDeskProvider>
          <MapPanel
            list={list}
            origin={null}
            theme="light"
            onThemeChange={noop}
            onOpen={noop}
            onAddPlace={noop}
          />
          <MapLoadingChip />
        </MapDeskProvider>,
      );
    });
    assert.ok(container.querySelector('[aria-busy="true"]'));
    assert.ok(container.querySelector('[data-slot="map-loading-chip"]'));
  });
});

describe("Recently added (F-189)", () => {
  test("orders the rows newest first, a place on no list last", async () => {
    const ranks = new Map([
      ["a", { rank: 1, band: 3 as const, addedAt: "2026-01-02T00:00:00Z" }],
      ["b", { rank: 2, band: 3 as const, addedAt: "2026-11-30T00:00:00Z" }],
    ]);
    await mount(listOf({ places: [place("c", "Cedar Café"), ...two], ranks }), {
      sort: "added",
    });
    assert.deepEqual(names(), ["Bravo Bar", "Alpha Café", "Cedar Café"]);
    assert.equal(
      container
        .querySelector('[aria-keyshortcuts="S"]')
        ?.getAttribute("aria-label"),
      "Sort: Recently added",
    );
  });
});

describe("rows name the place pane only while it is mounted (F-35)", () => {
  const controls = () =>
    Array.from(container.querySelectorAll('[data-slot="map-list-open"]')).map(
      (el) => el.getAttribute("aria-controls"),
    );

  test("no place open: no aria-controls", async () => {
    await mount(listOf({ places: two }));
    assert.deepEqual(controls(), [null, null]);
  });

  test("a place open: every row controls the pane", async () => {
    await mount(listOf({ places: two }), undefined, "a");
    assert.deepEqual(controls(), ["place-pane", "place-pane"]);
  });
});

describe("the list's foot past what it lists (W2-D3, FR-3)", () => {
  test("past the cap with no page to read, the foot says more than", async () => {
    await mount(listOf({ places: two, inView: 10_001, hasMore: false }));
    const foot = container.querySelector('[data-slot="map-list-rest"]');
    assert.equal(
      foot?.textContent,
      "More than 9,998 other places in view. Zoom in to list them.",
    );
  });
  test("while a later page can still be read, no foot", async () => {
    await mount(listOf({ places: two, inView: 10_001, hasMore: true }));
    assert.equal(container.querySelector('[data-slot="map-list-rest"]'), null);
  });
  test("every place listed, no foot", async () => {
    await mount(listOf({ places: two }));
    assert.equal(container.querySelector('[data-slot="map-list-rest"]'), null);
  });
});

describe("picking and sorting are where you can see them (MAP-20, MAP-21)", () => {
  const rows = [place("a", "Alpha"), place("b", "Beta")];

  test("a row's pick box is there before anything is picked", async () => {
    await mount(listOf({ places: rows }));
    const box = container.querySelector<HTMLElement>(
      '[aria-label="Pick Alpha"]',
    );
    assert.ok(box);
    await act(async () => box.click());
    assert.match(container.textContent ?? "", /1 picked/);
  });

  test("with touch the box shows at rest, on a 44 px target (VD-10)", async () => {
    await mount(listOf({ places: rows }));
    const box = container.querySelector('[aria-label="Pick Alpha"]');
    const classes = box?.className.split(" ") ?? [];
    for (const name of [
      "opacity-100",
      "pointer-events-auto",
      "size-5",
      // 20 px less its 1 px border, and 13 px past it each way.
      "before:-inset-3.25",
    ])
      assert.ok(classes.includes(`any-pointer-coarse:${name}`), name);
  });

  test("R-484: at rest the box has its own room, clear of the picture", async () => {
    await mount(listOf({ places: rows }));
    const box = container.querySelector('[aria-label="Pick Alpha"]');
    // 8 to 24 px in a row that starts its picture at 32.
    assert.match(box?.className ?? "", /(^| )left-2( |$)/);
    assert.match(box?.className ?? "", /(^| )size-4( |$)/);
    assert.match(box?.closest("li")?.className ?? "", /(^| )pl-8( |$)/);
  });

  test("the table is sorted by its headings alone", async () => {
    await mount(listOf({ places: rows }), { view: "table" });
    assert.ok(container.querySelector('[data-slot="map-table"]'));
    assert.doesNotMatch(container.textContent ?? "", /Sort/);
  });
});

describe("a filtered search on the desktop (MAP-1)", () => {
  test("offers to clear the filter", async () => {
    await mount(
      listOf({
        query: "lantern",
        kinds: ["coffee"],
        searchFilters: ["Coffee"],
      }),
    );
    assert.match(container.textContent ?? "", /in Coffee/);
    assert.match(container.textContent ?? "", /Clear filter/);
  });
});

test('R-486: the search field shows the "/" key, only while it is empty', async () => {
  await mount(listOf({ places: [place("a", "Alpha")] }));
  const hint = container.querySelector('[data-slot="search-key-hint"]');
  assert.equal(hint?.textContent, "/");
  assert.equal(hint?.getAttribute("aria-hidden"), "true");
  assert.match(hint?.className ?? "", /placeholder-shown/);
  assert.match(hint?.className ?? "", /pointer-events-none/);
});
