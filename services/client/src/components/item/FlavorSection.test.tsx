/**
 * The item page's Flavor section (board Cellars-Flavour): full, partial (some
 * axes unknown), loading, and the states that draw nothing (no profile, every
 * axis unknown).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { itemFlavourRows } from "@/components/taste/flavour-lines";
import { textOf } from "@/test-support/markup";
import { FlavorPanel } from "./FlavorSection";

const PLINY = [
  { axis: "bitterness", level: 3 },
  { axis: "sweetness", level: 1 },
  { axis: "body", level: 2 },
  { axis: "roast", level: 0 },
  { axis: "hoppy", level: 4 },
  { axis: "sourness", level: 0 },
  { axis: "fizz", level: 2 },
];

const drawn = (axes: { axis: string; level: number | null }[] | null) => {
  const rows = itemFlavourRows("BEER", axes);
  return rows === null
    ? null
    : renderToStaticMarkup(
        <FlavorPanel type="BEER" state={{ kind: "rows", rows }} />,
      );
};

const lit = (html: string) => (html.match(/data-lit="true"/g) ?? []).length;

describe("FlavorSection", () => {
  test("full: a row per beer axis in lexicon order, the level's word, the AI mark", () => {
    const html = drawn(PLINY) ?? "";
    const text = textOf(html);
    assert.ok(text.includes("Flavor"));
    assert.ok(text.includes("AI estimate"));
    assert.equal((html.match(/<li\b/g) ?? []).length, 7);
    assert.match(html, /aria-label="Bitterness: Very bitter"/);
    assert.match(html, /aria-label="Roast: No roast"/);
    assert.match(html, /aria-label="Hoppiness: Bursting with hops"/);
    // level k lights k cells: 3 + 1 + 2 + 0 + 4 + 0 + 2
    assert.equal(lit(html), 12);
    assert.ok(text.indexOf("Bitterness") < text.indexOf("Fizz"));
    assert.ok(!text.includes("%"));
  });

  test("level 0 lights no cell, level 4 all four", () => {
    const html =
      drawn([
        { axis: "roast", level: 0 },
        { axis: "hoppy", level: 4 },
      ]) ?? "";
    const roast = html.slice(html.indexOf("Roast: No roast"));
    const roastRow = roast.slice(0, roast.indexOf("</li>"));
    assert.equal(lit(roastRow), 0);
    const hops = html.slice(html.indexOf("Hoppiness: Bursting"));
    assert.equal(lit(hops.slice(0, hops.indexOf("</li>"))), 4);
  });

  test("partial: an unknown axis keeps its row, with Not known and no cells", () => {
    const html =
      drawn(
        PLINY.map((a) =>
          a.axis === "body" || a.axis === "fizz" ? { ...a, level: null } : a,
        ),
      ) ?? "";
    assert.equal((html.match(/<li\b/g) ?? []).length, 7);
    assert.match(html, /aria-label="Body: not known"/);
    assert.match(html, /aria-label="Fizz: not known"/);
    assert.equal((textOf(html).match(/Not known/g) ?? []).length, 2);
    assert.equal((html.match(/data-known="false"/g) ?? []).length, 2);
  });

  test("an axis the profile does not name reads as unknown", () => {
    const html = drawn(PLINY.filter((a) => a.axis !== "sourness")) ?? "";
    assert.match(html, /aria-label="Sourness: not known"/);
  });

  test("null: no profile draws nothing; every axis unknown draws nothing", () => {
    assert.equal(drawn(null), null);
    assert.equal(drawn(PLINY.map((a) => ({ ...a, level: null }))), null);
  });

  test("loading: Reading flavor, each row's real label over one skeleton bar, busy", () => {
    const html = renderToStaticMarkup(
      <FlavorPanel type="WINE" state={{ kind: "loading" }} />,
    );
    const text = textOf(html);
    assert.ok(text.includes("Reading flavor"));
    assert.ok(!text.includes("AI estimate"));
    assert.match(html, /aria-busy="true"/);
    for (const label of ["Sweetness", "Acidity", "Body", "Tannin", "Oak"]) {
      assert.ok(text.includes(label), label);
    }
    assert.equal((html.match(/data-slot="flavor-skeleton"/g) ?? []).length, 6);
  });

  test("never teal: no action colour on a reading", () => {
    const html = drawn(PLINY) ?? "";
    assert.ok(!/\bbg-act\b|\btext-act\b|bg-primary/.test(html));
  });
});
