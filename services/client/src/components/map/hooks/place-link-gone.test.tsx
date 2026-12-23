/**
 * R-580: `/map?placeId=` of a place that is gone says so, as the place page
 * does, and the address lets go of it. A read that failed says nothing: the
 * place may be there.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map?placeId=p1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let answer: "gone" | null = "gone";
let said: string[] = [];
let written: (string | null)[] = [];
const actions = { fetchPlaceByIdAction: async () => answer };
const params = {
  placeId: "p1",
  setPlaceId: async (id: string | null) => {
    written.push(id);
  },
};
mock.module("../actions", () => ({ usePlaceActions: () => actions }));
mock.module("./useMapSearchParams", () => ({
  useMapSearchParams: () => params,
}));
const machine = { selectPlace: () => assert.fail("nothing to open") };
mock.module("./useMapMachine", () => ({ useMapActions: () => machine }));
mock.module("@/components/app/notify", () => ({
  notify: (words: string) => said.push(words),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useMapDeepLink } = await import("./useMapDeepLink");

const mapRef = { current: null };
const manual = { current: false };
const moves = { current: 0 };
function Link() {
  useMapDeepLink({
    mapRef,
    detailDrawerRef: mapRef,
    mapReady: true,
    isDesktop: true,
    hasSidebar: false,
    isManualSelectionRef: manual,
    handMovesRef: moves,
  });
  return null;
}

const open = async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Link />));
  await act(async () => root.unmount());
};

beforeEach(() => {
  said = [];
  written = [];
});

test("a link to a place that is gone says so and leaves the address", async () => {
  answer = "gone";
  await open();
  assert.deepEqual(said, ["That place isn’t on the map anymore"]);
  assert.deepEqual(written, [null]);
});

test("a read that failed says nothing of the kind", async () => {
  answer = null;
  await open();
  assert.deepEqual([said, written], [[], []]);
});
