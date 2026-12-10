/**
 * F-191 (V2-fid-11, FR-8): the desktop map's place pane draws a slim head
 * (MapPlacePane's prev/next, count, open, more, close) and then the place,
 * with no image: no photo, no map strip, no glass discs. The page keeps its
 * hero.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { PlacePaneTitle } from "./PlaceDetails";

describe("the place pane's head (F-191)", () => {
  it("is the name and its kinds, with no image or discs", () => {
    const html = renderToStaticMarkup(
      <PlacePaneTitle name="Cafe Hollander" meta="Cafe · Bar" />,
    );
    expect(html).toContain("Cafe Hollander");
    expect(html).toContain("Cafe · Bar");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("place-hero");
  });

  it("is what the pane variant draws; the page keeps PlaceHero", () => {
    const source = readFileSync(
      join(import.meta.dir, "PlaceDetails.tsx"),
      "utf8",
    );
    const block = source.slice(
      source.indexOf("const heroBlock"),
      source.indexOf("const intro"),
    );
    expect(block).toMatch(/pane \?\s*\(?\s*<PlacePaneTitle/);
    expect(block).toContain("<PlaceHero");
  });
});
