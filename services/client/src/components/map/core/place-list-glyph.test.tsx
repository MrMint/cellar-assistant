import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlaceResult } from "../types";
import { PlaceList } from "./PlaceList";

const place = (id: string, primary: string): PlaceResult => ({
  id,
  name: id,
  primary_category: primary,
  categories: [primary],
  location: { coordinates: [0, 0] },
});

const rowFor = (primary: string) => {
  const out = renderToStaticMarkup(
    <PlaceList
      places={[place("Row", primary)]}
      origin={null}
      title="In view"
      loading={false}
      query=""
      globalSearch={false}
      onOpen={() => {}}
      onAddPlace={() => {}}
      onSearchEverywhere={() => {}}
    />,
  );
  return out.slice(out.indexOf("<li"));
};

describe("a list row's glyph is the pin's glyph (F-192)", () => {
  it("a beer bar's row draws the beer glyph, not the cocktail glass", () => {
    const row = rowFor("beer_bar");
    expect(row).toContain("lucide-kit-beer");
    expect(row).not.toContain("lucide-martini");
  });

  it("an izakaya's row draws the food glyph, as its pin does", () => {
    const row = rowFor("izakaya");
    expect(row).toContain("lucide-kit-food");
    expect(row).not.toContain("lucide-martini");
  });

  it("a wine bar's row draws the wine glyph; a cocktail bar keeps the glass", () => {
    expect(rowFor("wine_bar")).toContain("lucide-kit-wine");
    expect(rowFor("cocktail_bar")).toContain("lucide-martini");
  });
});

describe("the list's count agrees with the pins (F-12, FR-6)", () => {
  const listOf = (places: PlaceResult[], clustered: number) =>
    renderToStaticMarkup(
      <PlaceList
        places={places}
        origin={null}
        title="In view"
        loading={false}
        query=""
        globalSearch={false}
        onOpen={() => {}}
        onAddPlace={() => {}}
        onSearchEverywhere={() => {}}
        clustered={clustered}
      />,
    );

  it("counts the clustered places in the heading and says where they are", () => {
    const out = listOf([place("A", "cafe"), place("B", "wine_bar")], 63);
    expect(out).toMatch(/In view<\/h2><span[^>]*>65<\/span>/);
    expect(out).toContain(
      "63 more places in clusters on the map. Zoom in to list them.",
    );
  });

  it("never says no places in view over a map of clusters", () => {
    const out = listOf([], 26);
    expect(out).not.toContain("No places in view");
    expect(out).toMatch(/In view<\/h2><span[^>]*>26<\/span>/);
    expect(out).toContain("26 places in clusters on the map.");
    // F-68: the line sticks to the foot of the dock's scroll, whole.
    expect(out).toMatch(/data-slot="map-list-clustered"[^>]*sticky -bottom-4/);
    // R-490: the dock's full-width foot, over the scroller's px-4 pb-4 too
    // (a sticky foot rests above that padding, hence -bottom-4),
    // so no row shows beside or under it.
    const line = /data-slot="map-list-clustered" class="([^"]*)"/.exec(out);
    for (const name of ["-mx-4", "-mb-4", "px-4", "bg-surface-1"]) {
      expect(line?.[1]?.split(" ")).toContain(name);
    }
  });

  it("still says no places in view when the view is empty", () => {
    expect(listOf([], 0)).toContain("No places in view");
  });
});

describe("a search that found nothing (F-69, Map board search-none)", () => {
  it("draws Search Google Maps in ink with an ink-3 chevron", () => {
    const out = renderToStaticMarkup(
      <PlaceList
        places={[]}
        origin={null}
        title="Places"
        loading={false}
        query="ramen"
        globalSearch={false}
        onOpen={() => {}}
        onAddPlace={() => {}}
        onSearchEverywhere={() => {}}
      />,
    );
    const link = out.slice(out.indexOf('data-slot="map-search-google"') - 400);
    const tag = link.slice(link.lastIndexOf("<a", 400), link.indexOf(">", 400));
    expect(tag).toContain("text-ink");
    expect(tag).not.toContain("text-act-ink");
    expect(link).toMatch(/Search Google Maps<svg[^>]*text-ink-3/);
  });
});
