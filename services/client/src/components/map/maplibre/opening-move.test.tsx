/**
 * R-17: once the person has moved the map, nothing moves it but their own
 * tap. The renderer is the real one, over a map that only records its moves;
 * the reads and the overlays are stand-ins.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");

const nothing = () => null;
const noop = () => {};

/** The page's query: a camera (`?lat=&lng=&z=`) opens the map there. */
let address = "";

// ── A map that records where it is sent ─────────────────────────────────
type Move = { how: string; zoom?: number };
let moves: Move[] = [];
/** Each flight's padding, and each fit's. */
let paddings: unknown[] = [];
const map = {
  flyTo: (to: { zoom?: number; padding?: unknown }) => {
    moves.push({ how: "fly", zoom: to.zoom });
    paddings.push(to.padding);
  },
  fitBounds: (_: unknown, to: { padding?: unknown }) => {
    moves.push({ how: "fit" });
    paddings.push(to.padding);
  },
  easeTo: noop,
  panBy: () => moves.push({ how: "pan" }),
  zoomIn: noop,
  zoomOut: noop,
  once: noop,
  on: noop,
  off: noop,
  project: () => ({ x: 0, y: 0 }),
  getZoom: () => 14,
  getBearing: () => 0,
  getPitch: () => 0,
  getCenter: () => ({ lng: -93, lat: 45 }),
  getPadding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  getCanvas: () => document.createElement("canvas"),
  getContainer: () => document.body,
  getBounds: () => ({
    getNorth: () => 46,
    getSouth: () => 44,
    getEast: () => -92,
    getWest: () => -94,
  }),
};
type MapProps = {
  ref: React.Ref<unknown>;
  onLoad: () => void;
  onMoveStart: (event: { originalEvent?: unknown }) => void;
  onClick: (event: unknown) => void;
};
let mapProps: MapProps | null = null;
function FakeMap(props: MapProps) {
  mapProps = props;
  React.useImperativeHandle(props.ref, () => ({ ...map, getMap: () => map }));
  return null;
}
mock.module("react-map-gl/maplibre", () => ({
  Map: FakeMap,
  AttributionControl: nothing,
  Layer: nothing,
  Source: nothing,
  Marker: nothing,
  useMap: () => ({}),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: noop, replace: noop, prefetch: noop }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(address),
}));

