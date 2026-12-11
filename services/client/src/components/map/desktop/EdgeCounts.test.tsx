/**
 * F-182 (FR-16): the desktop map's town chips along its top edge, in place
 * of the edge arrows. H-17: each is a button outlined in the kit's 3:1
 * edge-2.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TownChip } from "../core/own-places";
import { coveringTowns, EdgeCounts, MINE_REACH_PX } from "./EdgeCounts";

const chip = (town: string, count: number, fit = false): TownChip => ({
  town,
  count,
  fit,
  turn: 90,
  points: [],
  label: `${fit ? "+" : ""}${count}`,
  aria: fit
    ? `${count} places more in ${town}, fit them all in view`
    : `${count} places in ${town}, move the map there`,
});

describe("EdgeCounts (town chips, F-182)", () => {
  test("draws one chip per town with its count, along the top edge", () => {
    const html = renderToStaticMarkup(
      <EdgeCounts
        towns={[chip("Madison", 14, true), chip("Milwaukee", 28)]}
        onShowPoints={() => {}}
      />,
    );
    assert.match(html, /data-slot="map-towns"/);
    assert.match(html, /aria-label="Places beyond this view"/);
    assert.match(html, /\btop-3\b/);
    const towns = [...html.matchAll(/data-slot="map-town"/g)];
    assert.equal(towns.length, 2);
    assert.match(html, />Madison<\/span><span[^>]*>\+14</);
    assert.match(html, />Milwaukee<\/span><span[^>]*>28</);
    assert.match(
      html,
      /aria-label="28 places in Milwaukee, move the map there"/,
    );
    // The arrows are gone (FR-16).
    assert.doesNotMatch(html, /map-edge-count/);
  });

  test("each chip is a button outlined in edge-2, never edge", () => {
    const html = renderToStaticMarkup(
      <EdgeCounts
        towns={[chip("Madison", 2), chip("Verona", 1)]}
        onShowPoints={() => {}}
      />,
    );
    const buttons = [...html.matchAll(/<button[^>]*class="([^"]*)"/g)].map(
      (m) => m[1] ?? "",
    );
    assert.equal(buttons.length, 2);
    for (const classes of buttons) {
      assert.match(classes, /\bborder-edge-2\b/);
      assert.doesNotMatch(classes, /\bborder-(edge|line|input)(?![\w-])/);
    }
  });

  test("draws nothing when none of yours lies beyond the view", () => {
    assert.equal(
      renderToStaticMarkup(<EdgeCounts towns={[]} onShowPoints={() => {}} />),
      "",
    );
  });

  test("with the place pane open the row starts past it, not under it (F-247)", () => {
    const row = (paneOpen: boolean) =>
      /data-slot="map-towns"[^>]*class="([^"]*)"|class="([^"]*)"[^>]*data-slot="map-towns"/.exec(
        renderToStaticMarkup(
          <EdgeCounts
            towns={[chip("Madison", 14, true), chip("Milwaukee", 28)]}
            onShowPoints={() => {}}
            paneOpen={paneOpen}
          />,
        ),
      );
    const classes = (paneOpen: boolean) => {
      const m = row(paneOpen);
      return m?.[1] ?? m?.[2] ?? "";
    };
    // The pane is 440 (w-110); the row keeps its 12 inset past it.
    assert.match(classes(true), /\bleft-113\b/);
    assert.doesNotMatch(classes(true), /\bleft-3\b/);
    assert.match(classes(false), /\bleft-3\b/);
  });

  test("one row, like the phone's: it scrolls under an edge fade, never wraps (P5)", () => {
    const html = renderToStaticMarkup(
      <EdgeCounts
        towns={[
          chip("Madison", 14, true),
          chip("Milwaukee", 28),
          chip("Chicago", 9),
          chip("Green Bay", 3),
        ]}
        onShowPoints={() => {}}
        paneOpen
      />,
    );
    const classes =
      /<fieldset[^>]*class="([^"]*)"/.exec(html)?.[1] ?? "no fieldset";
    // Bounded by the map on both sides, one row inside that width.
    assert.match(classes, /\bright-3\b/);
    assert.doesNotMatch(classes, /\bflex-wrap\b/);
    assert.match(classes, /\boverflow-x-auto\b/);
    // A chip past the edge fades out rather than being cut (F-272).
    assert.match(classes, /mask-image:linear-gradient\(to_right/);
    // In the phone's order: the order the chips came in.
    const towns = [
      ...html.matchAll(/data-slot="map-town"[^>]*aria-label="([^"]*)"/g),
    ];
    assert.equal(towns.length, 4);
    // The gaps between chips leave the map draggable; the chips still take taps.
    assert.match(classes, /\bpointer-events-none\b/);
    const buttons = [...html.matchAll(/<button[^>]*class="([^"]*)"/g)];
    assert.equal(buttons.length, 4);
    for (const m of buttons)
      assert.match(m[1] ?? "", /\bpointer-events-auto\b/);
  });
});

describe("W2-D7: a town chip never hides one of your places", () => {
  // Chicago z15 at 1440: the town row at y 12–64, Moxy (#1) at y 61.
  const chips = [
    { town: "Chicago", box: { left: 500, top: 16, right: 620, bottom: 60 } },
    { town: "Milwaukee", box: { left: 628, top: 16, right: 760, bottom: 60 } },
  ];
  test("the chip over your place is the covering one", () => {
    const covering = coveringTowns(chips, [{ x: 560, y: 61 }]);
    assert.deepEqual([...covering], ["Chicago"]);
  });
  test("a place clear of the row covers nothing", () => {
    assert.equal(coveringTowns(chips, [{ x: 560, y: 120 }]).size, 0);
  });
  test("a place's pin reaches past its point", () => {
    assert.ok(MINE_REACH_PX >= 20);
    assert.equal(
      coveringTowns(chips, [{ x: 560, y: 60 + MINE_REACH_PX - 1 }]).size,
      1,
    );
  });
});
