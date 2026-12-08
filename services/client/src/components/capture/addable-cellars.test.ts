/**
 * H5-136: `/add?cellar=` naming a friend's cellar shows the not-yours sheet
 * over it (F-28), as the cellar's own ＋ does; one of the viewer's own
 * cellars, or none, is the camera as before.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { foreignCellarParam } from "./addable-cellars";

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
