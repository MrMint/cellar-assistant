/**
 * FI1-10: a no-photo spirit is drawn with the board's bottle, never the
 * cocktail glass (the martini outline was the old spirit glyph).
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SpiritGlyph } from "./glyphs";

test("SpiritGlyph draws the board's bottle, not a cocktail glass", () => {
  const markup = renderToStaticMarkup(<SpiritGlyph aria-hidden />);
  expect(markup).toContain(
    'd="M10 2h4v4l2 3v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3z"',
  );
  expect(markup).not.toContain("M4 4h16l-8 9z");
});
