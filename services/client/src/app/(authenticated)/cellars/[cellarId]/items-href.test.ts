import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cellarItemsHref } from "./items-href";

describe("/cellars/<id> redirect keeps the query (F-197)", () => {
  test("?view=rows survives the redirect to /items", () => {
    assert.equal(
      cellarItemsHref("c1", { view: "rows" }),
      "/cellars/c1/items?view=rows",
    );
  });
  test("no query, no trailing ?", () => {
    assert.equal(cellarItemsHref("c 1", {}), "/cellars/c%201/items");
  });
  test("repeated keys are all kept", () => {
    assert.equal(
      cellarItemsHref("c1", { t: ["a", "b"], x: undefined }),
      "/cellars/c1/items?t=a&t=b",
    );
  });
});
