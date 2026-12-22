/**
 * The shell's scroll restore (perf audit finding 7): the per-tab LRU store of
 * offsets, what each kind of navigation does, and one restore attempt
 * against a page that is or is not tall enough yet.
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type * as ScrollRestore from "./scroll-restore";
import {
  RESTORE_GIVE_UP_MS,
  readHere,
  readScroll,
  restoreWhenTall,
  SCROLL_HERE_KEY,
  SCROLL_STORE_KEY,
  saveScroll,
  scrollActionFor,
  scrollKey,
} from "./scroll-restore";
import {
  onRouterTransitionStart,
  takeNavigationType,
} from "./traverse-transition";

GlobalRegistrator.register({ url: "http://localhost/" });
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement, useRef } = await import("react");
const { createRoot } = await import("react-dom/client");

/** A `Storage` over a Map, optionally refusing writes (a full quota). */
function memoryStorage(refuse = false): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => {
      map.delete(k);
    },
    setItem: (k, v) => {
      if (refuse) throw new Error("QuotaExceededError");
      map.set(k, v);
    },
  };
}

describe("scrollKey", () => {
  test("pathname alone, or pathname plus its search", () => {
    assert.equal(scrollKey("/favorites", ""), "/favorites");
    assert.equal(scrollKey("/favorites", "?"), "/favorites");
    assert.equal(
      scrollKey("/favorites", "?kind=recipes"),
      "/favorites?kind=recipes",
    );
  });
});

describe("the offset store", () => {
  test("each page keeps its own offset, so a chain of Backs finds each", () => {
    const s = memoryStorage();
    saveScroll(s, "/cellars", 400);
    saveScroll(s, "/cellars/c1/items", 1200);
    saveScroll(s, "/wines/w1", 80);
    assert.equal(readScroll(s, "/wines/w1"), 80);
    assert.equal(readScroll(s, "/cellars/c1/items"), 1200);
    assert.equal(readScroll(s, "/cellars"), 400);
    assert.equal(readScroll(s, "/rankings"), null);
  });

  test("a save replaces the page's offset and makes it the newest", () => {
    const s = memoryStorage();
    saveScroll(s, "/a", 10, 2);
    saveScroll(s, "/b", 20, 2);
    saveScroll(s, "/a", 30, 2);
    saveScroll(s, "/c", 40, 2);
    // `/b` was the least recently saved, so it is the one dropped.
    assert.equal(readScroll(s, "/b"), null);
    assert.equal(readScroll(s, "/a"), 30);
    assert.equal(readScroll(s, "/c"), 40);
    assert.equal(
      (JSON.parse(s.getItem(SCROLL_STORE_KEY) ?? "[]") as unknown[]).length,
      2,
    );
  });

  test("offsets are whole, non-negative pixels", () => {
    const s = memoryStorage();
    saveScroll(s, "/a", 120.6);
    saveScroll(s, "/b", -30);
    assert.equal(readScroll(s, "/a"), 121);
    assert.equal(readScroll(s, "/b"), 0);
  });

  test("garbage, a full quota or no storage is a missing offset, never a throw", () => {
    const s = memoryStorage();
    s.setItem(SCROLL_STORE_KEY, "{not json");
    assert.equal(readScroll(s, "/a"), null);
    s.setItem(SCROLL_STORE_KEY, JSON.stringify([["/a", "x"], ["/b", 5], 7]));
    assert.equal(readScroll(s, "/a"), null);
    assert.equal(readScroll(s, "/b"), 5);
    assert.doesNotThrow(() => saveScroll(memoryStorage(true), "/a", 5));
    assert.doesNotThrow(() => saveScroll(null, "/a", 5));
    assert.equal(readScroll(null, "/a"), null);
  });
});

