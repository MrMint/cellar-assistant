/**
 * The shell's scroll restore (perf audit finding 7): the per-tab LRU store of
 * offsets, what each kind of navigation does, and one restore attempt
 * against a page that is or is not tall enough yet.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  RESTORE_GIVE_UP_MS,
  readScroll,
  restoreStep,
  SCROLL_STORE_KEY,
  saveScroll,
  scrollActionFor,
  scrollKey,
} from "./scroll-restore";
import {
  onRouterTransitionStart,
  takeNavigationType,
} from "./traverse-transition";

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

describe("one restore attempt", () => {
  const scroller = (scrollHeight: number, clientHeight = 700) => ({
    scrollHeight,
    clientHeight,
    scrollTop: 0,
  });

  test("applies the offset when the page can hold it", () => {
    const el = scroller(2000);
    assert.equal(restoreStep(el, 1300, 0), "done");
    assert.equal(el.scrollTop, 1300);
  });

  test("waits while the page is still too short", () => {
    const el = scroller(1000);
    assert.equal(restoreStep(el, 1300, 16), "retry");
    assert.equal(el.scrollTop, 0, "no partial jump while it waits");
  });

  test("gives up after a second, as far down as the page goes", () => {
    const el = scroller(1000);
    assert.equal(restoreStep(el, 1300, RESTORE_GIVE_UP_MS), "done");
    assert.equal(el.scrollTop, 300);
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
