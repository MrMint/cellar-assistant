/**
 * LISTS-2: two overlays that close together (a confirm and the sheet it sits
 * on) take both their history entries off before anything waiting runs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists/1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** A history whose Back lands later, as a browser's does. */
const entries: unknown[] = [null];
const fakeHistory = {
  get state() {
    return entries.at(-1);
  },
  pushState(state: unknown) {
    entries.push(state);
  },
  replaceState(state: unknown) {
    entries[entries.length - 1] = state;
  },
  back() {
    setTimeout(() => {
      entries.pop();
      window.dispatchEvent(new Event("popstate"));
    }, 5);
  },
};
Object.defineProperty(window, "history", {
  value: fakeHistory,
  configurable: true,
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const {
  afterHistorySettles,
  leaveFromOverlay,
  overlayLeft,
  pushTakesEntry,
  resetLayers,
  useOverlayLayer,
} = await import("./layers");

function Overlays({ sheet, confirm }: { sheet: boolean; confirm: boolean }) {
  useOverlayLayer(sheet, () => {});
  useOverlayLayer(confirm, () => {});
  return null;
}

describe("overlays closing together (LISTS-2)", () => {
  test("a move waits until both entries are off the history", async () => {
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm: boolean) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true, false);
    await draw(true, true);
    assert.equal(entries.length, 3, "each open overlay has an entry");

    const depthAtMove: number[] = [];
    await act(async () => {
      root.render(createElement(Overlays, { sheet: false, confirm: false }));
      afterHistorySettles(() => depthAtMove.push(entries.length));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(depthAtMove, [1], "the move landed on an overlay's entry");
    await act(async () => root.unmount());
  });
});

describe("a reload with an overlay open (R-91)", () => {
  test("the next overlay takes the old entry over, and closing it leaves the page's", async () => {
    entries.splice(0, entries.length, null, { caOverlay: 1, tree: "kept" });
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm = false) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true);
    assert.equal(entries.length, 2, "a second entry was stacked on the first");
    assert.equal((entries[1] as { tree?: string }).tree, "kept");
    await draw(true, true);
    assert.equal(entries.length, 3, "one over it still has its own");
    await draw(false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(entries, [null]);
    await act(async () => root.unmount());
  });
});

/**
 * VH-9: a router push adds its entry only once the page has loaded, and Next
 * drops a navigation still loading when the history moves.
 */
describe("a sheet that navigates and closes at once (VH-9)", () => {
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const openSheet = async () => {
    resetLayers();
    entries.splice(0, entries.length, "page");
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm = false) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true);
    return { root, draw };
  };
  let pops = 0;
  window.addEventListener("popstate", () => {
    pops += 1;
  });

  for (const url of ["/add?draft=1", "/tier-lists/1?tab=two"]) {
    test(`the history stays still until the push lands, on the sheet's entry (${url})`, async () => {
      const { root, draw } = await openSheet();
      pops = 0;
      assert.equal(leaveFromOverlay(), true);
      await draw(false);
      await wait(40);
      assert.equal(pops, 0, "the closing sheet moved the history");
      assert.equal(pushTakesEntry(), true);
      window.history.pushState("next", "", url);
      overlayLeft();
      await wait(40);
      assert.deepEqual(entries, ["page", "next"], "one Back is the page");
      assert.equal(pushTakesEntry(), false);
      await act(async () => root.unmount());
    });
  }

  test("a push that never lands leaves no entry behind", async () => {
    const { root, draw } = await openSheet();
    leaveFromOverlay();
    await draw(false);
    overlayLeft();
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("a sheet still open when its push fails closes as ever", async () => {
    const { root, draw } = await openSheet();
    leaveFromOverlay();
    overlayLeft();
    await wait(40);
    assert.equal(entries.length, 2);
    await draw(false);
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("with no overlay's entry up there is nothing to leave", () => {
    resetLayers();
    entries.splice(0, entries.length, "page");
    assert.equal(leaveFromOverlay(), false);
  });
});
