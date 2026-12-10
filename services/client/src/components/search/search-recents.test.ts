/**
 * HOM-27 — search's Recent: what a result row keeps, newest first, per
 * account, and forgotten on sign-out.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  forgetSearchRecents,
  parseRecents,
  RECENTS_CAP,
  readRecents,
  recentFromRow,
  recentsKey,
  withRecent,
  writeRecents,
} from "./search-recents";

const memoryStore = () => {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
};

const place = recentFromRow("places", {
  key: "p1",
  title: "Corner Bar",
  description: "Cocktail bar",
  href: "/places/p1",
  thumb: { kind: "rank", rank: 6, band: 5 },
});
const list = recentFromRow("lists", {
  key: "l1",
  title: "Every place, ranked",
  description: "113 places",
  href: "/tier-lists/l1",
  thumb: { kind: "icon", icon: "list" },
});

describe("a row as a recent", () => {
  test("the kind's word leads its line; a stale rank or photo becomes the kind's glyph", () => {
    assert.deepEqual(place, {
      key: "places:p1",
      section: "places",
      title: "Corner Bar",
      line: "Place · Cocktail bar",
      href: "/places/p1",
      thumb: { kind: "icon", icon: "place" },
    });
    assert.equal(list?.line, "List · 113 places");
    const item = recentFromRow("items", {
      key: "WINE:w1",
      title: "Lytton Springs",
      description: "Red wine · Ridge",
      href: "/wines/w1",
      thumb: { kind: "image", url: "https://x/y.jpg", placeholder: null },
      look: { kind: "item", itemId: "w1", itemType: "WINE" },
    });
    assert.equal(item?.line, "Item · Red wine · Ridge");
    assert.deepEqual(item?.thumb, { kind: "item", itemType: "WINE" });
  });

  test("a row that opens nothing is not kept", () => {
    assert.equal(
      recentFromRow("people", {
        key: "u1",
        title: "Alberta",
        thumb: { kind: "avatar", url: null, name: "Alberta" },
      }),
      null,
    );
  });
});

describe("the list", () => {
  test("newest first, one entry a thing, at most the cap", () => {
    if (place === null || list === null) throw new Error("fixtures");
    assert.deepEqual(
      withRecent([place, list], list).map((entry) => entry.key),
      ["lists:l1", "places:p1"],
    );
    let many = [place];
    for (let i = 0; i < RECENTS_CAP + 3; i += 1)
      many = withRecent(many, { ...list, key: `lists:${i}` });
    assert.equal(many.length, RECENTS_CAP);
    assert.equal(many[0]?.key, `lists:${RECENTS_CAP + 2}`);
  });

  test("a stored value is read defensively; an off-site href is never kept", () => {
    if (place === null) throw new Error("fixtures");
    assert.deepEqual(parseRecents(null), []);
    assert.deepEqual(parseRecents("not json"), []);
    assert.deepEqual(parseRecents('{"a":1}'), []);
    assert.deepEqual(
      parseRecents(
        JSON.stringify([
          place,
          { ...place, key: "x", href: "https://evil.example" },
          { ...place, key: "y", href: "//evil.example" },
          { ...place, key: "z", section: "nope" },
        ]),
      ),
      [place],
    );
  });
});

describe("the store, per account (F-57's rule)", () => {
  test("one account's recents are never another's; nobody signed in keeps none", () => {
    if (place === null) throw new Error("fixtures");
    const store = memoryStore();
    writeRecents("alice", [place], store);
    assert.deepEqual(readRecents("alice", store), [place]);
    assert.deepEqual(readRecents("bob", store), []);
    writeRecents(null, [place], store);
    assert.deepEqual(Array.from(store.map.keys()), [recentsKey("alice")]);
    assert.deepEqual(readRecents(null, store), []);
  });

  test("Clear empties the account's key; sign-out forgets every account's", () => {
    if (place === null) throw new Error("fixtures");
    const store = memoryStore();
    writeRecents("alice", [place], store);
    writeRecents("bob", [place], store);
    store.setItem("ca.other", "kept");
    writeRecents("alice", [], store);
    assert.equal(store.getItem(recentsKey("alice")), null);
    forgetSearchRecents(store);
    assert.deepEqual(Array.from(store.map.keys()), ["ca.other"]);
  });

  test("C-core-9: sign-out also forgets the old shared query recents", () => {
    // `ca:recent-searches` was one list for every account on the device;
    // nothing writes it now, but a previous account's queries sat there.
    const store = memoryStore();
    store.setItem("ca:recent-searches", JSON.stringify(["old query"]));
    store.setItem("ca.other", "kept");
    forgetSearchRecents(store);
    assert.deepEqual(Array.from(store.map.keys()), ["ca.other"]);
  });

  test("blocked storage never throws", () => {
    const broken = {
      length: 1,
      key: () => {
        throw new Error("blocked");
      },
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    assert.deepEqual(readRecents("alice", broken), []);
    writeRecents("alice", [], broken);
    forgetSearchRecents(broken);
    assert.deepEqual(readRecents("alice", null), []);
  });
});
