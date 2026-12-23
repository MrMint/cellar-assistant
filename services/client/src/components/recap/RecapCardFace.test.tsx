/** H-59: a "New to you" tile has no photo to draw, so it draws its type. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RecapCardFace } from "./RecapCardFace";

const card = {
  kind: "NEW_TO_YOU",
  count: 2,
  newCount: null,
  chips: ["Gose", "Gose"],
  stamp: null,
} as const;
const types = (html: string) =>
  [...html.matchAll(/data-slot="type-glyph" data-type="(\w+)"/g)].map(
    (m) => m[1],
  );

test("a card's big number is light (R-508, LB40)", () => {
  const html = renderToStaticMarkup(
    <RecapCardFace card={{ ...card, count: 41, chips: [] }} />,
  );
  assert.match(html, /class="[^"]*font-light[^"]*text-\[64px\][^"]*">41</);
});

describe("New to you tiles (H-59)", () => {
  test("each draws its own type's glyph over its name", () => {
    const html = renderToStaticMarkup(
      <RecapCardFace card={{ ...card, itemTypes: ["BEER", "TEA"] }} />,
    );
    assert.deepEqual(types(html), ["BEER", "TEA"]);
  });
  test("a recap read without types still draws its names", () => {
    const html = renderToStaticMarkup(<RecapCardFace card={card} />);
    assert.deepEqual(types(html), []);
    assert.equal(html.match(/>Gose</g)?.length, 2);
  });
});
