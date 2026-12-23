/** The row's `action` (R-493): one line with the stars, the score small. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RatingInput } from "./RatingInput";

const score = (html: string) =>
  /data-slot="rating-score" class="([^"]*)"/.exec(html)?.[1] ?? "";

describe("RatingInput", () => {
  test("alone, the score is the large one", () => {
    const html = renderToStaticMarkup(
      <RatingInput value={4} onChange={() => {}} />,
    );
    assert.match(score(html), /\bt-score\b/);
  });

  test("R-493: an action sits at the end of the stars' line, beside a small score", () => {
    const html = renderToStaticMarkup(
      <RatingInput
        value={4}
        onChange={() => {}}
        action={<button type="button">Clear</button>}
      />,
    );
    assert.match(html, /<button type="button">Clear<\/button><\/div><\/div>$/);
    assert.match(score(html), /\bt-title\b/);
    assert.doesNotMatch(score(html), /\bt-score\b/);
  });

  test("R-536: Clear rating ends the stars' line too, and is there only with a rating", () => {
    const html = (value: number | null) =>
      renderToStaticMarkup(
        <RatingInput value={value} onChange={() => {}} onClear={() => {}} />,
      );
    assert.match(html(4), /Clear rating<\/button><\/div><\/div>$/);
    assert.match(score(html(4)), /\bt-title\b/);
    assert.doesNotMatch(html(null), /Clear rating/);
  });
});
