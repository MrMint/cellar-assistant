/**
 * H5-123 (LST-65, Social-Lists `recipe-share`): the recipe Share sheet's
 * body is the link preview card, then Copy link and Show code (More ways
 * only where the system has a share sheet, which a server render has not).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RecipeShareBody } from "./RecipeShare";

const words = (html: string) =>
  [
    ...html.matchAll(
      /<button[^>]*>(?:(?!<\/button>).)*?<span>([^<]+)<\/span>/g,
    ),
  ].map((match) => match[1]);

describe("RecipeShareBody", () => {
  test("the preview card, not the code, then Copy link and Show code", () => {
    const html = renderToStaticMarkup(
      <RecipeShareBody
        name="Paper Plane"
        url="https://x.test/share/recipes/r1"
        preview={{ type: "cocktail", authorName: "Sam", about: "Bright." }}
      />,
    );
    assert.match(html, /data-slot="recipe-share-preview"/);
    assert.match(html, /keep-dark/);
    assert.match(html, />Cocktail</);
    assert.match(html, />Paper Plane</);
    assert.match(html, />by Sam</);
    assert.match(html, />Bright\.</);
    assert.match(html, /data-slot="recipe-plate"/);
    assert.doesNotMatch(html, /QR code for/);
    assert.deepEqual(words(html), ["Copy link", "Show code"]);
  });

  test("no author or line: the card says only what it knows", () => {
    const html = renderToStaticMarkup(
      <RecipeShareBody name="Toast" url="https://x.test/r" preview={{}} />,
    );
    assert.match(html, />Recipe</);
    assert.doesNotMatch(html, />by /);
  });
});
