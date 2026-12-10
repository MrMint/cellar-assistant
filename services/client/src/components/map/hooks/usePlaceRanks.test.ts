/**
 * F-150 (F-140, H5C-mapb2-1): `MapPlaceRanksQuery` is gone from
 * `queries.ts`; the hook's own doc comment no longer points at it as the
 * query it extends.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const source = readFileSync(new URL("./usePlaceRanks.ts", import.meta.url), {
  encoding: "utf8",
});

describe("usePlaceRanks: its comments name what exists (F-150)", () => {
  test("no doc comment says it is the deleted MapPlaceRanksQuery", () => {
    assert.doesNotMatch(source, /It is `MapPlaceRanksQuery`/);
    assert.doesNotMatch(source, /MapPlaceRanksQuery`\s*\(`queries\.ts`\)/);
  });
});
