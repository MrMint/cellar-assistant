/**
 * LISTS-2: two overlays that close together (a confirm and the sheet it sits
 * on) take both their history entries off before anything waiting runs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists/1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** A history whose Back lands later, as a browser's does. */
const entries: unknown[] = [null];
const fakeHistory = {
  get state() {
    return entries.at(-1);
  },
  pushState(state: unknown) {
    entries.push(state);
  },
  replaceState(state: unknown) {
    entries[entries.length - 1] = state;
  },
  back() {
    setTimeout(() => {
      entries.pop();
      window.dispatchEvent(new Event("popstate"));
    }, 5);
  },
};
/** As the browser has them, before any layer wraps them. */
const { pushState, replaceState } = fakeHistory;
Object.defineProperty(window, "history", {
  value: fakeHistory,
  configurable: true,
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const {
  afterHistorySettles,
  leaveFromOverlay,
  overlayLeft,
  pushTakesEntry,
  resetLayers,
  useOverlayLayer,
} = await import("./layers");

function Overlays({ sheet, confirm }: { sheet: boolean; confirm: boolean }) {
  useOverlayLayer(sheet, () => {});
  useOverlayLayer(confirm, () => {});
  return null;
}

describe("overlays closing together (LISTS-2)", () => {
  test("a move waits until both entries are off the history", async () => {
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm: boolean) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true, false);
    await draw(true, true);
    assert.equal(entries.length, 3, "each open overlay has an entry");

    const depthAtMove: number[] = [];
    await act(async () => {
      root.render(createElement(Overlays, { sheet: false, confirm: false }));
      afterHistorySettles(() => depthAtMove.push(entries.length));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(depthAtMove, [1], "the move landed on an overlay's entry");
    await act(async () => root.unmount());
  });
});

describe("a reload with an overlay open (R-91)", () => {
  test("the next overlay takes the old entry over, and closing it leaves the page's", async () => {
    entries.splice(0, entries.length, null, { caOverlay: 1, tree: "kept" });
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm = false) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true);
    assert.equal(entries.length, 2, "a second entry was stacked on the first");
    assert.equal((entries[1] as { tree?: string }).tree, "kept");
    await draw(true, true);
    assert.equal(entries.length, 3, "one over it still has its own");
    await draw(false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(entries, [null]);
    await act(async () => root.unmount());
  });
});

/**
 * VH-9: a router push adds its entry only once the page has loaded, and Next
 * drops a navigation still loading when the history moves.
 */
describe("a sheet that navigates and closes at once (VH-9)", () => {
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const openSheet = async () => {
    resetLayers();
    entries.splice(0, entries.length, "page");
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm = false) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true);
    return { root, draw };
  };
  let pops = 0;
  window.addEventListener("popstate", () => {
    pops += 1;
  });

  for (const url of ["/add?draft=1", "/tier-lists/1?tab=two"]) {
    test(`the history stays still until the push lands, on the sheet's entry (${url})`, async () => {
      const { root, draw } = await openSheet();
      pops = 0;
      assert.equal(leaveFromOverlay(), true);
      await draw(false);
      await wait(40);
      assert.equal(pops, 0, "the closing sheet moved the history");
      assert.equal(pushTakesEntry(), true);
      window.history.pushState("next", "", url);
      overlayLeft();
      await wait(40);
      assert.deepEqual(entries, ["page", "next"], "one Back is the page");
      assert.equal(pushTakesEntry(), false);
      await act(async () => root.unmount());
    });
  }

  test("a push that never lands leaves no entry behind", async () => {
    const { root, draw } = await openSheet();
    leaveFromOverlay();
    await draw(false);
    overlayLeft();
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("a sheet still open when its push fails closes as ever", async () => {
    const { root, draw } = await openSheet();
    leaveFromOverlay();
    overlayLeft();
    await wait(40);
    assert.equal(entries.length, 2);
    await draw(false);
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("with no overlay's entry up there is nothing to leave", () => {
    resetLayers();
    entries.splice(0, entries.length, "page");
    assert.equal(leaveFromOverlay(), false);
  });
});

/** VJ-5: Back once, after a reload that left overlays' entries behind. */
describe("entries a reload left behind (VJ-5)", () => {
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const left = (id: number, url = window.location.href) => ({
    caOverlay: id,
    caOverlayUrl: url,
  });
  const load = async (history: unknown[], sheet = false, onBack = () => {}) => {
    resetLayers();
    entries.splice(0, entries.length, ...history);
    const root = createRoot(document.createElement("div"));
    const One = ({ open }: { open: boolean }) => {
      useOverlayLayer(open, onBack);
      return null;
    };
    const draw = (open: boolean) =>
      act(async () => root.render(createElement(One, { open })));
    await draw(sheet);
    await act(() => wait(60));
    return { root, draw };
  };

  /** The page is up, over a sheet's old entry, and its load isn't over. */
  const loading = async () => {
    resetLayers();
    // A fresh page: nothing has wrapped its history yet (history-2).
    Object.assign(fakeHistory, { pushState, replaceState });
    entries.splice(0, entries.length, "page", left(1));
    Object.defineProperty(document, "readyState", {
      value: "interactive",
      configurable: true,
    });
    const root = createRoot(document.createElement("div"));
    await act(async () =>
      root.render(createElement(Overlays, { sheet: false, confirm: false })),
    );
    await act(() => wait(10));
    return root;
  };
  const loaded = () => {
    Reflect.deleteProperty(document, "readyState");
    window.dispatchEvent(new Event("load"));
  };

  test("nothing open: the page steps back to its own entry, over two of them", async () => {
    const { root } = await load(["before", "page", left(1), left(2)]);
    assert.deepEqual(entries, ["before", "page"]);
    // The person's Back is theirs: it is not taken for one of ours.
    window.history.back();
    await wait(60);
    assert.deepEqual(entries, ["before"]);
    await act(async () => root.unmount());
  });

  test("a sheet that opens with the page: closing it leaves the page's entry", async () => {
    const { root, draw } = await load(["page", left(1), left(2)], true);
    assert.equal(entries.length, 3, "the open sheet kept its entry");
    await draw(false);
    await act(() => wait(60));
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("the same, closed with Back", async () => {
    let close = () => {};
    const { root, draw } = await load(["page", left(1), left(2)], true, () =>
      close(),
    );
    let asked = false;
    close = () => {
      asked = true;
    };
    window.history.back();
    await wait(20);
    assert.equal(asked, true);
    await draw(false);
    await act(() => wait(60));
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("an entry at another address stays: stepping off it would change the page", async () => {
    const kept = left(1, "http://localhost/tier-lists/1?sort=name");
    const { root } = await load(["page", kept]);
    assert.deepEqual(entries, ["page", kept]);
    await act(async () => root.unmount());
  });

  test("a Back that goes nowhere is not asked for again", async () => {
    const back = fakeHistory.back;
    let backs = 0;
    fakeHistory.back = () => {
      backs += 1;
      setTimeout(() => window.dispatchEvent(new Event("popstate")), 5);
    };
    try {
      const { root } = await load(["page", left(1)]);
      assert.equal(backs, 1);
      await act(async () => root.unmount());
    } finally {
      fakeHistory.back = back;
    }
  });

  test("a Back that does nothing is asked for once, and the next one is the person's", async () => {
    const back = fakeHistory.back;
    let backs = 0;
    let closes = 0;
    fakeHistory.back = () => {
      backs += 1;
    };
    try {
      const { root, draw } = await load(["page", left(1)], false, () => {
        closes += 1;
      });
      await wait(500);
      assert.equal(backs, 1);
      await draw(true);
      window.dispatchEvent(new Event("popstate"));
      assert.equal(closes, 1, "their Back closed the sheet");
      await act(async () => root.unmount());
    } finally {
      fakeHistory.back = back;
    }
  });

  test("Forward onto one is the person's own: it is not sent back", async () => {
    const { root, draw } = await load(["page"]);
    await draw(true);
    await draw(false);
    await act(() => wait(60));
    entries.push(left(1));
    window.dispatchEvent(new Event("popstate"));
    await wait(60);
    assert.equal(entries.length, 2);
    await act(async () => root.unmount());
  });

  test("history-2: a page opened before the load takes the entry's place", async () => {
    const root = await loading();
    window.history.pushState("next", "", "/wines/1");
    loaded();
    await act(() => wait(60));
    assert.deepEqual(entries, ["page", "next"]);
    await act(async () => root.unmount());
  });

  test("history-1: a Link or replace still loading at the load is let land", async () => {
    const root = await loading();
    assert.equal(leaveFromOverlay(), true);
    loaded();
    await act(() => wait(60));
    assert.equal(entries.length, 2, "our Back would have dropped it");
    // It never landed: the entry goes then.
    overlayLeft();
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  for (const how of [
    "a plain link",
    "location.assign",
    "a tap before we listened",
  ]) {
    test(`history-1: a page the browser is loading is let land (${how})`, async () => {
      const early = how === "a tap before we listened";
      Object.defineProperty(navigator, "userActivation", {
        value: { hasBeenActive: early },
        configurable: true,
      });
      const link = document.createElement("a");
      // Goes nowhere, so the test page stays; any unhandled link counts.
      link.href = "javascript:void 0";
      document.body.append(link);
      const root = await loading();
      if (how === "a plain link") {
        link.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
      if (how === "location.assign") {
        window.dispatchEvent(new Event("beforeunload"));
      }
      loaded();
      await act(() => wait(60));
      assert.equal(entries.length, 2, "our Back would have cancelled it");
      link.remove();
      Reflect.deleteProperty(navigator, "userActivation");
      await act(async () => root.unmount());
    });
  }

  test("a tap on something else doesn't keep the entry", async () => {
    const root = await loading();
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    loaded();
    await act(() => wait(60));
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });
});

/** VP-1: a save refreshes the page, and Next writes its state over ours. */
describe("a refresh under an open overlay (VP-1)", () => {
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const refreshed = { __NA: true, tree: "new" };
  const open = async () => {
    resetLayers();
    entries.splice(0, entries.length, "page");
    const root = createRoot(document.createElement("div"));
    const draw = (sheet: boolean, confirm = false) =>
      act(async () => root.render(createElement(Overlays, { sheet, confirm })));
    await draw(true);
    return { root, draw };
  };

  test("closing the overlay still takes its entry off", async () => {
    const { root, draw } = await open();
    window.history.replaceState(refreshed, "", "/tier-lists/1");
    assert.equal((entries[1] as { tree?: string }).tree, "new");
    await draw(false);
    await wait(40);
    assert.deepEqual(entries, ["page"]);
    await act(async () => root.unmount());
  });

  test("a page opened from it still takes the entry's place", async () => {
    const { root } = await open();
    window.history.replaceState(refreshed, "", "/tier-lists/1");
    window.history.pushState("next", "", "/wines/1");
    assert.deepEqual(entries, ["page", "next"]);
    await act(async () => root.unmount());
  });

  test("a replace with another address makes the entry the page's", async () => {
    const { root, draw } = await open();
    window.history.replaceState(refreshed, "", "/wines/1");
    assert.deepEqual(entries[1], refreshed);
    await draw(false);
    await wait(40);
    assert.equal(entries.length, 2, "the page just opened was stepped off");
    await act(async () => root.unmount());
  });
});
