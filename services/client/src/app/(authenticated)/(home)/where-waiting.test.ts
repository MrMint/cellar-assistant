/**
 * V3-6: Home jumped when the where block settled, by the height of the
 * picked place's actions. The pick's kind is marked on `<html>` while the
 * page is parsed, and the placeholder keeps that state's height.
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { PICK_TTL_MS, WHERE_PICK_KEY } from "@/components/capture/where";
import { WHERE_KIND_SCRIPT } from "./WhereBlockFallback";

GlobalRegistrator.register({ url: "http://localhost/" });

const marked = (stored: string | null): string | undefined => {
  if (stored !== null) localStorage.setItem(WHERE_PICK_KEY, stored);
  new Function(WHERE_KIND_SCRIPT)();
  return document.documentElement.dataset.where;
};

describe("the pick's kind is marked before paint (V3-6)", () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.where;
  });

  test("a place that still counts", () => {
    const pick = { kind: "place", id: "p", name: "Bar", at: Date.now() };
    assert.equal(marked(JSON.stringify(pick)), "place");
  });

  test("nothing for no pick, a stale one, or one that cannot be read", () => {
    assert.equal(marked(null), undefined);
    const at = Date.now() - PICK_TTL_MS - 1000;
    assert.equal(
      marked(JSON.stringify({ kind: "place", id: "p", name: "Bar", at })),
      undefined,
    );
    assert.equal(marked("{not json"), undefined);
  });
});
