/** Drink tonight at Lake House Fridge has the same picks whenever the fixture is applied. */
import { describe, expect, it } from "vitest";
import { TONIGHT_LAST } from "../stages/tonight.ts";
import { CLOSING, closingDates } from "./closing.ts";

describe("closing", () => {
  it("covers the two beers the board keeps to the end", () => {
    expect(CLOSING.map((c) => c.name)).toEqual(
      expect.arrayContaining([...TONIGHT_LAST]),
    );
  });

  it("is the same number of days old on any day", () => {
    for (const now of [
      new Date(2026, 11, 2, 18),
      new Date(2027, 0, 20, 1),
      new Date(2028, 1, 29, 23),
    ]) {
      const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      expect(
        closingDates(now).map(
          (c) => (today - Date.parse(c.packaged_on)) / 864e5,
        ),
      ).toEqual(CLOSING.map((c) => c.days));
    }
  });
});
