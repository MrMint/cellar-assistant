/**
 * Tier list screens: the index's New list landing (H5-126).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists?new=1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { onOverlayEntry, resetLayers, useOverlayLayer } = await import(
  "@/components/app/overlays/layers"
);
const { landOnCreatedList } = await import("./lists/land-on-list");
const { useNewListOpen } = await import("./TierListsPage");

describe("H5-126: Create from /tier-lists?new=1 lands on the new list", () => {
  test("closing drops ?new=1 in place and the only navigation is the push", async () => {
    resetLayers();
    window.history.replaceState(null, "", "/tier-lists?new=1");
    const pushes: string[] = [];
    const replaces: string[] = [];
    const replaceState = window.history.replaceState.bind(window.history);
    let setOpen: (open: boolean) => void = () => {};
    function Index() {
      const [open, onOpenChange] = useNewListOpen(true);
      setOpen = onOpenChange;
      useOverlayLayer(open, () => onOpenChange(false));
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Index />));
    assert.equal(onOverlayEntry(), true, "the open sheet pushed its entry");
    window.history.replaceState = (data, unused, url) => {
      replaces.push(String(url));
      replaceState(data, unused, url);
    };
    try {
      await act(async () => {
        landOnCreatedList(
          "list-1",
          () => setOpen(false),
          (href) => pushes.push(href),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      window.history.replaceState = replaceState;
    }
    // No router replace could be queued against the push: the address was
    // rewritten in place, before the push.
    assert.deepEqual(pushes, ["/tier-lists/list-1"]);
    assert.deepEqual(replaces, ["/tier-lists"]);
    assert.equal(window.location.pathname, "/tier-lists");
    assert.equal(window.location.search, "");
    await act(async () => root.unmount());
    container.remove();
    resetLayers();
  });

  test("a dismissed sheet drops ?new=1 too", async () => {
    resetLayers();
    window.history.replaceState(null, "", "/tier-lists?new=1");
    let setOpen: (open: boolean) => void = () => {};
    function Index() {
      const [open, onOpenChange] = useNewListOpen(true);
      setOpen = onOpenChange;
      useOverlayLayer(open, () => onOpenChange(false));
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Index />));
    await act(async () => setOpen(false));
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(window.location.search, "");
    await act(async () => root.unmount());
    container.remove();
    resetLayers();
  });
});
