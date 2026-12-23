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
let listed: import("@/components/capture/where").WhereCellarsRead = {
  cellars: null,
  failed: false,
  retry() {},
};
const where = await import("@/components/capture/where");
mock.module("@/components/capture/where", () => ({
  ...where,
  useWhereCellarsRead: () => listed,
  useWhereCellars: () => listed.cellars,
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 1200px)",
}));
const { HomeDrop, HomeDropOverlay } = await import("./HomeDrop");
const { useProvideAddAction } =
  await import("@/components/app/overlays/app-keys");

const client = new Client({ url: "http://localhost/graphql", exchanges: [] });

const drag = (type: string, files: File[] = []) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["Files"],
      items: [
        { kind: "file", type: "image/jpeg" },
        { kind: "file", type: "image/jpeg" },
      ],
      files,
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

  for (const [why, read, words] of [
    [
      "hasn't answered",
      { cellars: null, failed: false },
      /Loading your cellars/,
    ],
    ["failed", { cellars: [], failed: true }, /Couldn’t load your cellars/],
  ] as const) {
    test(`R-599: the cellar list ${why}: Add takes the photos and holds them`, async () => {
      listed = { ...listed, ...read, cellars: read.cellars && [] };
      const opened: (string[] | undefined)[] = [];
      const Page = () => {
        useProvideAddAction((start) =>
          opened.push(start?.files?.map((file) => file.name)),
        );
        return <HomeDrop />;
      };
      await act(async () =>
        root.render(
          <Provider value={client}>
            <Page />
          </Provider>,
        ),
      );
      await act(async () => drag("dragenter"));
      const zone = host.querySelector('[data-scope="window"]');
      assert.match(zone?.textContent ?? "", /Drop to read the label/);
      assert.match(zone?.textContent ?? "", words);
      await act(async () =>
        drag("drop", [
          new File(["x"], "a.jpg", { type: "image/jpeg" }),
          new File(["x"], "b.jpg", { type: "image/jpeg" }),
        ]),
      );
      assert.deepEqual(opened, [["a.jpg", "b.jpg"]]);
    });
  }
});
