/** F-190 (V2-fid-10): the table's Added column, from `MapPlaceRank.addedAt`. */
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlaceResult } from "../types";
import { PlaceTable, sortTable } from "./PlaceTable";

const noop = () => {};
const place = (id: string, name: string): PlaceResult =>
  ({
    id,
    name,
    primary_category: "cafe",
    categories: ["cafe"],
    location: { coordinates: [0, 0] },
  }) as unknown as PlaceResult;

const places = [place("a", "Alpha"), place("b", "Bravo"), place("c", "Cedar")];
const ranks = new Map([
  ["a", { rank: 1, band: 3 as const, addedAt: "2026-01-02T00:00:00Z" }],
  ["b", { rank: 2, band: 3 as const, addedAt: "2026-11-30T00:00:00Z" }],
]);

const table = (openId: string | null = null) =>
  renderToStaticMarkup(
    <PlaceTable
      places={places}
      origin={null}
      ranks={ranks}
      selectedId={null}
      openId={openId}
      hoveredId={null}
      isPicked={() => false}
      onOpen={noop}
      onPick={noop}
      onHover={noop}
    />,
  );

describe("PlaceTable Added (F-190)", () => {
  it("heads the last column Added and fills it from addedAt", () => {
    const html = table();
    const heads = [...html.matchAll(/<th[^>]*>(?:<button[^>]*>)?([^<]+)/g)].map(
      (m) => m[1],
    );
    expect(heads).toEqual(["#", "Name", "Kind", "Band", "Distance", "Added"]);
    expect(html).toContain('dateTime="2026-11-30T00:00:00Z"');
    expect(html).toContain('dateTime="2026-01-02T00:00:00Z"');
  });

  it("leaves Added blank for a place on no list", () => {
    const html = table();
    const cedar = html.slice(html.indexOf(">Cedar<"));
    const row = cedar.slice(0, cedar.indexOf("</tr>"));
    expect(row).not.toContain("<time");
  });

  it("sorts by Added, places on no list last either way", () => {
    const by = (direction: "asc" | "desc") =>
      sortTable(places, { column: "added", direction }, null, ranks).map(
        (p) => p.id,
      );
    expect(by("desc")).toEqual(["b", "a", "c"]);
    expect(by("asc")).toEqual(["a", "b", "c"]);
  });
});

describe("PlaceTable rows and the place pane (F-35)", () => {
  it("names the pane only while one is open (it is mounted only then)", () => {
    expect(table()).not.toContain("aria-controls");
    expect(table("a").match(/aria-controls="place-pane"/g)?.length).toBe(3);
  });
});
