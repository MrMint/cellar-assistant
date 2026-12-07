/**
 * ITM-11 / ITM-95: a date fact carries its year only when it is not this
 * year ("Nov 8", "Nov 8, 2025"), the kit's `dateFact`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dateFactOptions } from "./Timestamp";

const NOW = new Date(2026, 11, 6, 12);
const fmt = (date: Date) =>
  date.toLocaleString("en-US", dateFactOptions(date, NOW));

describe("dateFactOptions", () => {
  test("this year: month and day only", () => {
    assert.equal(fmt(new Date(2026, 10, 8, 12)), "Nov 8");
  });
  test("another year: the year too", () => {
    assert.equal(fmt(new Date(2025, 10, 8, 12)), "Nov 8, 2025");
  });
});
