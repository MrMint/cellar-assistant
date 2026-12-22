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
const { afterHistorySettles, useOverlayLayer } = await import("./layers");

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
