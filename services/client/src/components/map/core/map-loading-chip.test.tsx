/**
 * F-187 (V2-fid-7, Map-desktop `loading`): while the list is a skeleton the
 * map carries a small "Loading places" chip at its top; nothing once the
 * places are in, while a search runs, or when the load failed (the list
 * column says that once, F-185).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { MapLoadingChip, mapListStatus } from "./MapStatusPill";

const list = (over: Partial<Parameters<typeof mapListStatus>[0]> = {}) => ({
  loading: true,
  failed: false,
  query: "",
  places: [] as readonly unknown[],
  ...over,
});

describe("mapListStatus", () => {
  test("first load is loading; a failure is failed; else nothing", () => {
    assert.equal(mapListStatus(list()), "loading");
    assert.equal(mapListStatus(list({ failed: true })), "failed");
    assert.equal(mapListStatus(list({ places: [{}] })), null);
    assert.equal(mapListStatus(list({ query: "ramen" })), null);
    assert.equal(mapListStatus(list({ loading: false })), null);
  });
});

describe("MapLoadingChip, desktop's map while the list loads (F-187)", () => {
  const render = (l: ReturnType<typeof list>) =>
    stripStyleBlocks(renderToStaticMarkup(<MapLoadingChip list={l} />));

  test("draws the Loading places chip at the map's top", () => {
    const html = render(list());
    assert.match(html, /data-slot="map-loading-chip"/);
    assert.match(html, /data-status="loading"/);
    assert.ok(html.includes("Loading places"));
  });

  test("draws nothing once loaded, while searching, or on failure", () => {
    assert.equal(render(list({ places: [{}] })), "");
    assert.equal(render(list({ query: "ramen" })), "");
    assert.equal(render(list({ failed: true })), "");
  });
});
