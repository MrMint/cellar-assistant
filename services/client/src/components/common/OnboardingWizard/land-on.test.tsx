/**
 * R-609, R-610: a finished add leaves no add page to go Back to.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const went: string[] = [];
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => void went.push("pages read again"),
}));

/** The session's entries, and a Back that lands later, as a browser's does. */
let entries: { state: unknown; url: string }[] = [];
let at = 0;
const goTo = (url: string) => {
  window.happyDOM?.setURL(new URL(url, "http://localhost").href);
};
const go = (by: number) =>
  void setTimeout(() => {
    at += by;
    goTo(entries[at]?.url ?? "/");
    window.dispatchEvent(new Event("popstate"));
  }, 5);
const put = (state: unknown, _: string, url?: string | URL | null) => {
  const next = String(url ?? entries[at]?.url);
  entries[at] = { state, url: next };
  goTo(next);
};
Object.defineProperty(window, "history", {
  configurable: true,
  value: {
    get state() {
      return entries[at]?.state;
    },
    replaceState: put,
    pushState(state: unknown, unused: string, url?: string | URL | null) {
      const was = entries[at]?.url;
      at += 1;
      entries = entries.slice(0, at);
      put(state, unused, url ?? was);
    },
    back: () => go(-1),
    go,
  },
});
Object.defineProperty(window, "navigation", {
  configurable: true,
  value: {
    get canGoBack() {
      return at > 0;
    },
    get currentEntry() {
      return { index: at };
    },
    entries: () =>
      entries.map(({ url }) => ({ url: `http://localhost${url}` })),
  },
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useOverlayLayer, resetLayers } =
  await import("@/components/app/overlays/layers");
const { recordNavigation } = await import("@/components/app/nav-history");
const { holdPhoneAdd } = await import("@/components/capture/add/cold-add");
const { landOn } = await import("./land-on");
const { spendAddressBarcode } = await import("./address-barcode");

const navigate = {
  push: (href: string) => void went.push(`push ${href}`),
  replace: (href: string) => {
    went.push(`replace ${href}`);
    put(null, "", href);
  },
  back: ({ steps = 1 }: { steps?: number } = {}) =>
    void went.push(`back ${steps}`),
};
const visit = (...urls: string[]) => {
  entries = urls.map((url) => ({ state: null, url }));
  at = entries.length - 1;
  goTo(urls.at(-1) ?? "/");
  for (const url of urls) recordNavigation(url.replace(/\?.*/, ""));
};
const behind = () => entries.slice(0, at).map(({ url }) => url);
const wait = (ms = 60) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
function Sheet({ open }: { open: boolean }) {
  useOverlayLayer(open, () => {});
  return null;
}
const sheet = () => {
  const root = createRoot(document.createElement("div"));
  const show = (open: boolean) =>
    act(async () => root.render(createElement(Sheet, { open })));
  return show;
};

beforeEach(() => {
  went.length = 0;
  resetLayers();
});

describe("landOn (R-610)", () => {
  test("the next page takes the add page's place, after the save's refresh", async () => {
    visit("/cellars", "/add");
    setTimeout(() => went.push("refresh"), 0);
    landOn(navigate, "/cellars/c/items");
    await wait();
    assert.deepEqual(went, ["refresh", "replace /cellars/c/items"]);
  });
  test("the page it was opened from is gone back to, not shown twice", async () => {
    for (const add of ["/add?cellar=c", "/cellars/c/items/add"]) {
      went.length = 0;
      visit("/cellars", "/cellars/c/items?sort=name", add);
      landOn(navigate, "/cellars/c/items");
      await wait();
      assert.deepEqual(went, ["pages read again", "back 1"]);
    }
  });
  test("in the dialog over another page, that page stays behind", () => {
    visit("/cellars", "/friends");
    landOn(navigate, "/cellars/c/items");
    assert.deepEqual(went, ["push /cellars/c/items"]);
  });
  test("from under a sheet, the add page goes and not the sheet's entry", async () => {
    visit("/cellars", "/add");
    await sheet()(true);
    assert.deepEqual(behind(), ["/cellars", "/add"]);
    landOn(navigate, "/wines/w");
    await wait();
    assert.deepEqual(went, ["replace /wines/w"]);
    assert.deepEqual(behind(), ["/cellars"]);
  });
  test("R-622: a sheet that spent the code steps off after the refresh, or Next pushes its address", async () => {
    const release = holdPhoneAdd();
    try {
      visit("/search", "/add?mode=bottle&barcode=012345678905");
      await sheet()(true);
      spendAddressBarcode();
      landOn(navigate, "/to-finish");
      assert.equal(at, 2);
      await wait();
      assert.deepEqual(went, ["pages read again", "replace /to-finish"]);
      assert.deepEqual(behind(), ["/search"]);
    } finally {
      release?.();
    }
  });
});

test("R-609: the code spent under a sheet leaves one page when it closes", async () => {
  visit("/search", "/add?mode=bottle&barcode=012345678905");
  const show = sheet();
  await show(true);
  // On a desktop, once the sheet is gone: the page is up only for it.
  spendAddressBarcode();
  assert.match(window.location.search, /barcode/);
  const letGo = holdPhoneAdd();
  put({ ...window.history.state, __NA: true }, "");
  spendAddressBarcode();
  assert.equal(window.location.search, "?mode=bottle", "spent at once");
  const { state } = window.history;
  assert.equal(state.caOverlayUrl, window.location.href);
  assert.equal("__NA" in state, false, "or Next isn't told");
  await show(false);
  await wait();
  assert.deepEqual(behind(), ["/search"]);
  assert.equal(entries[at]?.url, "/add?mode=bottle");
  letGo();
});
