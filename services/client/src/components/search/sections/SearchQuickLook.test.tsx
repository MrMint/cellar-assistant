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
