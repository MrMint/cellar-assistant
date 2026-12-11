/**
 * F-77 (FR-11): on the phone, a view with no visited places says so and
 * offers Clear Visited, never "No places in view" with no reason.
 */
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PlaceList } from "./PlaceList";

const empty = (visited: boolean) =>
  renderToStaticMarkup(
    <PlaceList
      places={[]}
      origin={null}
      title="In view"
      loading={false}
      query=""
      globalSearch={false}
      onOpen={() => {}}
      onAddPlace={() => {}}
      onSearchEverywhere={() => {}}
      visited={visited}
      onClearVisited={() => {}}
    />,
  );

describe("the empty view under the Visited filter (F-77)", () => {
  it("says no visited places are in view and offers Clear Visited", () => {
    const out = empty(true);
    expect(out).toContain("No visited places in view");
    expect(out).toContain("Clear Visited");
    expect(out).not.toContain("No places in view");
  });

  it("without the filter, the plain empty state with Add a place", () => {
    const out = empty(false);
    expect(out).toContain("No places in view");
    expect(out).not.toContain("Visited");
  });
});
