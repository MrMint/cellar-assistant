/**
 * F-175: the map's pins are drawn on demand, and MapLibre 6 lays out a
 * sprite only if it is there when its missing-image resolver returns. A
 * `styleimagemissing` listener's `addImage` comes too late for the request
 * that asked, so every pin logged "Image … could not be loaded". The layers
 * register a resolver that adds our sprites at once, and take it off when
 * they go. MapLibre and the canvas drawing are stubbed.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Resolver = ((id: string) => void | Promise<void>) | null;

/** The parts of a MapLibre map the layers touch, recording images. */
const fakeMap = () => {
  const images = new Map<string, unknown>();
  const state = {
    resolver: null as Resolver,
    missingListeners: 0,
    moveend: [] as Array<() => void>,
    camera: { west: 9, east: 11, north: 47, south: 45, zoom: 9 },
  };
  const map = {
    state,
    images,
    setMissingStyleImageResolver(resolver: Resolver) {
      state.resolver = resolver;
      return map;
    },
    on(type: string, listener?: () => void) {
      if (type === "styleimagemissing") state.missingListeners += 1;
      if (type === "moveend" && listener) state.moveend.push(listener);
      return map;
    },
    off(type: string, listener?: () => void) {
      if (type === "styleimagemissing") state.missingListeners -= 1;
      if (type === "moveend")
        state.moveend = state.moveend.filter((l) => l !== listener);
      return map;
    },
    getBounds: () => ({
      getWest: () => state.camera.west,
      getEast: () => state.camera.east,
      getNorth: () => state.camera.north,
      getSouth: () => state.camera.south,
    }),
    getZoom: () => state.camera.zoom,
    hasImage: (id: string) => images.has(id),
    addImage: (id: string, data: unknown) => images.set(id, data),
    updateImage: (id: string, data: unknown) => images.set(id, data),
    listImages: () => [...images.keys()],
    getSource: () => undefined,
    isSourceLoaded: () => false,
    querySourceFeatures: () => [],
    setFeatureState: () => {},
  };
  return map;
};

let current = fakeMap();

mock.module("react-map-gl/maplibre", () => ({
  useMap: () => ({ current: { getMap: () => current } }),
  Source: () => null,
  Layer: () => null,
}));
mock.module("./pin-draw", () => ({
  PIN_PIXEL_RATIO: 2,
  drawPin: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { PlacesTileLayers } = await import("./PlacesTileLayers");
const { mapPalette } = await import("./palette");
const { notePlacesTile, placesTileFilterTimedOut, placesTileViewOf } =
  await import("./tiles");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  current = fakeMap();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = () =>
  act(async () =>
    root.render(
      <PlacesTileLayers
        filters={{} as never}
        kinds={[]}
        wantToGo={new Set()}
        palette={mapPalette("light")}
        selectedId={null}
        bounds={null}
        onView={() => {}}
      />,
    ),
  );

describe("PlacesTileLayers' sprites (F-175)", () => {
  test("a missing pin is added by the resolver, before it returns", async () => {
    await render();
    const resolver = current.state.resolver;
    assert.ok(resolver, "the layers set a missing-image resolver");
    for (const id of [
      "ca-cluster:18",
      "ca-cluster:1200000",
      "ca-rank:3:beer:5",
      // FR-2: band 0 draws your place too.
      "ca-rank:0:coffee:12",
      "ca-place:bar",
      "ca-place:hotel",
      "ca-place:other",
      "ca-lit~ca-rank:5:shop:1",
      "ca-badge:want",
    ]) {
      await resolver(id);
      assert.ok(current.images.has(id), `${id} is there when it returns`);
    }
  });

  test("a name that is not ours is left alone", async () => {
    await render();
    await current.state.resolver?.("road-shield");
    assert.equal(current.images.has("road-shield"), false);
  });

  test("the resolver goes with the layers", async () => {
    await render();
    await act(async () => root.unmount());
    root = createRoot(container);
    assert.equal(current.state.resolver, null);
  });
});

describe("PlacesTileLayers' on-screen tiles (C2-3)", () => {
  const tileUrl = (z: number, x: number, y: number) =>
    `http://localhost/api/tiles/places/${z}/${x}/${y}.mvt`;

  test("the notice follows the camera: on over a timed-out tile, off when it pans away", async () => {
    await render();
    const view = placesTileViewOf(current.state.camera, 9);
    notePlacesTile(tileUrl(9, view.x0, view.y0), true);
    assert.equal(placesTileFilterTimedOut(), true);
    current.state.camera = {
      west: -40,
      east: -38,
      north: 1,
      south: -1,
      zoom: 9,
    };
    await act(async () => {
      for (const l of current.state.moveend) l();
    });
    assert.equal(placesTileFilterTimedOut(), false, "panned to the sea");
  });

  test("a map that goes forgets every noted tile", async () => {
    await render();
    const view = placesTileViewOf(current.state.camera, 9);
    notePlacesTile(tileUrl(9, view.x0, view.y0), true);
    assert.equal(placesTileFilterTimedOut(), true);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    assert.equal(placesTileFilterTimedOut(), false);
  });
});
