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
  const state = { resolver: null as Resolver, missingListeners: 0 };
  const map = {
    state,
    images,
    setMissingStyleImageResolver(resolver: Resolver) {
      state.resolver = resolver;
      return map;
    },
    on(type: string) {
      if (type === "styleimagemissing") state.missingListeners += 1;
      return map;
    },
    off(type: string) {
      if (type === "styleimagemissing") state.missingListeners -= 1;
      return map;
    },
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
