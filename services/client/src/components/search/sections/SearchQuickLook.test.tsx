/**
 * F-146 (header F-51): the search quick look asks DesktopPane for the bar
 * head, "Item page ›" for a drink and "Place page ›" for a place, and the
 * link goes to the row's page. DesktopPane is stood in so the test reads
 * what it was asked for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=demo" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
const realMediaQuery = await import("@/hooks/useMediaQuery");
mock.module("@/hooks/useMediaQuery", () => ({
  ...realMediaQuery,
  useMediaQuery: () => true,
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ push: (href: string) => pushed.push(href) }),
}));
mock.module("@/lib/feedback", () => ({
  feedback: () => {},
  HapticOverlay: () => null,
}));
mock.module("@/components/app/overlays/DesktopPane", () => ({
  DesktopPane: (props: {
    open: boolean;
    title: string;
    pageLink?: string;
    onExpand?: () => void;
  }) =>
    !props.open ? null : (
      <aside data-pane={props.title} data-page-link={props.pageLink ?? ""}>
        <button type="button" onClick={props.onExpand}>
          {props.pageLink}
        </button>
      </aside>
    ),
}));
mock.module("@/components/item/ItemPane", () => ({
  ItemPane: () => null,
}));
mock.module("@/components/map/places/PlacePane", () => ({
  PlacePane: () => null,
}));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { SearchQuickLook } = await import("./SearchQuickLook");

import type { LookRow } from "../search-quick-look";

const wine: LookRow = {
  key: "c1:b1",
  title: "Demo Red",
  href: "/cellars/c1/wines/b1",
  thumb: { kind: "item", itemType: "WINE" },
  look: { kind: "item", itemId: "w1", itemType: "WINE", cellarId: "c1" },
};
const bar: LookRow = {
  key: "p1",
  title: "Demo Bar",
  href: "/places/p1",
  thumb: { kind: "icon", icon: "place" },
  look: { kind: "place", placeId: "p1" },
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  pushed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const mount = (rows: LookRow[]) =>
  act(async () => {
    root.render(
      <SearchQuickLook search="demo" rows={rows}>
        <ul>
          {rows.map((row) => (
            <li key={row.key} data-search-row={row.key}>
              {row.title}
            </li>
          ))}
        </ul>
      </SearchQuickLook>,
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

describe("SearchQuickLook pane head (F-146)", () => {
  test("a drink's pane has the bar head, Item page, which opens its page", async () => {
    await mount([wine]);
    const pane = container.querySelector("[data-pane]");
    assert.equal(pane?.getAttribute("data-page-link"), "Item page");
    await act(async () => {
      pane?.querySelector("button")?.click();
    });
    assert.deepEqual(pushed, ["/cellars/c1/wines/b1"]);
  });

  test("a place's pane says Place page", async () => {
    await mount([bar]);
    assert.equal(
      container.querySelector("[data-pane]")?.getAttribute("data-page-link"),
      "Place page",
    );
  });
});

describe("SearchQuickLook on Back (R-52)", () => {
  const added: LookRow = { ...wine, key: "c1:b9", title: "New Bottle" };
  const realInto = Element.prototype.scrollIntoView;
  let scrolls = 0;
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {
      scrolls += 1;
    };
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = realInto;
  });

  const show = (
    mode: "visible" | "hidden",
    rows: LookRow[] = [wine, bar],
    search = "demo",
  ) =>
    act(async () =>
      root.render(
        <Activity mode={mode}>
          <SearchQuickLook search={search} rows={rows}>
            {rows.map((row) => (
              <p key={row.key} data-search-row={row.key}>
                {row.title}
              </p>
            ))}
          </SearchQuickLook>
        </Activity>,
      ),
    );
  const pane = () =>
    container.querySelector("[data-pane]")?.getAttribute("data-pane");
  const picked = () =>
    container
      .querySelector("[data-search-selected]")
      ?.getAttribute("data-search-row");
  /** On the second row, then away to a page. */
  const leaveOnBar = async () => {
    await show("visible");
    await act(async () => {
      container
        .querySelector('[data-search-row="p1"]')
        ?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });
    assert.equal(pane(), "Demo Bar");
    await show("hidden");
    scrolls = 0;
  };

  test("the row you were on stays picked, and nothing scrolls", async () => {
    await leaveOnBar();
    await show("visible");
    assert.deepEqual([scrolls, pane(), picked()], [0, "Demo Bar", "p1"]);
  });

  test("i-lists-2: it stays when a bottle you added is now first", async () => {
    await leaveOnBar();
    await show("visible", [added, wine, bar]);
    assert.deepEqual([scrolls, pane(), picked()], [0, "Demo Bar", "p1"]);
  });

  test("i-lists-2: a row that is gone leaves nothing picked and no scroll", async () => {
    await leaveOnBar();
    await show("visible", [added, wine]);
    assert.deepEqual([scrolls, pane(), picked()], [0, undefined, undefined]);
  });

  const alpha: LookRow = {
    ...wine,
    key: "c1:b7",
    title: "Alpha",
    look: undefined,
  };
  const catalog: LookRow = {
    ...wine,
    key: "WINE:w1",
    href: "/wines/w1",
    look: { kind: "item", itemId: "w1", itemType: "WINE" },
  };
  for (const [what, before, after] of [
    ["a result you added comes back as your bottle", catalog, wine],
    ["your last bottle removed comes back as the result", wine, catalog],
  ] as const)
    test(`R-125: ${what}: still picked, with its pane, and no scroll`, async () => {
      await show("visible", [alpha, before]);
      await act(async () => {
        container
          .querySelector(`[data-search-row="${before.key}"]`)
          ?.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true }),
          );
      });
      assert.deepEqual([pane(), picked()], ["Demo Red", before.key]);
      await show("hidden", [alpha, before]);
      scrolls = 0;
      await show("visible", [after, alpha]);
      assert.deepEqual([scrolls, pane(), picked()], [0, "Demo Red", after.key]);
      // Another search still starts at its first row.
      await show("visible", [bar, before], "red");
      assert.deepEqual([pane(), picked()], ["Demo Bar", "p1"]);
    });

  test("R-125: a selection you cleared stays cleared", async () => {
    await show("visible", [catalog, bar]);
    for (let presses = 0; presses < 2; presses += 1)
      await act(async () => {
        handleAppKey(
          {
            key: "Escape",
            metaKey: false,
            ctrlKey: false,
            altKey: false,
            target: document.body,
            preventDefault: () => {},
          },
          { navigate: () => {}, openKeys: () => {}, focusSearch: () => true },
          { armed: false },
        );
      });
    assert.equal(picked(), undefined);
    await show("hidden", [catalog, bar]);
    await show("visible", [wine, bar]);
    assert.deepEqual([pane(), picked()], [undefined, undefined]);
  });

  test("R-125: the same id of another kind is another drink", async () => {
    await show("visible", [catalog, bar]);
    assert.equal(picked(), "WINE:w1");
    await show("hidden", [catalog, bar]);
    scrolls = 0;
    const sake: LookRow = {
      ...catalog,
      key: "SAKE:w1",
      look: { kind: "item", itemId: "w1", itemType: "SAKE" },
    };
    await show("visible", [bar, sake]);
    assert.deepEqual([scrolls, pane(), picked()], [0, undefined, undefined]);
  });

  test("i-lists-1: another search picks and shows its first row, the same row or not", async () => {
    await leaveOnBar();
    await show("visible", [wine, bar], "demo red");
    assert.deepEqual([pane(), picked()], ["Demo Red", "c1:b1"]);
    assert.ok(scrolls > 0);
    scrolls = 0;
    await show("visible", [wine], "demo red 2016");
    assert.deepEqual([pane(), picked()], ["Demo Red", "c1:b1"]);
    assert.ok(scrolls > 0, "the first row is brought into view again");
  });
});
