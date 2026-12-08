/**
 * The Check in draft kept between openings (RSH-18): per account and item,
 * never the photo, and gone once sent or cleared.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import {
  forgetDraft,
  isEmptyDraft,
  keepDraft,
  keptDraftKey,
  parseKeptDraft,
  readKeptDraft,
} from "./kept-draft";
import { EMPTY_DRAFT } from "./log-draft";

const store = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  sessionStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
};

beforeEach(() => store.clear());

const DRAFT = {
  ...EMPTY_DRAFT,
  score: 4,
  note: "Still that pepper",
  tags: ["pepper", "bramble"],
  photoFileId: "f1",
};

describe("kept draft", () => {
  test("one account's draft is never another's (F-57)", () => {
    keepDraft("me", "w1", DRAFT);
    assert.equal(readKeptDraft("ana", "w1"), null);
    assert.equal(readKeptDraft("me", "w2"), null, "per item");
    assert.deepEqual(readKeptDraft("me", "w1"), {
      ...DRAFT,
      photoFileId: null,
    });
  });

  test("nobody signed in keeps nothing", () => {
    keepDraft(null, "w1", DRAFT);
    assert.equal(store.size, 0);
    assert.equal(readKeptDraft(null, "w1"), null);
  });

  test("an emptied or forgotten draft is gone", () => {
    keepDraft("me", "w1", DRAFT);
    keepDraft("me", "w1", EMPTY_DRAFT);
    assert.equal(store.has(keptDraftKey("me", "w1")), false);
    keepDraft("me", "w1", DRAFT);
    forgetDraft("me", "w1");
    assert.equal(readKeptDraft("me", "w1"), null);
  });

  test("a photo alone is not a draft worth keeping", () => {
    keepDraft("me", "w1", { ...EMPTY_DRAFT, photoFileId: "f1" });
    assert.equal(store.size, 0);
  });

  test("anything malformed reads as no draft", () => {
    assert.equal(parseKeptDraft("{"), null);
    assert.equal(parseKeptDraft("[]"), null);
    assert.equal(parseKeptDraft('"x"'), null);
    assert.deepEqual(
      parseKeptDraft(
        JSON.stringify({ note: "ok", tags: ["a", 3], place: { id: 1 } }),
      ),
      { ...EMPTY_DRAFT, note: "ok", tags: ["a"] },
    );
  });

  test("isEmptyDraft: a blank note is nothing written", () => {
    assert.equal(isEmptyDraft({ ...EMPTY_DRAFT, note: "  " }), true);
    assert.equal(isEmptyDraft({ ...EMPTY_DRAFT, score: 3 }), false);
  });
});
