/**
 * H5-136: `/add?cellar=` naming a friend's cellar shows the not-yours sheet
 * over it (F-28), as the cellar's own ＋ does; one of the viewer's own
 * cellars, or none, is the camera as before.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { print } from "graphql";
import {
  AddableCellarCountsQuery,
  countsOf,
  foreignCellarParam,
} from "./addable-cellars";

const own = [{ id: "c-mine" }, { id: "c-shared" }];

describe("foreignCellarParam (H5-136)", () => {
  it("a cellar the viewer may not add to is the one to ask about", () => {
    expect(foreignCellarParam("c-friend", own)).toBe("c-friend");
  });

  it("the viewer's own cellar, a blank or no id: nothing to ask", () => {
    expect(foreignCellarParam("c-mine", own)).toBeUndefined();
    expect(foreignCellarParam(undefined, own)).toBeUndefined();
    expect(foreignCellarParam(" ", own)).toBeUndefined();
  });

  it("/add draws the not-yours sheet for it before any camera", () => {
    const page = readFileSync(
      new URL(
        "../../app/(authenticated)/add/(index)/page.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    expect(page).toMatch(
      /foreignCellarParam\(one\(params\.cellar\), cellars\)[\s\S]*?notYoursSheetFor\([\s\S]*?<NotYoursOverCellar[\s\S]*?<CaptureSurface/,
    );
  });
});

describe("the count read (H5-181)", () => {
  const counts = { wine: 3, beer: 0, spirit: 0, coffee: 0, tea: 0, sake: 0 };

  it("reads Cellar.openCount, never a dashboard", () => {
    expect(
      countsOf({ itemCount: 3, itemCounts: counts, openCount: 2 }),
    ).toEqual({ itemCount: 3, noun: "bottles", openCount: 2 });
    const doc = print(AddableCellarCountsQuery);
    expect(doc).toMatch(/\bopenCount\b/);
    expect(doc).not.toMatch(/\bdashboard\b/);
  });
});
