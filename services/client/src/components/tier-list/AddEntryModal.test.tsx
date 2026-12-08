/**
 * F-153 / H5-50: the add picker's rows draw the entry's photo over the
 * kind's glyph (Tier-list add `.rph`), and the glyph alone without one.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CandidateRow } from "./AddEntryModal";
import type { AddEntryCandidate } from "./add-entry";

const wine: AddEntryCandidate = {
  id: "w-1",
  entityType: "wine",
  name: "A red",
  subtitle: "Red",
  myScore: null,
};

const thumbOf = (html: string): string =>
  /<span[^>]*data-slot="candidate-thumb"[^>]*>([\s\S]*?)<\/span>/.exec(
    html,
  )?.[1] ?? "";

describe("F-153: the picker's rows show the entry's photo", () => {
  test("a candidate with a photo draws it in the thumb, over the glyph", () => {
    const html = renderToStaticMarkup(
      <CandidateRow
        row={{ ...wine, photoUrl: "https://files.test/w-1.jpg" } as never}
        onList={false}
        busy={false}
        onToggle={() => {}}
      />,
    );
    assert.match(html, /data-slot="candidate-thumb"/);
    assert.match(html, /<img[^>]*w-1\.jpg/);
  });

  test("without one, the glyph alone", () => {
    const html = renderToStaticMarkup(
      <CandidateRow
        row={wine}
        onList={false}
        busy={false}
        onToggle={() => {}}
      />,
    );
    assert.doesNotMatch(html, /<img/);
    assert.match(thumbOf(html), /<svg/);
  });
});
