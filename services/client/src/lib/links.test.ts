import { expect, test } from "bun:test";
import { ALL_BOTTLES_HREF, ALL_OPEN_HREF, drinkHref } from "./links";

test("every bottle, every open one, and a bottle's page with its pour (T1)", () => {
  expect(ALL_BOTTLES_HREF).toBe("/cellars/all");
  expect(ALL_OPEN_HREF).toBe("/cellars/all?open=1");
  expect(drinkHref({ id: "b1", cellarId: "c1", type: "WINE" })).toBe(
    "/cellars/c1/wines/b1?act=pour",
  );
});
