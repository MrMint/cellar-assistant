/**
 * F-194 (V2-b-6): closing the desktop place pane with Esc left focus on
 * `<body>`. The renderer mounts the pane only while a place is selected, and
 * closing clears the selection, so the pane unmounts rather than turning
 * `open` off: the focus return has to run on unmount too.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
// happy-dom's Web Animations reject as a pane unmounts mid-slide; motion
// runs its own frame loop without them.
delete (Element.prototype as { animate?: unknown }).animate;
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { MapPlacePane } = await import("./MapPlacePane");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

function MapStub({
  selected,
  open = true,
}: {
  selected: boolean;
  open?: boolean;
}) {
  return (
    <>
      <button type="button" id="row">
        Row
      </button>
      {selected && (
        <MapPlacePane placeId="p1" open={open} onClose={() => {}}>
          <p>The place</p>
        </MapPlacePane>
      )}
    </>
  );
}

describe("closing the place pane returns focus to its row (F-194)", () => {
  beforeEach(() => {
    resetLayers();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test("when the pane unmounts as the selection clears", () => {
    act(() => root.render(<MapStub selected={false} />));
    const row = document.getElementById("row");
    row?.focus();
    act(() => root.render(<MapStub selected />));
    // Focus moves into the pane, as a click on its controls would.
    (container.querySelector("[aria-label=Close]") as HTMLElement).focus();
    act(() => root.render(<MapStub selected={false} />));
    assert.equal(document.activeElement, row);
  });

  test("when the pane is kept mounted and only hidden", () => {
    act(() => root.render(<MapStub selected open={false} />));
    const row = document.getElementById("row");
    row?.focus();
    act(() => root.render(<MapStub selected open />));
    (container.querySelector("[aria-label=Close]") as HTMLElement).focus();
    act(() => root.render(<MapStub selected open={false} />));
    assert.equal(document.activeElement, row);
  });
});

describe("the pane's slim head (F-246, V3-fid-3)", () => {
  beforeEach(() => {
    resetLayers();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test("Open page says so in words, not a glyph alone", () => {
    act(() =>
      root.render(
        <MapPlacePane placeId="p1" onClose={() => {}}>
          <p>The place</p>
        </MapPlacePane>,
      ),
    );
    const open = container.querySelector('[aria-keyshortcuts="O"]');
    assert.equal(open?.textContent?.trim(), "Open page");
  });

  test("the place's body draws its More menu into the head, before Close", async () => {
    const { PaneMore } = await import("./pane-more");
    act(() =>
      root.render(
        <MapPlacePane placeId="p1" onClose={() => {}}>
          <PaneMore>
            <button type="button" aria-label="More for The place">
              …
            </button>
          </PaneMore>
        </MapPlacePane>,
      ),
    );
    const head = container.querySelector("header");
    const more = head?.querySelector('[aria-label="More for The place"]');
    assert.ok(more, "the More control sits in the head");
    const close = head?.querySelector("[aria-label=Close]");
    assert.ok(
      more && close && more.compareDocumentPosition(close) === 4,
      "More comes before Close",
    );
  });
});
