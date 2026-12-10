import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { BandFilters, PlaceFilters } from "./PlaceFilters";

const render = (listName: string | null) =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <PlaceFilters
        kinds={[]}
        total={0}
        mine
        mineAvailable
        onKindsChange={() => {}}
        onMineChange={() => {}}
        listName={listName}
      />,
    ),
  );

describe("the map's filter row on a list's link (F-191, CC-6)", () => {
  test("names the list, lit, and no Mine chip claims a friend's list", () => {
    const out = render("Their bars");
    assert.match(
      out,
      /aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Their bars/,
    );
    assert.doesNotMatch(out, />Mine</);
  });

  test("with no list link, Mine as before", () => {
    assert.match(render(null), />Mine</);
  });
});

describe("the map's chips (PLC-4, WALK-31)", () => {
  test("carry no counts, and desktop says Bar as the phone does", () => {
    const desktop = stripStyleBlocks(
      renderToStaticMarkup(
        <PlaceFilters
          variant="desktop"
          kinds={[]}
          total={12}
          mine={false}
          mineAvailable
          onKindsChange={() => {}}
          onMineChange={() => {}}
        />,
      ),
    );
    assert.match(desktop, />Bar</);
    assert.doesNotMatch(desktop, />Drinks</);
    const phone = render(null);
    for (const word of ["Mine", "Coffee", "Food", "Bar"]) {
      assert.match(phone, new RegExp(`>${word}</span>|>${word}<`));
    }
    assert.doesNotMatch(phone, /tabular/);
  });

  test("a list's map offers its five bands, none lit", () => {
    const out = renderToStaticMarkup(
      <BandFilters bands={[]} onBandsChange={() => {}} />,
    );
    for (const name of [
      "Outstanding",
      "Very good",
      "Good",
      "Mediocre",
      "Bad",
    ]) {
      assert.ok(out.includes(name), name);
    }
    assert.doesNotMatch(out, /aria-pressed="true"/);
  });
});
