/**
 * F-77 (FR-11): on the phone, a view with no visited places says so and
 * offers Clear Visited, never "No places in view" with no reason.
 */
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { inViewRemainderText } from "./in-view-count";
import { clusteredWords, PlaceList } from "./PlaceList";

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

describe("C-1 (FR-3): the foot past the cap says more than", () => {
  it("is exact under the cap", () => {
    expect(inViewRemainderText(2565, 500)).toBe("2,065");
    expect(inViewRemainderText(10_000, 500)).toBe("9,500");
  });

  it("is a lower bound past the cap, never 10,001 − listed", () => {
    expect(inViewRemainderText(10_001, 500)).toBe("more than 9,500");
    expect(inViewRemainderText(10_001, 0)).toBe("more than 10,000");
  });

  it("the list's foot reads it so (W-P7: was “9501 more places”)", () => {
    expect(clusteredWords(9501, 500)).toBe(
      "More than 9,500 other places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(10_001, 0)).toBe(
      "More than 10,000 places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(63, 37)).toBe(
      "63 more places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(1, 0)).toBe(
      "1 place in clusters on the map. Zoom in to list them.",
    );
  });

  it("W2-P3: from z13 (no clusters) it counts what is not listed yet, and says nothing of clusters", () => {
    expect(clusteredWords(1093, 100, true)).toBe("1,093 more places in view.");
    expect(clusteredWords(1, 0, true)).toBe("1 place in view.");
    expect(clusteredWords(10_001, 500, true)).toBe(
      "More than 9,500 other places in view.",
    );
    expect(clusteredWords(1093, 100, true)).not.toMatch(/cluster|Zoom in/);
  });
});

describe("a filtered search (MAP-1)", () => {
  const search = (filters: string[]) =>
    renderToStaticMarkup(
      <PlaceList
        places={[]}
        origin={null}
        title="Places"
        loading={false}
        query="lantern"
        globalSearch
        onOpen={() => {}}
        onAddPlace={() => {}}
        onSearchEverywhere={() => {}}
        filters={filters}
        onClearFilters={() => {}}
      />,
    );

  it("names the filter and offers to clear it before adding a duplicate", () => {
    const out = search(["Coffee"]);
    expect(out).toContain("No place called “lantern” in Coffee");
    expect(out.indexOf("Clear filter")).toBeGreaterThan(-1);
    expect(out.indexOf("Clear filter")).toBeLessThan(
      out.indexOf("Add a place"),
    );
    expect(search([])).not.toContain("Clear filter");
  });
});

describe("nothing in view (FRESH-15, MAP-14)", () => {
  const view = (over: Partial<Parameters<typeof PlaceList>[0]>) =>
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
        {...over}
      />,
    );

  it("leads to the nearest town of yours, Add a place second", () => {
    const out = view({
      nearest: {
        town: "Minneapolis",
        count: 11,
        fit: false,
        turn: 0,
        points: [],
        label: "11 yours",
        aria: "",
      },
      onShowPoints: () => {},
    });
    expect(out.indexOf("Show 11 in Minneapolis")).toBeGreaterThan(-1);
    expect(out.indexOf("Show 11 in Minneapolis")).toBeLessThan(
      out.indexOf("Add a place"),
    );
  });

  it("offline it says so, and never that there are no places", () => {
    const out = view({ offline: true });
    expect(out).toContain("offline");
    expect(out).not.toContain("No places in view");
  });
});
