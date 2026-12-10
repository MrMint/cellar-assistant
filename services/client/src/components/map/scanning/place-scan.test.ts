import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  PLACE_SCAN_SLOW_MS,
  type PlaceScanRow,
  placeScanState,
} from "./place-scan";

const NOW = Date.parse("2026-11-24T18:00:00Z");

const row = (extra: Partial<PlaceScanRow> = {}): PlaceScanRow => ({
  id: "s1",
  placeId: "p1",
  processingStatus: "completed",
  scannedAt: "2026-11-24T17:00:00Z",
  processedAt: "2026-11-24T17:01:00Z",
  ...extra,
});

describe("the Menu section's scan (O-7)", () => {
  test("no scan of this place is none, even with others' places scanned", () => {
    assert.deepEqual(placeScanState([], "p1", NOW), { kind: "none" });
    assert.deepEqual(placeScanState([row({ placeId: "p2" })], "p1", NOW), {
      kind: "none",
    });
  });

  test("a stopped scan is skipped: the section shows the scan before it (H5-86)", () => {
    const state = placeScanState(
      [
        row({ id: "stopped", processingStatus: "failed", stopped: true }),
        row({ id: "old" }),
      ],
      "p1",
      NOW,
    );
    assert.deepEqual(state, {
      kind: "read",
      id: "old",
      at: "2026-11-24T17:01:00Z",
    });
    assert.deepEqual(
      placeScanState(
        [row({ processingStatus: "failed", stopped: true })],
        "p1",
        NOW,
      ),
      { kind: "none" },
    );
  });

  test("the newest scan of this place wins (rows come newest first)", () => {
    const state = placeScanState(
      [
        row({ id: "other", placeId: "p2" }),
        row({ id: "new", processingStatus: "failed" }),
        row({ id: "old" }),
      ],
      "p1",
      NOW,
    );
    assert.deepEqual(state, { kind: "failed", id: "new" });
  });

  test("a read scan names its date and opens its own page", () => {
    assert.deepEqual(placeScanState([row()], "p1", NOW), {
      kind: "read",
      id: "s1",
      at: "2026-11-24T17:01:00Z",
    });
  });

  test("still reading; slow only after the threshold (scan-slow)", () => {
    const started = (ms: number) =>
      row({
        processingStatus: "processing",
        scannedAt: new Date(NOW - ms).toISOString(),
      });
    assert.deepEqual(placeScanState([started(10_000)], "p1", NOW), {
      kind: "reading",
      id: "s1",
      slow: false,
    });
    assert.deepEqual(placeScanState([started(PLACE_SCAN_SLOW_MS)], "p1", NOW), {
      kind: "reading",
      id: "s1",
      slow: true,
    });
    assert.deepEqual(
      placeScanState(
        [row({ processingStatus: "pending", scannedAt: null })],
        "p1",
        NOW,
      ),
      { kind: "reading", id: "s1", slow: false },
    );
  });
});
