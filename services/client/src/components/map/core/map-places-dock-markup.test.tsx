import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { MapList } from "../hooks/useMapList";
import { MapDock } from "./MapDock";
import { isEmptyListMap, MapPlacesDock } from "./MapPlaces";

const noop = () => {};

const listOf = (over: Partial<MapList> = {}): MapList => ({
  places: [],
  counts: { coffee: 0, food: 0, bar: 0, other: 0 } as MapList["counts"],
  clustered: 0,
  inView: 0,
  total: 0,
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
  mineAvailable: false,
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
  ...over,
});

type Bar = NonNullable<MapList["bar"]>;
const barOf = (count: number) =>
  ({
    id: "11111111-1111-4111-8111-111111111111",
    name: "A list",
    meta: "Private",
    count,
  }) as unknown as Bar;

const dock = (list: MapList, detent: "peek" | "rest" | "full" = "rest") =>
  renderToStaticMarkup(
    <MapPlacesDock
      list={list}
      origin={null}
      theme="light"
      onThemeChange={noop}
      onOpen={noop}
      onAddPlace={noop}
      onShowPoints={noop}
      mapHeight={780}
      detent={detent}
      onDetentChange={noop}
      hidden={false}
    />,
  );

/** The dock's head: the markup between the grabber and the scrolled body. */
const headOf = (markup: string) => {
  const start = markup.indexOf('data-slot="map-dock"');
  const body = markup.indexOf("overscroll-contain", start);
  return markup.slice(start, body);
};

describe("the town chips row (H5-156 / F-144, Map board places)", () => {
  const towns: MapList["towns"] = [
    {
      town: "Northtown",
      count: 3,
      fit: true,
      turn: 0,
      points: [],
      label: "+3",
      aria: "3 places more in Northtown, fit them all in view",
    },
    {
      town: "Southtown",
      count: 12,
      fit: false,
      turn: 180,
      points: [],
      label: "12",
      aria: "12 places in Southtown, move the map there",
    },
  ];

  it("docks over the top of the map, one chip per town, never the old beyond chip", () => {
    const markup = dock(listOf({ towns }), "peek");
    const top = markup.slice(
      markup.indexOf('data-slot="map-top"'),
      markup.indexOf('data-slot="map-dock"'),
    );
    expect(top).toContain('data-slot="map-towns"');
    expect(top.match(/data-slot="map-town"/g)?.length).toBe(2);
    expect(top).toContain('aria-label="3 places more in Northtown');
    expect(top).toContain("rotate(180deg)");
    expect(markup).not.toContain("beyond this view<");
    expect(markup).not.toContain('data-slot="map-beyond"');
  });

  it("is absent with nothing beyond, and on an empty list's map", () => {
    expect(dock(listOf(), "peek")).not.toContain("map-towns");
    const empty = listOf({ towns, bar: barOf(0) });
    expect(isEmptyListMap(empty)).toBe(true);
    expect(dock(empty, "peek")).not.toContain("map-towns");
  });
});

describe("an empty list's map (F-66, Map board list-map-empty)", () => {
  it("is a list map whose list has loaded with nothing on it", () => {
    expect(isEmptyListMap(listOf({ bar: barOf(0) }))).toBe(true);
    expect(isEmptyListMap(listOf({ bar: barOf(0), loading: true }))).toBe(
      false,
    );
    expect(isEmptyListMap(listOf({ bar: barOf(0), failed: true }))).toBe(false);
    expect(isEmptyListMap(listOf({ bar: barOf(3) }))).toBe(false);
    expect(isEmptyListMap(listOf())).toBe(false);
  });

  it("draws the empty frame with a solid Add a place, never 'In view 0 of 0'", () => {
    const markup = dock(listOf({ bar: barOf(0) }));
    expect(markup).toContain('data-slot="map-list-empty"');
    expect(markup).toContain("No places on this list yet");
    expect(markup).toContain(`/tier-lists/${barOf(0).id}?add=1`);
    expect(markup).not.toContain("In view");
    expect(markup).not.toContain("Show list");
  });
});

