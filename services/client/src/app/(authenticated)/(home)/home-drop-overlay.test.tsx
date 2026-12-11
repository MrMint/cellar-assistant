/**
 * F-200 (V2-fid-32): Home-desktop `home-drop` draws the camera glyph and
 * "Drop to read the label" over "Into <cellar>", not the upload glyph and a
 * count line.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { HomeDropOverlay } = await import("./HomeDrop");

const client = new Client({ url: "http://localhost/graphql", exchanges: [] });

const drag = (type: string) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["Files"],
      items: [
        { kind: "file", type: "image/jpeg" },
        { kind: "file", type: "image/jpeg" },
      ],
      files: [],
      dropEffect: "none",
    },
  });
  window.dispatchEvent(event);
};

describe("home-drop overlay (F-200)", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  test("the camera glyph and the board's words, whatever the drag counts", async () => {
    await act(async () =>
      root.render(
        <Provider value={client}>
          <HomeDropOverlay cellarId="c-1" cellarName="Home Cellar" />
        </Provider>,
      ),
    );
    assert.equal(host.querySelector('[data-scope="window"]'), null);
    await act(async () => drag("dragenter"));
    const zone = host.querySelector('[data-scope="window"]');
    assert.ok(zone, "the zone lights on a drag");
    const disc = zone.querySelector('[data-slot="drop-disc"] svg');
    assert.match(disc?.getAttribute("class") ?? "", /lucide-camera/);
    assert.doesNotMatch(zone.textContent ?? "", /Drop 2 photos/);
    assert.match(zone.textContent ?? "", /Drop to read the label/);
    assert.match(zone.textContent ?? "", /Into Home Cellar/);
    await act(async () => drag("dragleave"));
  });
});
