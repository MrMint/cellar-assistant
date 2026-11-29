/**
 * `CellarTile`'s photo blurs in from its stored placeholder: the cellar grid,
 * Home's "Continue", Favourites and brand shelves all draw their photos
 * through it, and before this it took a URL alone — so on a slow network each
 * photo painted top-down over a flat surface with nothing behind it.
 *
 * Server-rendered on purpose: the point of the placeholder is that it is in
 * the first HTML, before any script runs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { rgbaToThumbHash } from "thumbhash";
import { CellarTile } from "./CellarTile";

/** A 4×3 amber image, hashed and stored as the actor host stores it. */
const storedThumbHash = (): string => {
  const rgba = new Uint8Array(4 * 3 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([200, 140, 40, 255], i);
  return `th:${btoa(String.fromCharCode(...rgbaToThumbHash(4, 3, rgba)))}`;
};

const tile = (photoPlaceholder: string | null) =>
  renderToStaticMarkup(
    <CellarTile
      name="Demo Ale"
      photoUrl="/demo-photo.jpg"
      photoPlaceholder={photoPlaceholder}
    />,
  );

describe("CellarTile — photo placeholder", () => {
  test("a stored ThumbHash is the photo's blurred background in the first HTML", () => {
    const html = tile(storedThumbHash());
    assert.match(
      html,
      /<img[^>]*background-image:url\(&quot;data:image\/png;base64,/,
    );
  });

  test("a legacy plaiceholder body still blurs in", () => {
    const html = tile("png;base64,iVBORw0KGgo=");
    assert.match(
      html,
      /background-image:url\(&quot;data:image\/png;base64,iVBORw0KGgo=/,
    );
  });

  test("no placeholder, no background", () => {
    assert.doesNotMatch(tile(null), /background-image/);
  });
});
