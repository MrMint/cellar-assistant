/**
 * VL-3: the Add a place dialog's pin follows a first location that comes
 * late, as the phone's does, until the person drags the map under it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Handler = () => void;
let map: FakeMap;
class FakeMap {
  handlers = new Map<string, Handler>();
  center: [number, number];
  constructor({ center }: { center: [number, number] }) {
    this.center = center;
    map = this;
  }
  on(name: string, handler: Handler) {
    this.handlers.set(name, handler);
  }
  once() {}
  resize() {}
  remove() {}
  getCenter() {
    return { lng: this.center[0], lat: this.center[1] };
  }
  jumpTo({ center }: { center: [number, number] }) {
    this.center = center;
    this.handlers.get("moveend")?.();
  }
  drag(center: [number, number]) {
    this.handlers.get("dragstart")?.();
    this.center = center;
    this.handlers.get("moveend")?.();
  }
}
mock.module("maplibre-gl", () => ({ Map: FakeMap, setWorkerUrl: () => {} }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddPlaceMapStrip } = await import("./AddPlaceMapStrip");

let root: ReturnType<typeof createRoot>;
let moves: object[] = [];
const at = async (latitude: number, longitude: number) => {
  await act(async () => {
    root.render(
      <AddPlaceMapStrip
        start={{ latitude, longitude }}
        onMove={(point) => moves.push(point)}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
};
beforeEach(() => {
  moves = [];
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(async () => root.unmount()));

test("a late first location moves the pin, and is no move of the person's", async () => {
  await at(43, -89);
  await at(45, -93);
  assert.deepEqual(map.center, [-93, 45]);
  assert.deepEqual(moves, []);
});

test("once dragged, the spot is the person's", async () => {
  await at(43, -89);
  map.drag([-89.1, 43.1]);
  await at(45, -93);
  assert.deepEqual(map.center, [-89.1, 43.1]);
  assert.deepEqual(moves, [{ latitude: 43.1, longitude: -89.1 }]);
});
