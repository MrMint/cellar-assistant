/**
 * F-77 (FR-11): Me's places link opens the map filtered to places you've
 * been. The filter row says so with a lit Visited chip, and a tap clears it.
 */
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { visitedOnly } from "../hooks/useMapList";
import { PlaceFilters } from "./PlaceFilters";

const row = (visited: boolean) =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <PlaceFilters
        kinds={[]}
        mine={false}
        mineAvailable
        onKindsChange={() => {}}
        onMineChange={() => {}}
        visited={visited}
        onVisitedClear={() => {}}
      />,
    ),
  );

describe("the Visited chip (F-77)", () => {
  it("is lit, first in the row, while the filter is on", () => {
    const out = row(true);
    expect(out).toMatch(/aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Visited/);
    expect(out.indexOf("Visited")).toBeLessThan(out.indexOf("Mine"));
  });

  it("is not drawn when the filter is off", () => {
    expect(row(false)).not.toContain("Visited");
  });

  it("is on for ?visitStatuses=visited alone, as the map filters", () => {
    expect(visitedOnly(["visited"])).toBe(true);
    expect(visitedOnly([])).toBe(false);
    expect(visitedOnly(["unvisited"])).toBe(false);
    expect(visitedOnly(["visited", "unvisited"])).toBe(false);
  });
});
