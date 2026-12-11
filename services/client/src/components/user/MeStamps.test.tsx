/**
 * F-52 (WALK-B-8): "Your stamps 3 of 4" names the fourth. A kind not yet
 * stamped is drawn as a locked stamp that says what earns it, so the count
 * never points at a stamp the page doesn't show.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { lockedKinds, MeStampsView } from "./MeStamps";

const stamp = (kind: string, count: number) =>
  ({ kind, tier: 1, count }) as never;

describe("Me's stamps name the ones still to earn (F-52)", () => {
  test("3 of 4: the fourth is drawn, locked, with what earns it", () => {
    const markup = renderToStaticMarkup(
      <MeStampsView
        stamps={[stamp("STYLES", 12), stamp("REGIONS", 5), stamp("TYPES", 3)]}
        passport={null}
      />,
    );
    assert.match(markup, /3 of 4/);
    assert.equal(markup.match(/data-slot="me-stamp-locked"/g)?.length, 1);
    assert.match(markup, /aria-label="Not yet: 3 recipes made"/);
    assert.doesNotMatch(markup, /gold/);
  });

  test("lockedKinds keeps the contract's order", () => {
    assert.deepEqual(lockedKinds([stamp("REGIONS", 5)]), [
      "STYLES",
      "TYPES",
      "RECIPES",
    ]);
    assert.deepEqual(
      lockedKinds([
        stamp("STYLES", 5),
        stamp("REGIONS", 5),
        stamp("TYPES", 3),
        stamp("RECIPES", 3),
      ]),
      [],
    );
  });
});
