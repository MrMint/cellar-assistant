/**
 * F-5 (FR-2): a scan stuck reading for over two minutes is a failure the page
 * names, timed from the scan's own `scannedAt` so a reload cannot restart it.
 * F-11: an Undo (`RESET`) puts a line back on its question.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MenuItemView, SuggestionView } from "../adapter";
import { isStuckReading, lineMatch, STUCK_READING_MS } from "./scan-progress";

const T0 = Date.parse("2026-12-10T10:00:00.000Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();

describe("isStuckReading (F-5)", () => {
  test("a scan reading past two minutes has stuck, from its own timestamp", () => {
    const scannedAt = at(0);
    for (const processingStatus of ["pending", "processing"] as const) {
      assert.equal(
        isStuckReading({ processingStatus, scannedAt }, T0 + 60_000),
        false,
      );
      assert.equal(
        isStuckReading(
          { processingStatus, scannedAt },
          T0 + STUCK_READING_MS + 1,
        ),
        true,
      );
    }
  });
  test("a scan that finished, failed, or has no timestamp has not stuck", () => {
    const late = T0 + 60 * 60_000;
    for (const processingStatus of ["completed", "failed"] as const) {
      assert.equal(
        isStuckReading({ processingStatus, scannedAt: at(0) }, late),
        false,
      );
    }
    assert.equal(
      isStuckReading({ processingStatus: "processing", scannedAt: null }, late),
      false,
    );
  });
});

describe("lineMatch after an Undo (F-11)", () => {
  const suggestion = (
    state: { accepted?: boolean; rejected?: boolean } = {},
  ): SuggestionView => ({
    id: "a",
    menu_scan_id: "s",
    place_menu_item_id: "l1",
    menu_item_name: "line",
    confidence_score: 0.8,
    match_reasoning: null,
    created_at: null,
    pending: state.accepted === undefined && state.rejected === undefined,
    accepted: state.accepted === true,
    suggested: { id: "w1", name: "Pinot", href: "/wines/w1" },
  });
  const line = (
    matched: MenuItemView["matched_item"] = null,
  ): Pick<MenuItemView, "id" | "matched_item"> => ({
    id: "l1",
    matched_item: matched,
  });
  const undo = new Map([["a", "RESET" as const]]);

  test("an undone Not this asks the question again", () => {
    const got = lineMatch(line(), [suggestion({ rejected: true })], undo);
    assert.equal(got.kind === "suggested" && got.suggestion.id, "a");
  });
  test("an undone That's it asks again, even before the line's match clears", () => {
    const accepted = suggestion({ accepted: true });
    assert.equal(lineMatch(line(), [accepted], undo).kind, "suggested");
    const stillMatched = line({ id: "w1", name: "Pinot", type: "wine" });
    assert.equal(lineMatch(stillMatched, [accepted], undo).kind, "suggested");
  });
  test("a match the undone suggestion did not make stays", () => {
    const other = line({ id: "w9", name: "Other", type: "wine" });
    assert.equal(
      lineMatch(other, [suggestion({ accepted: true })], undo).kind,
      "matched",
    );
  });
});
