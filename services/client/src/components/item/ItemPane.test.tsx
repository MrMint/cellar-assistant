/**
 * F-123 (H5-40, H5-89): the desktop pane's `⋯` hands the cellar the pane
 * opened from to the item menu, so the menu's add opens on that cellar
 * (ITM-14) and not on the one used last.
 *
 * The menu is stood in for, to read the props it is given.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c-shelf/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const menus: { cellarId?: string | null }[] = [];
mock.module("./parts/ItemMenu", () => ({
  ItemMenu: (props: { cellarId?: string | null }) => {
    menus.push(props);
    return null;
  },
}));
// The real module under the stand-ins, so any other import still resolves.
const realUrql = await import("urql");
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => [{ data: undefined, fetching: true }, () => {}],
  useClient: () => ({}),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/cellars/c-shelf/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemPaneMenu } = await import("./ItemPane");

type Source = Parameters<typeof ItemPaneMenu>[0]["source"];
const ready = {
  state: {
    phase: "ready",
    data: {
      item: { itemId: "i-1", type: "BEER", name: "Stout", myReview: null },
      editHref: null,
      addableCellars: [
        { id: "c-home", name: "Home" },
        { id: "c-shelf", name: "Shelf" },
      ],
      bottles: [],
    },
  },
  refresh: () => {},
} as unknown as Source;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  menus.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the pane's menu (F-123)", () => {
  test("gets the cellar the pane opened from", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} cellarId="c-shelf" />);
    });
    assert.equal(menus.at(-1)?.cellarId, "c-shelf");
  });

  test("with no cellar, none", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.equal(menus.at(-1)?.cellarId ?? null, null);
  });
});
