/**
 * F-42: the desktop quick look on search results (Recipes-Search desktop):
 * J/K (↓ ↑) move a selection, Enter opens the drink or place in the pane
 * (or the page, for a row with no pane), O opens the page, and a plain click
 * on a drink's row opens the pane. On a phone, none of it. The pane bodies,
 * the router and the viewport are stood in; keys go through the app's own
 * `handleAppKey`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=demo" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let wide = true;
let roomy = true;
const pushed: string[] = [];
const realMediaQuery = await import("@/hooks/useMediaQuery");
mock.module("@/hooks/useMediaQuery", () => ({
  ...realMediaQuery,
  useMediaQuery: (query: string) =>
    query === realMediaQuery.breakpointUp("lg") ? wide && roomy : wide,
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
    onClose: () => void;
    photo?: unknown;
    children: unknown;
  }) =>
    !props.open ? null : (
      <aside data-pane={props.title}>
        <button type="button" onClick={props.onClose}>
          Close
        </button>
        {props.photo as never}
        {props.children as never}
      </aside>
    ),
}));
mock.module("@/components/item/ItemPane", () => ({
  ItemPane: (props: { itemId: string; cellarId?: string }) => (
    <p data-item-pane={props.itemId} data-cellar={props.cellarId ?? ""} />
  ),
}));
mock.module("@/components/map/places/PlacePane", () => ({
  PlacePane: (props: { placeId: string }) => (
    <p data-place-pane={props.placeId} />
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { SearchQuickLook } = await import("./SearchQuickLook");

import type { LookRow } from "../search-quick-look";

const given: LookRow[] = [
  {
    key: "c1:b1",
    title: "Demo Red",
    href: "/cellars/c1/wines/b1",
    thumb: { kind: "item", itemType: "WINE" },
    look: { kind: "item", itemId: "w1", itemType: "WINE", cellarId: "c1" },
  },
  {
    key: "p1",
    title: "Demo Bar",
    href: "/places/p1",
    thumb: { kind: "icon", icon: "place" },
    look: { kind: "place", placeId: "p1" },
  },
  {
    key: "g1",
    title: "Demo Sour",
    href: "/recipes/groups/g1",
    thumb: { kind: "icon", icon: "recipe" },
  },
];

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

const mount = async (rows: readonly LookRow[] = given) => {
  await act(async () =>
    root.render(
      <SearchQuickLook search="demo" rows={rows}>
        <ul>
          {rows.map((row) => (
            <li key={row.key} data-search-row={row.key}>
              <a href={row.href}>{row.title}</a>
            </li>
          ))}
        </ul>
      </SearchQuickLook>,
    ),
  );
};

const press = async (key: string) => {
  let handled = false;
  await act(async () => {
    handled = handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      },
      {
        navigate: () => {},
        openKeys: () => {},
        focusSearch: () => true,
      },
      { armed: false },
    );
    await new Promise((r) => setTimeout(r, 10));
  });
  return handled;
};

const selected = () =>
  [...container.querySelectorAll("[data-search-selected]")].map((element) =>
    element.getAttribute("data-search-row"),
  );

beforeEach(() => {
  wide = true;
  roomy = true;
  pushed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

after(async () => {
  await GlobalRegistrator.unregister();
});

const paneOn = () => {
  const item = container.querySelector("[data-item-pane]");
  if (item !== null) return `item:${item.getAttribute("data-item-pane")}`;
  const place = container.querySelector("[data-place-pane]");
  if (place !== null) return `place:${place.getAttribute("data-place-pane")}`;
  return container.querySelector("[data-pane]") === null ? null : "empty";
};

describe("SearchQuickLook · arrival (Home-desktop search, DSA-30)", () => {
  test("VJ-6: the pane's photo that does not load is the kind's glyph", async () => {
    const [first] = given;
    assert.ok(first);
    const thumb = {
      kind: "image",
      url: "http://localhost/gone.jpg",
      placeholder: null,
    } as const;
    await mount([{ ...first, thumb }]);
    const image = container.querySelector("[data-pane] img");
    assert.ok(image);
    await act(async () => {
      image.dispatchEvent(new Event("error"));
    });
    assert.equal(container.querySelector("[data-pane] img"), null);
    assert.ok(container.querySelector("[data-pane] svg"));
  });

  test("the first result is selected and shown in the pane", async () => {
    await mount();
    assert.deepEqual(selected(), ["c1:b1"]);
    assert.equal(paneOn(), "item:w1");
    assert.equal(
      container.querySelector("[data-item-pane]")?.getAttribute("data-cellar"),
      "c1",
    );
    assert.deepEqual(pushed, []);
  });
});

describe("SearchQuickLook · below lg (DESK-23)", () => {
  test("the first result is selected, and the pane waits to be opened", async () => {
    roomy = false;
    await mount();
    assert.deepEqual(selected(), ["c1:b1"]);
    assert.equal(paneOn(), null);
    await press("Enter");
    assert.equal(paneOn(), "item:w1");
  });
});

describe("SearchQuickLook · keys (MC-sel)", () => {
  test("DESK-22: focus and aria-current move with the selection", async () => {
    await mount();
    await press("j");
    assert.equal(document.activeElement?.getAttribute("href"), "/places/p1");
    assert.deepEqual(
      [...container.querySelectorAll("[aria-current]")].map((row) =>
        row.getAttribute("href"),
      ),
      ["/places/p1"],
    );
  });

  test("J and K move the selection and the pane follows, holding at the ends", async () => {
    await mount();
    assert.equal(await press("j"), true);
    assert.deepEqual(selected(), ["p1"]);
    assert.equal(paneOn(), "place:p1");
    await press("k");
    await press("k");
    assert.deepEqual(selected(), ["c1:b1"]);
    assert.equal(paneOn(), "item:w1");
  });

  test("the hand-rolled arrows are gone: ↓ is not a result key", async () => {
    await mount();
    assert.equal(await press("ArrowDown"), false);
    assert.deepEqual(selected(), ["c1:b1"]);
  });

  test("moving onto a row with no pane closes the pane, and opens nothing", async () => {
    await mount();
    await press("j");
    await press("j");
    assert.deepEqual(selected(), ["g1"]);
    assert.equal(paneOn(), null);
    assert.deepEqual(pushed, []);
  });

  test("Enter with the pane open goes to the page; O always does", async () => {
    await mount();
    await press("Enter");
    assert.deepEqual(pushed, ["/cellars/c1/wines/b1"]);
    await press("j");
    await press("o");
    assert.deepEqual(pushed, ["/cellars/c1/wines/b1", "/places/p1"]);
  });

  test("Enter on a row with no pane goes to its page", async () => {
    await mount();
    await press("j");
    await press("j");
    await press("Enter");
    assert.deepEqual(pushed, ["/recipes/groups/g1"]);
  });

  test("Esc closes the pane, a second Esc clears the selection, then Enter re-opens nothing", async () => {
    await mount();
    await press("Escape");
    assert.equal(paneOn(), null);
    assert.deepEqual(selected(), ["c1:b1"]);
    await press("Escape");
    assert.deepEqual(selected(), []);
    assert.equal(await press("Enter"), false);
  });

  test("Enter on a selection with the pane closed opens the pane", async () => {
    await mount();
    await press("Escape");
    await press("Enter");
    assert.equal(paneOn(), "item:w1");
    assert.deepEqual(pushed, []);
  });

  test("the pane's Close closes it", async () => {
    await mount();
    const close = container.querySelector("[data-pane] button");
    await act(async () => (close as HTMLElement).click());
    assert.equal(paneOn(), null);
  });
});

describe("SearchQuickLook · clicks (F-42)", () => {
  const click = async (selector: string, init: MouseEventInit = {}) => {
    const link = container.querySelector(selector);
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
      ...init,
    });
    await act(async () => {
      link?.dispatchEvent(event);
      await new Promise((r) => setTimeout(r, 10));
    });
    return event.defaultPrevented;
  };

  test("a plain click on a drink's row shows it in the pane instead of the page", async () => {
    await mount();
    assert.equal(await click('a[href="/places/p1"]'), true);
    assert.equal(paneOn(), "place:p1");
    assert.deepEqual(selected(), ["p1"]);
  });

  test("DESK-22: Enter on the focused row the pane shows is the link's", async () => {
    await mount();
    assert.equal(
      await click('a[href="/cellars/c1/wines/b1"]', { detail: 0 }),
      false,
    );
    assert.equal(await click('a[href="/places/p1"]', { detail: 0 }), true);
    assert.equal(paneOn(), "place:p1");
  });

  test("a double-click goes to the row's page", async () => {
    await mount();
    const link = container.querySelector('a[href="/places/p1"]');
    await act(async () => {
      link?.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, cancelable: true }),
      );
    });
    assert.deepEqual(pushed, ["/places/p1"]);
  });

  test("a modified click, or a row with no pane, is the link's", async () => {
    await mount();
    assert.equal(await click('a[href="/places/p1"]', { metaKey: true }), false);
    assert.equal(await click('a[href="/recipes/groups/g1"]'), false);
  });

  test("on a phone: nothing selected, no keys and no pane", async () => {
    wide = false;
    await mount();
    assert.deepEqual(selected(), []);
    assert.equal(await press("j"), false);
    assert.equal(await click('a[href="/places/p1"]'), false);
    assert.equal(paneOn(), null);
  });
});
