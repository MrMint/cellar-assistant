/**
 * An elsewhere row's meta (H5-78; Cellars-Shelves `elsewhere`): the rating,
 * then the subtitle, parted by the line's gap. Never a " · " that starts the
 * line when the rating is read as an image.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => ({ data: null }),
}));

const { ElsewhereMeta } = await import("./CellarSearchElsewhere");

/** The line as read with the rating image left out. */
const shownText = (html: string) =>
  html
    .replace(/<span role="img"[\s\S]*?<\/svg><\/span>/, "")
    .replace(/<[^>]+>/g, "");

describe("CellarSearchElsewhere row meta", () => {
  test("rated: no dot between the rating and the subtitle", () => {
    const out = renderToStaticMarkup(
      <ElsewhereMeta mine={4.5} meta="Demo Brewing · Amber" />,
    );
    assert.match(out, /aria-label="Your rating: /);
    assert.equal(shownText(out), "Demo Brewing · Amber");
    assert.doesNotMatch(out, /> · </);
  });

  test("unrated: the subtitle alone", () => {
    const out = renderToStaticMarkup(
      <ElsewhereMeta mine={null} meta="Demo Brewing" />,
    );
    assert.doesNotMatch(out, /role="img"/);
    assert.equal(shownText(out), "Demo Brewing");
  });
});
