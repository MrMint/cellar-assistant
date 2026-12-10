/**
 * F-226 (V2-fid-24, FR-15): Add's keys (⌘ V, ⌘ O, T) work only inside the
 * open dialog, so the keys sheet lists "In Add" only while it is open. The
 * dialog stays mounted, closed, on every desktop page; closed, it lists
 * nothing.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

class StillResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver =
  StillResizeObserver;

const none = () => null;
mock.module("next/navigation", () => ({
  usePathname: () => "/cellars",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ push() {}, replace() {}, back() {} }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));
mock.module("./where", () => ({
  useWhere: () => ({ cellarId: undefined }),
  useWhereCellars: () => null,
}));
mock.module("@/components/common/OnboardingWizard/ItemOnboarding", () => ({
  ItemOnboarding: none,
}));
mock.module("./MenuCapture", () => ({ MenuCapture: none }));
mock.module("./batch/useCaptures", () => ({
  useCaptures: () => ({ queue: null, snapshot: null }),
  useStartCaptures: () => () => null,
}));
mock.module("./batch/CaptureRun", () => ({ CaptureRun: none }));
mock.module("./RecipeCapture", () => ({ RecipeCapture: none }));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { AddDialog } = await import("./AddDialog");
const { usePageKeyGroups } = await import("@/components/app/overlays/app-keys");
const { resetLayers } = await import("@/components/app/overlays/layers");

let titles: string[] = [];
function Probe() {
  titles = usePageKeyGroups().map((group) => group.title);
  return null;
}

const CELLARS = [{ id: "home", name: "Home Cellar", home: true }];

describe("AddDialog's keys in the keys sheet (F-226)", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    resetLayers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = "";
  });

  const render = async (open: boolean) => {
    await act(async () => {
      root.render(
        <>
          <AddDialog open={open} onOpenChange={() => {}} cellars={CELLARS} />
          <Probe />
        </>,
      );
    });
  };

  test("closed, Add lists no keys", async () => {
    await render(false);
    assert.deepEqual(titles, []);
  });

  test("open, Add lists In Add", async () => {
    await render(true);
    assert.deepEqual(titles, ["In Add"]);
  });
});
