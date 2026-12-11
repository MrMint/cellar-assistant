/**
 * F-86: vaul ends a drag on any `pointerout` that reaches its Content's
 * React handler (at the root), whichever pointer it came from. Mid-drag a
 * second pointer — the mouse left where a touch began, a trackpad on a phone —
 * goes "out" as the sheet moves from under it, and the sheet snapped back
 * open. `useSheetDrag` stops another pointer's `pointerout` at the sheet while
 * a gesture is live, and only then.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { useSheetDrag } = await import("./useSheetDrag");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

function Sheet() {
  const nodeRef = React.useRef<HTMLDivElement>(null);
  useSheetDrag({
    open: true,
    nodeRef,
    fractions: undefined,
    activeFraction: null,
    dismissible: true,
    onRelease: () => {},
  });
  return React.createElement(
    "div",
    { ref: nodeRef, "data-testid": "sheet" },
    React.createElement("h2", null, "Map"),
  );
}

const pointer = (type: string, pointerId: number) =>
  new PointerEvent(type, {
    pointerId,
    isPrimary: true,
    button: 0,
    bubbles: true,
    cancelable: true,
  });

describe("useSheetDrag: another pointer's pointerout mid-drag (F-86)", () => {
  test("never reaches vaul's handler while a drag is live, and does after", async () => {
    await act(async () => root.render(React.createElement(Sheet)));
    const heading = document.querySelector("h2");
    assert.ok(heading);

    // Where React (and so vaul's `onPointerOut`) listens: above the sheet.
    const outs: number[] = [];
    container.addEventListener("pointerout", (event) =>
      outs.push((event as PointerEvent).pointerId),
    );

    heading.dispatchEvent(pointer("pointerdown", 1));
    heading.dispatchEvent(pointer("pointermove", 1));
    heading.dispatchEvent(pointer("pointerout", 2));
    assert.deepEqual(outs, [], "a mouse's pointerout ended the touch's drag");

    // The dragging pointer's own out still goes through.
    heading.dispatchEvent(pointer("pointerout", 1));
    assert.deepEqual(outs, [1]);

    // The guard goes with the gesture.
    heading.dispatchEvent(pointer("pointerup", 1));
    heading.dispatchEvent(pointer("pointerout", 2));
    assert.deepEqual(outs, [1, 2]);
  });
});
