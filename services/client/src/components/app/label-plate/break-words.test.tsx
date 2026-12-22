/** VA-7: words in a narrow column break at a natural point. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LabelPlate } from "../LabelPlate";
import { BreakWords, longestWord } from "./break-words";

/** What draws the hyphen: CSS, so the text itself holds none. */
const HYPHEN =
  /<span class="before:content-\[&#x27;\\00AD&#x27;\/&#x27;&#x27;\]"><\/span>/;
const html = (text: string) => renderToStaticMarkup(<BreakWords text={text} />);

describe("BreakWords (VA-7)", () => {
  test("a slash is a place to break, and short words are left alone", () => {
    assert.equal(html("Mourvèdre/Monastrell"), "Mourvèdre/<wbr/>Monastrell");
    assert.equal(html("Sumatra Mandheling"), "Sumatra Mandheling");
  });

  test("a long word is its own box, with hyphens three letters from its ends", () => {
    const out = html("Old Gewürztraminer");
    assert.match(out, /^Old <span class="inline-block max-w-full">/);
    const parts = out
      .slice(out.indexOf(">") + 1, out.lastIndexOf("</span>"))
      .split(HYPHEN);
    assert.ok(parts.length > 1);
    assert.equal(parts.join(""), "Gewürztraminer");
    assert.ok((parts[0]?.length ?? 0) >= 3 && (parts.at(-1)?.length ?? 0) >= 3);
  });

  test("k-cellars-2: the text is the word as stored, with no hidden characters", () => {
    for (const word of ["Gewürztraminer", "Châteauneuf-du-Pape"])
      assert.equal(html(word).replace(/<[^>]*>/g, ""), word);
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