// ── The reads ───────────────────────────────────────────────────────────
type Fix = { latitude: number; longitude: number };
let fix: Fix | null = null;
let own: { points: { lng: number; lat: number }[]; loaded: boolean };
const NOT_YET = { points: [], loaded: false };
/** Eight places up to 12 km east: zoom 14 does not hold them. */
const SPREAD = {
  points: Array.from({ length: 8 }, (_, i) => ({
    lng: -93 + (i + 1) * 0.02,
    lat: 45,
  })),
  loaded: true,
};
/** The linked list can't be opened (VB-8). */
let gone = false;
mock.module("../hooks/useMapList", () => ({
  useMapList: () => ({
    own,
    gone,
    places: [],
    towns: [],
    ranks: new Map(),
    kinds: [],
    query: "",
    clearSearch: noop,
    retry: noop,
  }),
}));
let requests = 0;
let permission = "prompt";
let failed: string | null = null;
let placing = false;
mock.module("../hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    location: fix,
    loading: false,
    error: failed,
    permission,
    requested: requests > 0,
    dismissed: true,
    request: () => {
      requests += 1;
      failed = null;
    },
    dismiss: noop,
  }),
}));
let opened: unknown[] = [];
let said: string[] = [];
const actions = new Proxy(
  {},
  {
    get: (_, name) =>
      name === "selectPlace"
        ? (place: unknown) => opened.push(place)
        : name === "setError"
          ? (words: string) => said.push(words)
          : noop,
  },
);
let selected: object | null = null;
mock.module("../hooks/useMapMachine", () => ({
  useMapCore: () => ({ isDarkMode: false }),
  useMapUI: () => ({
    selectedPlace: selected,
    isDrawerOpen: selected !== null,
    error: null,
  }),
  useMapActions: () => actions,
  useMapFilters: () => ({ selectedItemTypes: [], visitStatuses: [] }),
  useMapPinPlacement: () => ({ isPlacing: placing }),
  useMapData: () => ({ geocodeTarget: null }),
}));
let placeId: string | null = null;
let listId: string | null = null;
mock.module("../hooks/useMapSearchParams", () => ({
  useMapSearchParams: () => ({
    list: listId,
    placeId,
    tierLists: [],
    add: false,
    clearAdd: async () => {},
    setPlaceId: noop,
  }),
}));
mock.module("../hooks/useSearchParamsSync", () => ({
  useSearchParamsSync: noop,
}));
let answerPlace: (place: unknown) => void = noop;
const placeActions = {
  fetchPlaceByIdAction: () =>
    new Promise((resolve) => {
      answerPlace = resolve;
    }),
};
const realActions = await import("../actions");
mock.module("../actions", () => ({
  ...realActions,
  usePlaceActions: () => placeActions,
}));
const shownPanes: string[] = [];
const isManualSelectionRef = { current: false };
mock.module("../hooks/useMapPlaceSelection", () => ({
  useMapPlaceSelection: () => ({
    handleSelectPlace: (place: { id: string }) => shownPanes.push(place.id),
    handleCloseDrawer: noop,
    isManualSelectionRef,
  }),
}));
mock.module("../desktop/CheckedPicks", () => ({ CheckedPicks: nothing }));
mock.module("../../want-to-try/useWantToGoPlaceIds", () => ({
  useWantToGoPlaceIds: () => new Set(),
}));
const STOP = { id: "s1", location: { coordinates: [-93, 45] } };
let planOpen = false;
/** Places picked for a plan, and whether picking has begun. */
let picked: string[] = [];
let pickMode = false;
let toggled: string[] = [];
mock.module("../desktop/map-desk", () => ({
  refusePick: noop,
  isPicking: (desk: { picks: string[]; pickMode: boolean }) =>
    desk.picks.length > 0 || desk.pickMode,
  useMapDesk: () => ({
    picks: planOpen ? [STOP.id] : picked,
    pickMode,
    remember: noop,
    placeOf: () => (planOpen ? STOP : undefined),
    settlePicks: noop,
    hoveredId: null,
    planOpen,
    togglePick: (id: string) => {
      toggled.push(id);
      return true;
    },
    setHovered: noop,
    setPlanOpen: noop,
  }),
}));

// ── The overlays: the dock keeps what it is handed (the locate button) ──
mock.module("../core/MapPlaces", () => ({
  MapPlacesColumn: nothing,
  MapPlacesDock: ({ above }: { above: React.ReactNode }) => above,
}));
let cardList: (open: boolean) => void = noop;
let paneOpen = false;
mock.module("../core/PlaceQuickLook", () => ({
  PlaceQuickLook: (props: { onListOpenChange: typeof cardList }) => {
    cardList = props.onListOpenChange;
    return null;
  },
  quickLookFor: () => null,
}));
mock.module("../desktop/MapPlacePane", () => ({
  MapPlacePane: ({ open }: { open: boolean }) => {
    paneOpen = open;
    return null;
  },
}));
mock.module("../places/AddPlaceSheet", () => ({ AddPlaceSheet: nothing }));
mock.module("../places/PlanPanel", () => ({ PlanPanel: nothing }));
mock.module("./PlacesTileLayers", () => ({ PlacesTileLayers: nothing }));
mock.module("./SearchHitsLayer", () => ({ SearchHitsLayer: nothing }));
mock.module("./SelectedPlaceLayer", () => ({ SelectedPlaceLayer: nothing }));
mock.module("./UserLocationLayer", () => ({ UserLocationLayer: nothing }));

let wide = false;
window.matchMedia = ((query: string) => ({
  matches: wide && query.includes("min-width"),
  media: query,
  addEventListener: noop,
  removeEventListener: noop,
})) as unknown as typeof window.matchMedia;

// A phone's map, unless a test widens it: happy-dom lays nothing out.
let boxWidth = 390;
for (const [side, px] of [
  ["clientWidth", () => boxWidth],
  ["clientHeight", () => 700],
] as const) {
  Object.defineProperty(HTMLElement.prototype, side, { get: px });
}

const { MapLibreRenderer } = await import("./MapLibreRenderer");

