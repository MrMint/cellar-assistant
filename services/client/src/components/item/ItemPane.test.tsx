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

type MenuProps = {
  cellarId?: string | null;
  nextUp?: { id: string; cellarId: string; isOwner: boolean } | null;
  noun?: string;
  held?: number;
};
const menus: MenuProps[] = [];
mock.module("./parts/ItemMenu", () => ({
  ItemMenu: (props: MenuProps) => {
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

describe("the pane's menu has Delete (H5-179)", () => {
  const holding = {
    ...ready,
    state: {
      phase: "ready",
      data: {
        ...(ready.state as { data: object }).data,
        bottles: [
          {
            id: "b-done",
            cellarId: "c-shelf",
            cellarName: "Shelf",
            openAt: "2026-01-01T00:00:00Z",
            emptyAt: "2026-02-01T00:00:00Z",
            percentageRemaining: 0,
          },
          {
            id: "b-1",
            cellarId: "c-shelf",
            cellarName: "Shelf",
            openAt: null,
            emptyAt: null,
            percentageRemaining: 100,
            createdAt: "2025-10-09T00:00:00Z",
          },
        ],
      },
    },
  } as unknown as Source;

  test("hands the menu the next-up bottle and the kind's noun", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={holding} cellarId="c-shelf" />);
    });
    const props = menus.at(-1);
    assert.equal(props?.nextUp?.id, "b-1");
    assert.equal(props?.nextUp?.isOwner, true);
    assert.equal(props?.noun, "beer");
    // A finished bottle is not one you hold.
    assert.equal(props?.held, 1);
  });

  test("with no bottle of yours, no Delete", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.equal(menus.at(-1)?.nextUp ?? null, null);
  });
});