describe("what a navigation does to the scroller", () => {
  test("Back and Forward restore the page's saved offset", () => {
    assert.deepEqual(scrollActionFor("traverse", 900), {
      kind: "restore",
      top: 900,
    });
  });

  test("a traversal to a page with no offset (or 0) starts at the top", () => {
    assert.deepEqual(scrollActionFor("traverse", null), { kind: "top" });
    assert.deepEqual(scrollActionFor("traverse", 0), { kind: "top" });
  });

  test("a push starts at the top, even onto a page with an offset", () => {
    assert.deepEqual(scrollActionFor("push", 900), { kind: "top" });
  });

  test("a replace (a filter) and a first load leave the scroll alone", () => {
    assert.deepEqual(scrollActionFor("replace", 900), { kind: "keep" });
    assert.deepEqual(scrollActionFor(null, 900), { kind: "keep" });
  });
});

describe("a restore that may have to wait", () => {
  let height = 0;
  let el: HTMLElement;
  let cancel: () => void = () => {};
  let ended = 0;
  const frame = () => new Promise((resolve) => setTimeout(resolve, 40));
  const start = (contentHeight: number, top = 1300) => {
    ended = 0;
    height = contentHeight;
    el = document.createElement("main");
    let at = 95; // What the last page left, cut to the skeleton's height.
    Object.defineProperties(el, {
      clientHeight: { get: () => 700 },
      scrollHeight: { get: () => height },
      scrollTop: {
        get: () => at,
        set: (value: number) => {
          at = Math.min(Math.max(0, value), height - 700);
        },
      },
    });
    document.body.append(el);
    cancel = restoreWhenTall(el, top, () => {
      ended += 1;
    });
  };
  afterEach(() => {
    cancel();
    document.body.innerHTML = "";
  });

  test("applies the offset at once when the page can hold it", () => {
    start(2000);
    assert.equal(el.scrollTop, 1300);
    assert.equal(ended, 1);
  });

  test("V3-3: rows arriving above don't move it, until the person acts", () => {
    start(2000);
    assert.equal(el.style.overflowAnchor, "none");
    window.dispatchEvent(new Event("touchstart"));
    assert.equal(el.style.overflowAnchor, "");
    assert.equal(el.scrollTop, 1300);
  });

  test("V3-3: waits at the top through a skeleton that outlasts a second", async () => {
    start(795);
    assert.equal(el.scrollTop, 0, "no partial jump while it waits");
    const real = performance.now.bind(performance);
    performance.now = () => real() + 1500;
    try {
      await frame();
      assert.equal(ended, 0);
      height = 4000;
      await frame();
    } finally {
      performance.now = real;
    }
    assert.equal(el.scrollTop, 1300);
    assert.equal(ended, 1);
  });

  test("past the cap a page still too short stays at the top, and stays put", async () => {
    start(1000);
    const real = performance.now.bind(performance);
    performance.now = () => real() + RESTORE_GIVE_UP_MS;
    try {
      await frame();
    } finally {
      performance.now = real;
    }
    assert.equal(ended, 1);
    height = 4000;
    await frame();
    assert.equal(el.scrollTop, 0);
  });

  for (const type of ["touchstart", "wheel", "pointerdown", "keydown"]) {
    test(`the person's ${type} ends the wait for good`, async () => {
      start(1000);
      document.body.dispatchEvent(new Event(type, { bubbles: true }));
      height = 4000;
      await frame();
      assert.equal(el.scrollTop, 0);
      assert.equal(ended, 1);
    });
  }

  test("a scroll ends the wait where the person is", async () => {
    start(1000);
    el.scrollTop = 200;
    el.dispatchEvent(new Event("scroll"));
    height = 4000;
    await frame();
    assert.equal(el.scrollTop, 200);
  });

  test("an open sheet wins", async () => {
    start(1000);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div role="dialog" data-state="open"></div>',
    );
    height = 4000;
    await frame();
    assert.equal(el.scrollTop, 0);
    assert.equal(ended, 1);
  });
});

