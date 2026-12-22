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
const client = {};
let read: Record<string, unknown> = { data: undefined, fetching: true };
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => [read, () => {}],
  useClient: () => client,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/cellars/c-shelf/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemPane, ItemPaneMenu } = await import("./ItemPane");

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

describe("a drink that didn't open in the pane (XB-3)", () => {
  const refused = (me: object | null) => ({
    fetching: false,
    data: {
      me,
      item: {
        __typename: "NotFoundError",
        message: "No such item.",
        code: "NOT_FOUND",
      },
    },
  });
  const show = async (answer: Record<string, unknown>) => {
    read = answer;
    await act(async () => {
      root.render(<ItemPane itemId="i-1" itemType="BEER" />);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    return host.textContent ?? "";
  };

  test("signed out: says so, with Sign in and nothing from the server", async () => {
    const text = await show(refused(null));
    assert.match(text, /signed out/i);
    assert.doesNotMatch(text, /No such item|Open the full page/);
    assert.ok(
      [...host.querySelectorAll("button")].some(
        (b) => b.textContent === "Sign in",
      ),
    );
  });

  test("signed in: the refusal and the way to its page, no Sign in", async () => {
    const text = await show(refused({ id: "ana" }));
    assert.match(text, /Can’t open this drink/);
    assert.match(text, /Open the full page/);
    assert.doesNotMatch(text, /Sign in/);
  });
});
