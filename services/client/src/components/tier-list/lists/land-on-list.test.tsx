/**
 * F-81 (W3-1): Create list lands on the new list. The push must wait for the
 * closing sheet's Back, or that Back pops the new page off again.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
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
const { landOnCreatedList } = await import("./land-on-list");

function Sheet({ open }: { open: boolean }) {
  useOverlayLayer(open, () => {});
  return null;
}

describe("F-81: Create list lands on the new list", () => {
  test("the push waits until the sheet's entry is off the history", async () => {
    resetLayers();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Sheet open />));
    assert.equal(onOverlayEntry(), true, "the open sheet pushed its entry");

    const pushes: { href: string; onSheetEntry: boolean }[] = [];
    await act(async () => {
      landOnCreatedList(
        "list-1",
        () => root.render(<Sheet open={false} />),
        (href) => pushes.push({ href, onSheetEntry: onOverlayEntry() }),
      );
    });
    // The Back lands (popstate), or the fallback runs what waited.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(pushes, [
      { href: "/tier-lists/list-1", onSheetEntry: false },
    ]);
    await act(async () => root.unmount());
    container.remove();
    resetLayers();
  });
});
