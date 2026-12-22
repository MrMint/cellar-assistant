/** VN-7: what is shown while a drink is read or saved. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AnimationShowcase } from "./AnimationShowcase";

test("a known kind draws its own glyph, and no words in capitals", () => {
  const html = renderToStaticMarkup(
    <AnimationShowcase itemType="TEA" statusText="Adding your tea" />,
  );
  assert.match(html, /data-slot="kind-glyph"/);
  assert.doesNotMatch(html, /<canvas/);
  assert.doesNotMatch(html, /uppercase/);
  assert.match(html, /Adding your tea/);
});

test("VM-1: a kind still being read draws none", () => {
  const html = renderToStaticMarkup(
    <AnimationShowcase itemType={null} statusText="Opening" />,
  );
  assert.doesNotMatch(html, /<canvas|kind-glyph/);
});
