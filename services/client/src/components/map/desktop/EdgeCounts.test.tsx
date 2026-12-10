/**
 * F-182 (FR-16): the desktop map's town chips along its top edge, in place
 * of the edge arrows. H-17: each is a button outlined in the kit's 3:1
 * edge-2.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TownChip } from "../core/own-places";
import { EdgeCounts } from "./EdgeCounts";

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
});
