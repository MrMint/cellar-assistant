import { describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { MapList } from "../hooks/useMapList";
import type { PlaceResult } from "../types";
import { MapPanel } from "./MapPanel";
import { MapPlacePane, positionWords } from "./MapPlacePane";
import { MapSortPopover } from "./MapSortPopover";
import { MapDeskProvider, positionIn, togglePickIn } from "./map-desk";
import { PickBar } from "./PickBar";
import { PlaceTable, sortTable } from "./PlaceTable";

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

const place = (id: string, name: string, lng = 0): PlaceResult =>
  ({
    id,
    name,
    primary_category: "cafe",
    categories: ["cafe"],
    location: { coordinates: [lng, 0] },
  }) as unknown as PlaceResult;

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
  bounds: null,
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

const panel = (
  list: MapList,
  initial?: Parameters<typeof MapDeskProvider>[0]["initial"],
) =>
  renderToStaticMarkup(
    <MapDeskProvider initial={initial}>
      <MapPanel
        list={list}
        origin={null}
        theme="light"
        onThemeChange={noop}
        onOpen={noop}
        onAddPlace={noop}
      />
    </MapDeskProvider>,
  );

const two = [place("a", "Alpha Café"), place("b", "Bravo Bar")];

describe("MapPanel (Map-desktop places)", () => {
  it("is 400 wide, headed Map with List / Table and the six chips, no All", () => {
    const html = panel(listOf({ places: two, inView: 2 }));
    expect(html).toContain("w-100");
    expect(html).toContain(">Map</h2>");
    expect(html).toContain('aria-label="View"');
    expect(html).not.toMatch(/>All</);
    expect(html).not.toContain("Everywhere");
    for (const chip of ["Mine", "Coffee", "Food", "Bar", "Beer", "Wine"]) {
      expect(html).toContain(chip);
    }
    // F-117: no position here, so Nearest falls back to Name.
    expect(html).toContain('aria-label="Sort: Name"');
  });

  it("shows no count while loading (DSB-15)", () => {
    const html = panel(listOf({ loading: true, inView: 0 }));
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toMatch(/In view<\/h2><span[^>]*>0/);
  });

  it("says when the search finds nothing (DSB-16)", () => {
    const html = panel(listOf({ query: "zzq", search: "zzq" }));
    expect(html).toContain("No place called “zzq”");
    expect(html).toContain("Search Google Maps");
    expect(html).toContain("Add a place");
  });

  it("offers Try again when the places fail", () => {
    const html = panel(listOf({ failed: true }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Try again");
  });

  it("heads a list's map with back, its name and N of M (DSB-21)", () => {
    const html = panel(
      listOf({ places: two, inView: 2, bar: barOf(14), listId: barOf(14).id }),
    );
    expect(html).toContain('aria-label="Back to A list"');
    expect(html).toContain("A list");
    expect(html).toContain("2 of 14");
    expect(html).toContain('data-slot="map-band-filters"');
    expect(html).not.toContain('aria-label="View"');
  });

  it("an empty list's map offers Add a place to the list (DSB-22)", () => {
    const html = panel(listOf({ bar: barOf(0), listId: barOf(0).id }));
    expect(html).toContain("No places on this list yet");
    expect(html).toContain(`/tier-lists/${barOf(0).id}?add=1`);
  });

  it("widens to 760 with a table in table view (DSB-23)", () => {
    const html = panel(listOf({ places: two, inView: 2 }), { view: "table" });
    expect(html).toContain("w-190");
    expect(html).toContain('aria-label="Places in view"');
    expect(html).toContain('aria-sort="ascending"');
  });

  it("shows checkboxes and the pick bar while places are picked (DSB-24)", () => {
    const html = panel(listOf({ places: two, inView: 2 }), { picks: ["a"] });
    expect(html).toContain('aria-label="Pick Alpha Café"');
    expect(html).toContain(", picked");
    expect(html).toContain(", not picked");
    expect(html).toContain('aria-label="Picked places"');
    expect(html).toContain("1 picked");
    expect(html).toContain("Plan a route");
  });
});

describe("map-desk picks", () => {
  it("toggles, and refuses past ten", () => {
    expect(togglePickIn([], "a")).toEqual(["a"]);
    expect(togglePickIn(["a"], "a")).toEqual([]);
    const ten = Array.from({ length: 10 }, (_, n) => `p${n}`);
    expect(togglePickIn(ten, "x")).toBeNull();
  });

  it("places a pane in the panel's order", () => {
    expect(positionIn(["a", "b", "c"], "b")).toEqual({ index: 2, total: 3 });
    expect(positionIn(["a"], "z")).toBeNull();
  });
});

describe("PlaceTable", () => {
  it("sorts by name both ways, blanks last", () => {
    const rows = [place("b", "Bravo"), place("a", "alpha")];
    const sort = (direction: "asc" | "desc") =>
      sortTable(rows, { column: "name", direction }, null, new Map()).map(
        (p) => p.id,
      );
    expect(sort("asc")).toEqual(["a", "b"]);
    expect(sort("desc")).toEqual(["b", "a"]);
    const byRank = sortTable(
      rows,
      { column: "rank", direction: "desc" },
      null,
      new Map([["a", { rank: 1, band: 5 }]]) as never,
    ).map((p) => p.id);
    expect(byRank).toEqual(["a", "b"]);
  });

  it("names its columns, Added last (F-190)", () => {
    const html = renderToStaticMarkup(
      <PlaceTable
        places={two}
        origin={null}
        ranks={new Map()}
        selectedId={null}
        openId="a"
        hoveredId={null}
        isPicked={() => false}
        onOpen={noop}
        onPick={noop}
        onHover={noop}
      />,
    );
    for (const col of ["#", "Name", "Kind", "Band", "Distance", "Added"]) {
      expect(html).toContain(`>${col}`);
    }
    expect(html.indexOf(">Distance")).toBeLessThan(html.indexOf(">Added"));
    expect(html).toContain('aria-current="true"');
  });
});

describe("MapSortPopover", () => {
  it("names its order and key", () => {
    const html = renderToStaticMarkup(
      <MapSortPopover value="rank" onValueChange={noop} />,
    );
    expect(html).toContain('aria-label="Sort: By rank"');
    expect(html).toContain('aria-keyshortcuts="S"');
    expect(html).toContain('aria-haspopup="listbox"');
  });
});

describe("PickBar", () => {
  it("draws nothing with no picks", () => {
    expect(
      renderToStaticMarkup(
        <MapDeskProvider>
          <PickBar />
        </MapDeskProvider>,
      ),
    ).toBe("");
  });
});

describe("MapPlacePane (MC-placepane)", () => {
  it("heads with previous, next, where it sits, the page and close", () => {
    const html = renderToStaticMarkup(
      <MapPlacePane
        placeId="p1"
        fromListId="l1"
        position={{ index: 3, total: 14 }}
        onPrevious={noop}
        onClose={noop}
      >
        <p>content</p>
      </MapPlacePane>,
    );
    expect(html).toContain('aria-label="Previous place"');
    expect(html).toContain('aria-label="Next place"');
    expect(html).toContain("3 of 14 in view");
    expect(html).toContain('href="/places/p1?list=l1"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain("<p>content</p>");
    expect(html).toContain("w-110");
  });

  it("draws nothing when closed", () => {
    expect(
      renderToStaticMarkup(
        <MapPlacePane placeId="p1" open={false} onClose={noop} />,
      ),
    ).toBe("");
  });

  it("words its position", () => {
    expect(positionWords({ index: 3, total: 113 }, "By rank")).toBe(
      "3 of 113 · By rank",
    );
  });
});
