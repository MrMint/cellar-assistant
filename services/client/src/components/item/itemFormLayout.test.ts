/**
 * F-22 (FD-D5): every field label on the item forms is in sentence case
 * ("Vineyard designation", not "Vineyard Designation"). An acronym (ABV,
 * IBU) keeps its capitals.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { editEntries, editLayout, formLayout } from "./itemFormLayout";

const TYPES = [
  "WINE",
  "BEER",
  "SPIRIT",
  "COFFEE",
  "SAKE",
  "TEA",
] as const satisfies readonly ApiItemType[];

/** A later word starting with a capital that is not an acronym. */
const titleCased = (label: string): boolean =>
  label
    .split(/\s+/)
    .slice(1)
    .some((word) => /^[A-Z][a-z]/.test(word));

const labels = (type: ApiItemType): string[] => [
  ...formLayout(type, "create").map((entry) => entry.label),
  ...formLayout(type, "edit").map((entry) => entry.label),
  ...editEntries(editLayout(type, "page")).map((entry) => entry.label),
  ...editEntries(editLayout(type, "sheet")).map((entry) => entry.label),
];

describe("item form labels are sentence case (F-22)", () => {
  for (const type of TYPES) {
    test(`${type.toLowerCase()}: no title-case label`, () => {
      assert.deepEqual(labels(type).filter(titleCased), []);
    });
  }

  test("wine's vineyard designation reads in sentence case", () => {
    assert.ok(labels("WINE").includes("Vineyard designation"));
  });
});