describe("the offset a reload puts back", () => {
  test("is this entry's own, never an older visit's to the same page", () => {
    const s = memoryStorage();
    saveScroll(s, "/cellars", 400);
    assert.equal(readHere(s, "/cellars"), null);
    s.setItem(SCROLL_HERE_KEY, JSON.stringify(["/cellars", 0]));
    assert.equal(readHere(s, "/cellars"), 0);
    assert.equal(readHere(s, "/map"), null);
    s.setItem(SCROLL_HERE_KEY, "{not json");
    assert.equal(readHere(s, "/cellars"), null);
    assert.equal(readHere(null, "/cellars"), null);
  });
});

describe("the navigation kind the restore reads", () => {
  test("Next's hook records every kind, and it is taken once", () => {
    onRouterTransitionStart("/cellars", "push");
    assert.equal(takeNavigationType(), "push");
    assert.equal(takeNavigationType(), null);
    onRouterTransitionStart("/cellars?x=1", "replace");
    assert.equal(takeNavigationType(), "replace");
  });
});

describe("a load of the page", () => {
  // The reload flag is read once per document: each case takes a fresh module.
  const realEntries = performance.getEntriesByType.bind(performance);
  let copy = 0;
  let unmount = () => {};
  afterEach(async () => {
    await act(async () => unmount());
    performance.getEntriesByType = realEntries;
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    document.body.innerHTML = "";
  });

  /** Load `/cellars<hash>` after `here` was the offset on screen. */
  const load = async (
    type: "reload" | "navigate",
    { here, hash = "" }: { here: unknown; hash?: string },
  ) => {
    copy += 1;
    const { useShellScrollRestore } = (await import(
      `./scroll-restore?load=${copy}`
    )) as typeof ScrollRestore;
    performance.getEntriesByType = (() => [
      { type },
    ]) as unknown as typeof performance.getEntriesByType;
    // An older visit to the same page, which only Back may use.
    sessionStorage.setItem(
      "ca-scroll-positions",
      JSON.stringify([["/cellars", 400]]),
    );
    sessionStorage.setItem("ca-scroll-here", JSON.stringify(here));
    window.history.replaceState(null, "", `/cellars${hash}`);
    function Shell({ pathname }: { pathname: string }) {
      const ref = useRef<HTMLElement | null>(null);
      useShellScrollRestore(ref, pathname, "");
      return createElement("main", {
        ref: (el: HTMLElement | null) => {
          ref.current = el;
          if (el === null) return;
          Object.defineProperties(el, {
            clientHeight: { configurable: true, get: () => 700 },
            scrollHeight: { configurable: true, get: () => 5000 },
          });
        },
      });
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    unmount = () => root.unmount();
    const go = async (pathname: string) =>
      act(async () => root.render(createElement(Shell, { pathname })));
    await go("/cellars");
    return {
      go,
      top: () => container.querySelector("main")?.scrollTop,
    };
  };

  test("a reload puts this entry's own offset back", async () => {
    const page = await load("reload", { here: ["/cellars", 900] });
    assert.equal(page.top(), 900);
  });
  test("a reload of an entry left at the top stays there", async () => {
    const page = await load("reload", { here: ["/cellars", 0] });
    assert.equal(page.top(), 0);
  });
  test("a new visit starts at the top", async () => {
    const page = await load("navigate", { here: ["/cellars", 900] });
    assert.equal(page.top(), 0);
  });
  test("a #hash wins over the reload's offset", async () => {
    const page = await load("reload", {
      here: ["/cellars", 900],
      hash: "#wines",
    });
    assert.equal(page.top(), 0);
  });
  test("a link after a reload starts at the top, even back onto the page", async () => {
    const page = await load("reload", { here: ["/cellars", 900] });
    onRouterTransitionStart("/map", "push");
    await page.go("/map");
    assert.equal(page.top(), 0);
    onRouterTransitionStart("/cellars", "push");
    await page.go("/cellars");
    assert.equal(page.top(), 0);
    assert.deepEqual(
      JSON.parse(sessionStorage.getItem("ca-scroll-here") ?? "null"),
      ["/cellars", 0],
    );
  });
});
