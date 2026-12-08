/**
 * F-199 (RV2-9): a visitor on a friend's bottle sees whose cellar it is —
 * Cellars-Pour `visitor`: "This bottle", the owner's avatar, "<owner>'s
 * <cellar>" and its state.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => <img alt={props.alt} />,
}));

const { VisitorBottle, visitorCellarName } = await import("./VisitorBottle");

const bottle = {
  cellarId: "c1",
  cellarName: "Home Cellar",
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
};

describe("VisitorBottle (F-199)", () => {
  test("names the owner's cellar, with their initials", () => {
    const html = renderToStaticMarkup(
      <VisitorBottle
        itemType="WINE"
        bottle={{
          ...bottle,
          owner: { displayName: "Sam Rivera", avatarUrl: null },
        }}
      />,
    );
    assert.match(html, /This bottle/);
    assert.match(html, /Sam Rivera’s Home Cellar/);
    assert.match(html, />SR</);
    assert.match(html, /href="\/cellars\/c1\/items"/);
    assert.match(html, /Sealed/);
  });

  test("without an owner name, the cellar alone", () => {
    assert.equal(visitorCellarName(null, "Home Cellar"), "Home Cellar");
    assert.equal(visitorCellarName(null, null), "Their cellar");
  });
});
