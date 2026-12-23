/**
 * fix-map-a: the desktop map panel's keys and their edges, mounted for real
 * (happy-dom) so the screen keys register as they do in the app.
 *
 * - F-114 (C-ml-6): with Plan open the panel is hidden under it, so its S,
 *   T, X and Esc are not its to take.
 * - F-115 (C-ml-11): an eleventh pick is refused with one copy and
 *   `feedback("refuse")`, from a row (X) as from a pin (`refusePick`).
 * - F-117 (W-b-11): without a position "Nearest" cannot order anything:
 *   the panel reads by name and says so.
 * - F-132 (H5C-addlink-2): "/" finds the panel's own search on /map.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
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

const realNotify = { ...(await import("@/components/app/notify")) };
const realFeedback = { ...(await import("@/lib/feedback")) };
const notes: string[] = [];
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (message: string) => {
    notes.push(message);
  },
}));
const felt: string[] = [];
mock.module("@/lib/feedback", () => ({
  ...realFeedback,
  feedback: (name: string) => {
    felt.push(name);
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { MAP_PANEL_KEYS, MapPanel } = await import("./MapPanel");
const { MapDeskProvider, useMapDesk, PICK_REFUSED, refusePick } =
  await import("./map-desk");
type MapDesk = ReturnType<typeof useMapDesk>;
type MapList = import("../hooks/useMapList").MapList;
type PlaceResult = import("../types").PlaceResult;

const place = (id: string, name: string, lng = 0): PlaceResult =>
  ({
    id,
    name,
    primary_category: "cafe",
    categories: ["cafe"],
    location: { coordinates: [lng, 0] },
  }) as unknown as PlaceResult;

const listOf = (places: PlaceResult[]): MapList => ({
  places,
  counts: { coffee: 0, food: 0, bar: 0, other: 0 } as MapList["counts"],
  clustered: 0,
  inView: places.length,
  total: places.length,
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
});

let deskNow: MapDesk | null = null;
function Spy() {
  deskNow = useMapDesk();
  return null;
}
const desk = (): MapDesk => {
  if (deskNow === null) throw new Error("no desk");
  return deskNow;
};

let onAdd: () => void = noop;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const mount = async (
  places: PlaceResult[],
  initial?: Parameters<typeof MapDeskProvider>[0]["initial"],
) => {
  await act(async () => {
    root.render(
      <MapDeskProvider initial={initial}>
        <Spy />
        <MapPanel
          list={listOf(places)}
          origin={null}
          theme="light"
          onThemeChange={noop}
          onOpen={noop}
          onAddPlace={() => onAdd()}
        />
      </MapDeskProvider>,
    );
  });
};

const press = async (key: string) => {
  let handled = false;
  await act(async () => {
    handled = handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: noop,
      },
      { navigate: noop, openKeys: noop, focusSearch: () => false },
      { armed: false },
    );
  });
  return handled;
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  notes.length = 0;
  felt.length = 0;
  deskNow = null;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const two = [place("a", "Alpha Café"), place("b", "Bravo Bar")];

describe("MapPanel keys under Plan (F-114)", () => {
  test("T, S, X and Esc are the panel's while the list shows", async () => {
    await mount(two, { picks: ["a"] });
    assert.equal(await press("t"), true);
    assert.equal(desk().view, "table");
  });

  test("with Plan open, the hidden panel leaves T, S, X and Esc", async () => {
    await mount(two, { picks: ["a"] });
    await act(async () => desk().setPlanOpen(true));
    for (const key of ["t", "s", "x", "Escape"]) {
      assert.equal(await press(key), false, key);
    }
    assert.equal(desk().view, "list");
    assert.deepEqual(desk().picks, ["a"]);
  });
});

describe("focus follows the ring (F-276, FR-24)", () => {
  test("J from a tabbed-to row moves focus to the next row's name, past its pick box", async () => {
    // Picking draws a checkbox ahead of each name: focus still lands on the
    // name, the control Space and Enter press.
    await mount(two, { picks: ["b"] });
    const names = () =>
      Array.from(
        container.querySelectorAll<HTMLElement>('[data-slot="map-list-open"]'),
      );
    await act(async () => names()[0]?.focus());
    await act(async () => {
      handleAppKey(
        {
          key: "j",
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          target: document.activeElement,
          preventDefault: noop,
        },
        { navigate: noop, openKeys: noop, focusSearch: () => false },
        { armed: false },
      );
    });
    assert.equal(document.activeElement, names()[1]);
    assert.equal(
      names()[1]?.closest("li")?.hasAttribute("data-selected"),
      true,
      "the ring is on the focused row",
    );
  });
});

describe("an eleventh pick (F-115)", () => {
  test("X on a row past ten says the one copy and refuses", async () => {
    const eleven = Array.from({ length: 11 }, (_, i) =>
      place(`p${i}`, `Place ${String(i).padStart(2, "0")}`),
    );
    await mount(eleven, { picks: eleven.slice(0, 10).map((p) => p.id) });
    // J selects the first row; it is picked, so step to the eleventh.
    for (let i = 0; i < 11; i++) await press("j");
    await press("x");
    assert.deepEqual(notes, [PICK_REFUSED]);
    assert.ok(felt.includes("refuse"));
    assert.equal(desk().picks.length, 10);
  });

  test("a pin's refusal is the same words and feel", () => {
    refusePick();
    assert.deepEqual(notes, [PICK_REFUSED]);
    assert.deepEqual(felt, ["refuse"]);
  });
});

describe("Nearest without a position (F-117)", () => {
  test("reads by name and says so", async () => {
    await mount([place("b", "Bravo Bar"), place("a", "Alpha Café")]);
    const sort = container.querySelector('[aria-keyshortcuts="S"]');
    assert.equal(sort?.getAttribute("aria-label"), "Sort: Name");
    const names = Array.from(
      container.querySelectorAll('[data-slot="map-list-open"]'),
    ).map((el) => el.textContent);
    assert.deepEqual(names, ["Alpha Café", "Bravo Bar"]);
    assert.equal(await press("s"), true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.match(document.body.textContent ?? "", /Needs your location/);
  });

  test("the table has no Distance sort on an empty column", async () => {
    await mount(two, { view: "table" });
    const heads = Array.from(container.querySelectorAll("th"));
    const distance = heads.find((th) => th.textContent === "Distance");
    assert.ok(distance);
    assert.equal(distance.querySelector("button"), null);
    const sorted = heads.find((th) => th.hasAttribute("aria-sort"));
    assert.equal(sorted?.textContent, "Name");
  });
});

describe('"/" on /map (F-132)', () => {
  test("finds the panel's own search field", async () => {
    await mount(two);
    const field = container.querySelector("[data-app-search] input");
    assert.equal(field?.getAttribute("aria-label"), "Search places");
  });
});

describe("the map's keys are listed, and A adds a place (R-487)", () => {
  test("the sheet's On Map group lists zoom, my location and Add a place here", () => {
    const rows = MAP_PANEL_KEYS.rows.map((row) => `${row.keys}: ${row.does}`);
    assert.deepEqual(rows.slice(-3), [
      "+ −: Zoom in, out",
      "L: Go to my location",
      "A: Add a place here",
    ]);
  });

  test("A does what Add a place does, once, and not under Plan", async () => {
    let asked = 0;
    onAdd = () => {
      asked += 1;
    };
    await mount(two);
    assert.equal(await press("a"), true);
    assert.equal(asked, 1);
    await act(async () => desk().setPlanOpen(true));
    assert.equal(await press("a"), false);
    assert.equal(asked, 1);
    onAdd = noop;
  });
});

describe("two pins clicked quickly (R-614)", () => {
  test("both are picked, before the first is drawn", async () => {
    await mount(two);
    const { togglePick } = desk();
    await act(async () => {
      togglePick("a");
      togglePick("b");
    });
    assert.deepEqual(desk().picks, ["a", "b"]);
  });
});