const HOME: Fix = { latitude: 45, longitude: -93 };
let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
const draw = (cached: Fix | null = null) =>
  act(async () =>
    root.render(
      <MapLibreRenderer userId="me" cachedLocation={cached as never} />,
    ),
  );
const open = async (cached: Fix | null = null) => {
  await draw(cached);
  await act(async () => mapProps?.onLoad());
};
const drag = () =>
  act(async () => mapProps?.onMoveStart({ originalEvent: {} }));
const tapLocate = () =>
  act(async () =>
    container
      .querySelector<HTMLElement>('[aria-label="Go to my location"]')
      ?.click(),
  );

beforeEach(() => {
  moves = [];
  boxWidth = 390;
  fix = null;
  own = NOT_YET;
  requests = 0;
  opened = [];
  placeId = null;
  planOpen = false;
  picked = [];
  pickMode = false;
  toggled = [];
  shownPanes.length = 0;
  selected = null;
  wide = false;
  gone = false;
  paddings = [];
  listId = null;
  address = "";
  permission = "prompt";
  failed = null;
  placing = false;
  said = [];
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("the map a person has moved stays where they put it (R-17)", () => {
  test("untouched, it widens to your nearest places when they answer", async () => {
    await open(HOME);
    own = SPREAD;
    await draw(HOME);
    assert.equal(moves.length, 1);
    assert.ok((moves[0]?.zoom ?? 14) < 14);
  });

  test("dragged first, your places answering moves nothing", async () => {
    await open(HOME);
    await drag();
    own = SPREAD;
    await draw(HOME);
    assert.deepEqual(moves, []);
  });

  test("with no location, the fit to your places gives way too", async () => {
    await open();
    await drag();
    own = SPREAD;
    await draw();
    assert.deepEqual(moves, []);
  });

  test("the map's own moves are not the person's", async () => {
    await open(HOME);
    await act(async () => mapProps?.onMoveStart({}));
    own = SPREAD;
    await draw(HOME);
    assert.equal(moves.length, 1);
  });

  test("a first fix that comes after the drag does not pull it back", async () => {
    await open(HOME);
    await drag();
    fix = HOME;
    await draw(HOME);
    assert.deepEqual(moves, []);
  });

  test("Go to my location still moves it, at once or when the fix comes", async () => {
    await open(HOME);
    await drag();
    await tapLocate();
    assert.equal(requests, 1);
    assert.deepEqual(moves, []);
    fix = HOME;
    await draw(HOME);
    assert.equal(moves.length, 1);
    await drag();
    await tapLocate();
    assert.equal(moves.length, 2);
  });

  test("dragged again before the fix: the drag is the last word", async () => {
    await open(HOME);
    await drag();
    await tapLocate();
    await drag();
    fix = HOME;
    await draw(HOME);
    assert.deepEqual(moves, []);
  });
});

describe("Go to my location, tapped before there is one (R-31)", () => {
  const OPENINGS = {
    "a list's link": () => {
      listId = "l1";
    },
    "a camera in the address": () => {
      address = "lat=44&lng=-90&z=12";
    },
  };
  for (const [name, arrive] of Object.entries(OPENINGS)) {
    test(`on ${name}, the tap moves the map when the location comes, once`, async () => {
      arrive();
      await open();
      await tapLocate();
      assert.equal(requests, 1);
      assert.deepEqual(moves, []);
      fix = HOME;
      await draw();
      assert.deepEqual(moves, [{ how: "fly", zoom: 14 }]);
      // The watch goes on: walking about is not a tap.
      fix = { latitude: 45.1, longitude: -93 };
      await draw();
      assert.equal(moves.length, 1);
    });

    test(`on ${name}, a location nobody tapped for moves nothing`, async () => {
      arrive();
      await open();
      fix = HOME;
      await draw();
      assert.deepEqual(moves, []);
    });

    test(`on ${name}, a drag between the tap and the location cancels it`, async () => {
      arrive();
      await open();
      await tapLocate();
      await drag();
      fix = HOME;
      await draw();
      assert.deepEqual(moves, []);
    });
  }

  test("refused, then allowed later in the settings: no tap, no move", async () => {
    listId = "l1";
    await open();
    await tapLocate();
    permission = "denied";
    await draw();
    permission = "granted";
    fix = HOME;
    await draw();
    assert.deepEqual(moves, []);
  });

  test("your places answering with the location do not pull it off you", async () => {
    listId = "l1";
    await open();
    await tapLocate();
    fix = HOME;
    own = SPREAD;
    await draw();
    assert.deepEqual(
      moves.map((move) => move.how),
      ["fly"],
    );
  });

  test("while the location is awaited, the list's places are still fitted", async () => {
    listId = "l1";
    await open();
    await tapLocate();
    own = SPREAD;
    await draw();
    assert.deepEqual(moves, [{ how: "fit" }]);
  });
});

describe("the wait for a location ends (R-44)", () => {
  const KEPT = "lat=44&lng=-90&z=12";
  const late = async () => {
    fix = HOME;
    await draw();
  };
  const fails = async () => {
    failed = "Location request timed out";
    await draw();
  };

  test("timed out: it says so once, and a later location moves nothing", async () => {
    address = KEPT;
    await open();
    await tapLocate();
    assert.deepEqual(said, []);
    await fails();
    await draw();
    assert.equal(said.length, 1);
    assert.match(said[0] ?? "", /Couldn't find where you are/);
    await late();
    assert.deepEqual(moves, []);
  });

  test("the same on a map dragged before the tap", async () => {
    await open();
    await drag();
    await tapLocate();
    await fails();
    await late();
    assert.deepEqual(moves, []);
  });

  test("tapped again, it asks again and waits again", async () => {
    address = KEPT;
    await open();
    await tapLocate();
    await fails();
    await tapLocate();
    assert.equal(requests, 2);
    await late();
    assert.deepEqual(moves, [{ how: "fly", zoom: 14 }]);
  });

  test("a failure nobody waited for says nothing", async () => {
    await open();
    await fails();
    assert.deepEqual(said, []);
  });

  const OPENED = {
    "a place": () => {
      placeId = "p1";
    },
    "a list": () => {
      listId = "l2";
    },
    "Add a place": () => {
      placing = true;
    },
  };
  for (const [name, arrive] of Object.entries(OPENED)) {
    test(`${name} opened since the tap ends it`, async () => {
      address = KEPT;
      await open();
      await tapLocate();
      arrive();
      await draw();
      await late();
      assert.deepEqual(moves, []);
    });
  }
});

describe("Add a place opened before the first location (R-49)", () => {
  const YESTERDAY: Fix = { latitude: 40, longitude: -100 };
  const place = async () => {
    own = { points: [], loaded: true };
    await open(YESTERDAY);
    placing = true;
    await draw(YESTERDAY);
  };
  const found = async () => {
    fix = HOME;
    await draw(YESTERDAY);
  };

  test("the map still makes its own first flight to the person", async () => {
    await place();
    assert.deepEqual(moves, []);
    await found();
    assert.deepEqual(moves, [{ how: "fly", zoom: 14 }]);
  });

  test("not once the person has dragged the map to set the spot", async () => {
    await place();
    await drag();
    await found();
    assert.deepEqual(moves, []);
  });

  test("an opened place still counts as the person's move", async () => {
    own = { points: [], loaded: true };
    await open(YESTERDAY);
    placeId = "p1";
    await draw(YESTERDAY);
    await found();
    assert.deepEqual(moves, []);
  });
});

describe("a ?placeId= link gives way to the person's own move (R-17)", () => {
  const PLACE = { id: "p1", location: { coordinates: [-93.5, 45.2] } };
  const answer = () => act(async () => answerPlace(PLACE));

  test("untouched, it opens the place and flies to it", async () => {
    placeId = "p1";
    await open(HOME);
    await answer();
    assert.deepEqual(opened, [PLACE]);
    assert.deepEqual(moves, [{ how: "fly", zoom: 16 }]);
  });

  test("dragged while it loads, it opens the place and stays put", async () => {
    placeId = "p1";
    await open(HOME);
    await drag();
    await answer();
    assert.deepEqual(opened, [PLACE]);
    assert.deepEqual(moves, []);
  });

  test("dragged before the map was ready counts too", async () => {
    placeId = "p1";
    await draw(HOME);
    await drag();
    await act(async () => mapProps?.onLoad());
    await answer();
    assert.deepEqual(opened, [PLACE]);
    assert.deepEqual(moves, []);
  });

  test("a place opened after the drag (one just added) is flown to", async () => {
    await open(HOME);
    await drag();
    placeId = "p1";
    await draw(HOME);
    await answer();
    assert.deepEqual(moves, [{ how: "fly", zoom: 16 }]);
  });
});

test("VB-2: the flight to a place carries the padding it ends on", async () => {
  // The Add a place sheet's padding is easing off when the place just added is
  // flown to; a flight stops that ease, so without its own the place lands
  // off the top of a phone's map.
  placeId = "p1";
  await open(HOME);
  await act(async () =>
    answerPlace({ id: "p1", location: { coordinates: [-93.5, 45.2] } }),
  );
  assert.deepEqual(paddings, [{ top: 0, bottom: 0, left: 0, right: 0 }]);
});

test("VB-8: a list you can't open is the list page's own refusal", async () => {
  listId = "l-private";
  gone = true;
  await draw(HOME);
  const words = container.textContent ?? "";
  assert.match(words, /Can't open this page/);
  assert.match(words, /It's gone, or it isn't shared with you\./);
  assert.match(words, /Go home/);
  assert.doesNotMatch(words, /l-private/);
});

test("XC-3: the pane waits for the sheet the phone's card opened", async () => {
  // Turned wide with Add to a list open: a pane opened over the sheet would
  // take the Back that is the sheet's.
  selected = { id: "p1", name: "Spot", location: { coordinates: [-93, 45] } };
  wide = true;
  await open(HOME);
  assert.equal(paneOpen, true);
  await act(async () => cardList(true));
  assert.equal(paneOpen, false);
  await act(async () => cardList(false));
  assert.equal(paneOpen, true);
});

describe("R-585: a plan that comes back with its place pane", () => {
  const place = { id: "p1", location: { coordinates: [-93, 45] } };
  const paneOver = () => (paddings[0] as { left: number }).left > 390;

  test("is fitted beside the pane, which then moves nothing", async () => {
    wide = true;
    planOpen = true;
    placeId = "p1";
    boxWidth = 1440;
    await open();
    assert.deepEqual(moves, [{ how: "fit" }]);
    assert.ok(paneOver());
    await act(async () => answerPlace(place));
    assert.equal(opened.length, 1);
    assert.deepEqual(moves, [{ how: "fit" }]);
  });

  test("alone, it has the whole map", async () => {
    wide = true;
    planOpen = true;
    boxWidth = 1440;
    await open();
    assert.ok(!paneOver());
  });

  test("a place's link with no plan still comes into sight", async () => {
    wide = true;
    placeId = "p1";
    boxWidth = 1440;
    await open();
    await act(async () => answerPlace(place));
    assert.deepEqual(moves, [{ how: "pan" }]);
  });
});

describe("a click on a pin while a route is planned (R-614)", () => {
  const clickPin = (id: string, keys: { metaKey?: boolean } = {}) =>
    act(async () =>
      mapProps?.onClick({
        point: { x: 0, y: 0 },
        originalEvent: { metaKey: false, ctrlKey: false, ...keys },
        features: [
          {
            layer: { id: "place-pins" },
            properties: { id, name: "Demo Bar", category: "bar" },
            geometry: { type: "Point", coordinates: [-93, 45] },
          },
        ],
      }),
    );

  for (const [when, set] of [
    ["none is picked yet", () => (pickMode = true)],
    ["some are picked", () => (picked = ["p1", "p2"])],
    ["the plan is open", () => (planOpen = true)],
  ] as const)
    test(`picks it when ${when}`, async () => {
      wide = true;
      set();
      await open();
      await clickPin("p9");
      assert.deepEqual(toggled, ["p9"]);
      assert.deepEqual(shownPanes, []);
    });

  test("with no route planned it opens the place; ⌘-click still picks", async () => {
    wide = true;
    await open();
    await clickPin("p9");
    assert.deepEqual(shownPanes, ["p9"]);
    assert.deepEqual(toggled, []);
    await clickPin("p8", { metaKey: true });
    assert.deepEqual(toggled, ["p8"]);
  });
});
