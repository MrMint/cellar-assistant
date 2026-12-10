/**
 * "Your flavor" on /taste-profile (board Taste): the lean rows, the two floor
 * cases with their own words, the sparse-axis case, and the strip in the
 * kit's order with below-floor types marked.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { textOf } from "@/test-support/markup";
import { leanPanel, leanRow, leanTypes, type TypeLean } from "./flavour-lines";
import { YourFlavor } from "./profile/YourFlavor";

const BEER: TypeLean = {
  type: "BEER",
  items: 79,
  rated: 79,
  axes: [
    { axis: "bitterness", label: "Bitterness", lean: 0.2 },
    { axis: "sweetness", label: "Sweetness", lean: -0.2 },
    { axis: "roast", label: "Roast", lean: -0.3 },
  ],
};
const SAKE: TypeLean = { type: "SAKE", items: 5, rated: 13, axes: [] };
const SPIRIT: TypeLean = { type: "SPIRIT", items: 4, rated: 6, axes: [] };
const WINE_SPARSE: TypeLean = { type: "WINE", items: 9, rated: 12, axes: [] };

describe("leanPanel", () => {
  test("ready: the line says what it is built from; a word per axis nearest the mean", () => {
    const panel = leanPanel(BEER);
    assert.equal(panel.kind, "lean");
    if (panel.kind !== "lean") return;
    assert.equal(panel.from, "Your 79 rated beers with a flavor read lean");
    assert.deepEqual(
      panel.rows.map((r) => [r.label, r.word]),
      [
        ["Bitterness", "Moderately bitter"],
        ["Sweetness", "Off-dry"],
        ["Roast", "Lightly toasted"],
      ],
    );
  });

  test("below the floor, too few rated: asks for the rest", () => {
    const panel = leanPanel(SPIRIT);
    assert.equal(panel.kind, "floor");
    if (panel.kind !== "floor") return;
    assert.equal(panel.lit, 6);
    assert.equal(panel.count, "6 of 8 rated");
    assert.equal(panel.line, "Rate 2 more spirits to see your spirit lean");
    const one = leanPanel({ ...SPIRIT, rated: 7 });
    assert.equal(
      one.kind === "floor" && one.line,
      "Rate 1 more spirit to see your spirit lean",
    );
  });

  test("below the floor, rated enough but read too few: says so, asks for nothing", () => {
    const panel = leanPanel(SAKE);
    assert.equal(panel.kind, "floor");
    if (panel.kind !== "floor") return;
    assert.equal(panel.lit, 5);
    assert.equal(panel.count, null);
    assert.equal(
      panel.line,
      "5 of your 13 sakes have a flavor read · 8 needed",
    );
    assert.ok(!panel.line.includes("Rate"));
  });

  test("sparse: past the floor but no axis known on 8 items is the not-read-yet case", () => {
    const panel = leanPanel(WINE_SPARSE);
    assert.equal(panel.kind, "floor");
    if (panel.kind !== "floor") return;
    assert.ok(!panel.line.includes("Rate"));
    assert.match(panel.line, /flavor read yet/);
  });
});

describe("leanRow", () => {
  test("one bar from the centre: left of centre for a low lean, right for a high", () => {
    assert.deepEqual(
      [leanRow("BEER", { axis: "body", label: "Body", lean: -0.5 })].map(
        (r) => r && [r.left, r.width],
      ),
      [[25, 25]],
    );
    assert.deepEqual(
      [leanRow("BEER", { axis: "body", label: "Body", lean: 0.5 })].map(
        (r) => r && [r.left, r.width],
      ),
      [[50, 25]],
    );
    assert.equal(
      leanRow("BEER", { axis: "nope", label: "Nope", lean: 0 }),
      null,
    );
  });
});

describe("YourFlavor", () => {
  const html = renderToStaticMarkup(
    <YourFlavor byType={[SAKE, SPIRIT, BEER]} />,
  );
  const text = textOf(html);

  test("the strip is a tablist in the kit's order, the first type selected", () => {
    assert.deepEqual(
      leanTypes([SAKE, SPIRIT, BEER]).map((t) => t.type),
      ["BEER", "SPIRIT", "SAKE"],
    );
    assert.match(html, /role="tablist"[^>]*aria-label="Flavor by type"/);
    assert.match(html, /aria-selected="true"[^>]*>.*?Beer/);
    assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
  });

  test("below-floor segments carry the dashed mark and Not enough yet", () => {
    assert.equal((html.match(/data-slot="below-floor"/g) ?? []).length, 2);
    assert.equal(
      (html.match(/aria-description="Not enough yet"/g) ?? []).length,
      2,
    );
  });

  test("the lean panel: the AI mark, rows as listitems that lean, no cells, no teal", () => {
    assert.ok(text.includes("Your flavor"));
    assert.ok(text.includes("AI estimate"));
    assert.ok(text.includes("Your 79 rated beers with a flavor read lean"));
    assert.match(html, /role="tabpanel"[^>]*aria-label="Beer flavor"/);
    assert.match(html, /aria-label="Bitterness: leans moderately bitter"/);
    assert.equal((html.match(/data-slot="lean-fill"/g) ?? []).length, 3);
    assert.ok(!/\bbg-act\b|bg-primary/.test(html));
    assert.ok(!text.includes("%"));
  });

  test("a below-floor type selected first shows the floor card and no AI mark", () => {
    const floor = renderToStaticMarkup(<YourFlavor byType={[SAKE]} />);
    const words = textOf(floor);
    assert.ok(!words.includes("AI estimate"));
    assert.ok(
      words.includes("5 of your 13 sakes have a flavor read · 8 needed"),
    );
    assert.match(floor, /role="status"/);
    assert.equal((floor.match(/data-lit="true"/g) ?? []).length, 5);
  });

  test("nothing rated: nothing drawn", () => {
    assert.equal(renderToStaticMarkup(<YourFlavor byType={[]} />), "");
  });
});
