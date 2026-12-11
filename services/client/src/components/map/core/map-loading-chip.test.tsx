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
import { DESK_CHIP_ROW_BOTTOM } from "../utils/layout";
import {
  LOADING_CHIP_TOP,
  MapLoadingChip,
  mapListStatus,
  mapPillStatus,
} from "./MapStatusPill";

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

describe("mapPillStatus (W2-P1)", () => {
  test("a filter the server gave up on says zoom in, over In view's failure", () => {
    assert.equal(mapPillStatus("failed", true), "too-many");
    assert.equal(mapPillStatus("loading", true), "too-many");
    assert.equal(mapPillStatus(null, true), "too-many");
    assert.equal(mapPillStatus("failed", false), "failed");
    assert.equal(mapPillStatus(null, false), null);
  });
});

// F-245: the chip follows the panel's skeleton through the map's desk; that
// pairing (chip shown exactly while the skeleton is) is MapPanel.test.tsx's.
describe("MapLoadingChip, desktop's map while the list loads (F-187)", () => {
  test("draws nothing while no panel says its list is a skeleton", () => {
    assert.equal(
      stripStyleBlocks(renderToStaticMarkup(<MapLoadingChip />)),
      "",
    );
  });
});

describe("the pill clears the town chips (W2-D12)", () => {
  test("under the town row, the pill starts below the row's foot", () => {
    const step = Number(LOADING_CHIP_TOP.belowTowns.replace("top-", ""));
    assert.ok(step * 4 > DESK_CHIP_ROW_BOTTOM);
  });
});
