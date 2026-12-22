import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  isWorthKeeping,
  keepDraft,
  type NewListDraft,
  newListDraftKey,
  readDraft,
  storeDraft,
} from "./new-list-draft";

const KEY = newListDraftKey("u-1") ?? "";

const memory = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
};

const blank: NewListDraft = {
  name: "My places",
  description: "",
  privacy: "PRIVATE",
  list_type: "place",
  fromRatings: false,
};

describe("New list draft (LST-77)", () => {
  test("an untouched form leaves no draft", () => {
    const storage = memory();
    keepDraft(storage, KEY, blank, "place");
    assert.equal(readDraft(storage, KEY), null);
    assert.equal(isWorthKeeping({ ...blank, name: "" }, "place"), false);
  });

  test("a typed name, a description, another audience or kind is kept", () => {
    for (const change of [
      { name: "Weeknight bars" },
      { description: "Close to home" },
      { privacy: "FRIENDS" as const },
      { list_type: "wine", name: "My wines" },
      { fromRatings: true },
    ]) {
      assert.equal(isWorthKeeping({ ...blank, ...change }, "place"), true);
    }
  });

  test("kept on dismiss, read back whole, cleared on create", () => {
    const storage = memory();
    const draft: NewListDraft = {
      name: "Weeknight bars",
      description: "Close to home",
      privacy: "FRIENDS",
      list_type: "place",
      fromRatings: false,
    };
    keepDraft(storage, KEY, draft, "place");
    assert.deepEqual(readDraft(storage, KEY), draft);
    storeDraft(storage, KEY, null);
    assert.equal(readDraft(storage, KEY), null);
  });

  test("dismissing a form put back to blank forgets the old draft", () => {
    const storage = memory();
    keepDraft(storage, KEY, { ...blank, name: "Old" }, "place");
    keepDraft(storage, KEY, blank, "place");
    assert.equal(storage.map.has(KEY), false);
  });

  test("nobody else opens it, and it is not kept for nobody", () => {
    const storage = memory();
    keepDraft(storage, KEY, { ...blank, name: "Mine" }, "place");
    assert.equal(readDraft(storage, newListDraftKey("u-2")), null);
    keepDraft(storage, null, { ...blank, name: "Whose" }, "place");
    assert.equal(storage.map.size, 1);
    assert.equal(readDraft(storage, null), null);
  });

  test("a corrupt or foreign value reads as no draft, privacy as Only me", () => {
    const storage = memory();
    storage.setItem(KEY, "{not json");
    assert.equal(readDraft(storage, KEY), null);
    storage.setItem(KEY, JSON.stringify({ name: 3 }));
    assert.equal(readDraft(storage, KEY), null);
    storage.setItem(
      KEY,
      JSON.stringify({ name: "x", list_type: "beer", privacy: "ROOT" }),
    );
    assert.equal(readDraft(storage, KEY)?.privacy, "PRIVATE");
    assert.equal(readDraft(null, KEY), null);
  });
});