describe("the list map's bar (F-67)", () => {
  it("ends with Map options (⋯)", () => {
    const markup = dock(listOf({ bar: barOf(4) }));
    const bar = markup.slice(
      markup.indexOf('data-slot="map-list-bar"'),
      markup.indexOf("</header>"),
    );
    expect(bar).toContain('aria-label="Map options"');
  });
});

describe("the dock's head at peek (F-72, Map board places)", () => {
  it("carries the kind chips under the search, so peek shows them", () => {
    const head = headOf(dock(listOf()));
    expect(head).toContain("Search places");
    expect(head).toContain('aria-pressed="false"');
  });

  it("a list map's head carries its band chips (F-67)", () => {
    const head = headOf(dock(listOf({ bar: barOf(4) })));
    expect(head).toContain("In view");
    expect(head).toContain("Outstanding");
  });
});

describe("a full dock (F-69, Map board search-none)", () => {
  const withDetent = (detent: "peek" | "rest" | "full") =>
    renderToStaticMarkup(
      <MapDock
        mapHeight={780}
        detent={detent}
        onDetentChange={noop}
        head={<span />}
        above={<span data-slot="map-locate" />}
      >
        <span />
      </MapDock>,
    );

  it("puts the locate disc away, so nothing floats over the strip of map", () => {
    expect(withDetent("full")).toContain("data-slot=map-locate]]:hidden");
    expect(withDetent("rest")).not.toContain("data-slot=map-locate]]:hidden");
  });
});

describe("the dock as the Toaster's bottom bar (F-70, Places-Place gone)", () => {
  it("declares its height, so a toast floats above it; put away, it doesn't", async () => {
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
    const registered = GlobalRegistrator.isRegistered;
    if (!registered)
      GlobalRegistrator.register({ url: "http://localhost/map" });
    try {
      const { createRoot } = await import("react-dom/client");
      const { act } = await import("react");
      const { BOTTOM_BAR_ATTRIBUTE } =
        await import("@/components/app/toastLayer");
      (
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      ).IS_REACT_ACT_ENVIRONMENT = true;
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      const render = (hidden: boolean) =>
        act(() =>
          root.render(
            <MapDock
              mapHeight={780}
              detent="peek"
              onDetentChange={noop}
              head={<span />}
              hidden={hidden}
            >
              <span />
            </MapDock>,
          ),
        );
      await render(false);
      const section = host.querySelector('[data-slot="map-dock"]');
      expect(
        Number(section?.getAttribute(BOTTOM_BAR_ATTRIBUTE)),
      ).toBeGreaterThan(0);
      expect(host.style.getPropertyValue("--map-dock-edge")).not.toBe("");
      await render(true);
      expect(section?.hasAttribute(BOTTOM_BAR_ATTRIBUTE)).toBe(false);
      expect(host.style.getPropertyValue("--map-dock-edge")).toBe("0px");
      await act(() => root.unmount());
      host.remove();
    } finally {
      if (!registered) await GlobalRegistrator.unregister();
    }
  });
});

describe("a list map's one count line (VQ-14)", () => {
  const place = {
    id: "p1",
    name: "Corner Bar",
    primary_category: "pub",
    categories: ["pub"],
    location: { coordinates: [-89, 43] },
  } as unknown as MapList["places"][number];
  const list = listOf({ bar: barOf(1), places: [place], inView: 1 });
  const count = (markup: string) => markup.match(/>In view</g)?.length;

  it("at peek the head counts and offers the list", () => {
    const markup = dock(list, "peek");
    expect(count(markup)).toBe(1);
    expect(markup).toContain("Show list");
  });

  it.each(["rest", "full"] as const)(
    "at %s the head alone counts, and offers no list",
    (detent) => {
      // The dock opens where it was left: the asked detent comes by an effect.
      const markup = renderToStaticMarkup(
        <MapPlacesDock
          list={list}
          origin={null}
          theme="light"
          onThemeChange={noop}
          onOpen={noop}
          onAddPlace={noop}
          onShowPoints={noop}
          mapHeight={780}
          detent={detent}
          startDetent={detent}
          onDetentChange={noop}
          hidden={false}
        />,
      );
      expect(markup).toContain("Corner Bar");
      expect(count(markup)).toBe(1);
      expect(markup).not.toContain("Show list");
    },
  );
});
