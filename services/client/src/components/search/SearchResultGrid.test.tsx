/**
 * H-121: a barcode's or a photo's match says what it is, so a picture that
 * fails to load has the kind's glyph to stand in for it (`ResultRow`).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { rowFromResult } from "./SearchResultGrid";

test("a match with a picture still says which item it is", () => {
  const row = rowFromResult({
    id: "s1",
    type: "SAKE",
    name: "Demo",
    displayImageUrl: "http://localhost/gone.jpg",
  });
  assert.equal(row.thumb.kind, "image");
  assert.deepEqual(row.look, { kind: "item", itemId: "s1", itemType: "SAKE" });
});
