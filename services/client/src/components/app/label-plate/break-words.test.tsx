/** VA-7: words in a narrow column break at a natural point. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LabelPlate } from "../LabelPlate";
import { BreakWords, longestWord } from "./break-words";

/** What draws the hyphen: CSS, so the text itself holds none. */
const HYPHEN = /<span class="before:content-\[&#x27;\\00AD&#x27;\]"><\/span>/;
const html = (text: string) => renderToStaticMarkup(<BreakWords text={text} />);

describe("BreakWords (VA-7)", () => {
  test("a slash is a place to break, and short words are left alone", () => {
    assert.equal(html("Mourvèdre/Monastrell"), "Mourvèdre/<wbr/>Monastrell");
    assert.equal(html("Sumatra Mandheling"), "Sumatra Mandheling");
  });

  test("a long word is its own box, with hyphens three letters from its ends", () => {
    const out = html("Old Gewürztraminer");
    assert.match(out, /^Old <span class="inline-block max-w-full">/);
    const drawn = out.match(/<span aria-hidden="true">(.*)<\/span><\/span>$/);
    const parts = (drawn?.[1] ?? "").split(HYPHEN);
    assert.ok(parts.length > 1);
    assert.equal(parts.join(""), "Gewürztraminer");
    assert.ok((parts[0]?.length ?? 0) >= 3 && (parts.at(-1)?.length ?? 0) >= 3);
  });

  test("k-cellars-2: a screen reader gets the stored word whole, and copying takes it once", () => {
    for (const word of ["Gewürztraminer", "Châteauneuf-du-Pape"]) {
      const out = html(word);
      assert.doesNotMatch(out, /\u00AD/);
      assert.ok(
        out.includes(`<span class="sr-only select-none">${word}</span>`),
      );
      const drawn = out.slice(out.indexOf('<span aria-hidden="true">'));
      assert.equal(drawn.split(/<[^>]*>/).join(""), word);
    }
  });

  test("the plate's name is sized for its longest word", () => {
    assert.equal(longestWord("Sumatra Mandheling"), 10);
    assert.equal(longestWord("Mourvèdre/Monastrell"), 10);
    const plate = renderToStaticMarkup(
      <LabelPlate type="COFFEE" plate={{ name: "Sumatra Mandheling" }} />,
    );
    assert.match(plate, /style="--plate-word:10"/);
  });
});
