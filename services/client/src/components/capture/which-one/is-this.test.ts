/**
 * `Is this it?` (decisions G, N22 b, c): the primary adds what the label
 * says, never the look-alike's other year.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { heldLine, isThisPrimary, readLine, readYear } from "./is-this";

const read = {
  name: "Grão Vasco Dão",
  year: "2010",
  maker: "Grão Vasco",
  itemType: "WINE" as const,
};

describe("isThisPrimary", () => {
  test("another vintage: `Add the 2010`, the label's year as an item of its own", () => {
    const primary = isThisPrimary(read, {
      name: "Grão Vasco Dão",
      year: "2012",
      inCellar: true,
    });
    assert.equal(primary.kind, "add-read");
    assert.equal(primary.label, "Add the 2010");
    assert.equal(primary.ariaLabel, "Yes: add the 2010 Grão Vasco Dão");
  });

  test("the same year is a bottle of the look-alike itself", () => {
    const primary = isThisPrimary(read, {
      name: "Grão Vasco Dão Reserva",
      year: "2010",
      inCellar: false,
    });
    assert.equal(primary.kind, "add-candidate");
    assert.equal(primary.label, "Add");
  });

  test("no year on the label: a bottle of the look-alike, `Add one more` when held", () => {
    const { year: _year, ...noYear } = read;
    const primary = isThisPrimary(noYear, {
      name: "Grão Vasco Dão",
      year: "2012",
      inCellar: true,
    });
    assert.equal(primary.kind, "add-candidate");
    assert.equal(primary.label, "Add one more");
  });
});

describe("the sheet's words", () => {
  test("the read's line: year · kind · maker, no number of confidence", () => {
    assert.equal(readLine(read), "2010 · Wine · Grão Vasco");
    assert.doesNotMatch(readLine(read), /%/);
  });

  test("the look-alike's bottles in the cellar, only when there are some", () => {
    assert.equal(heldLine(1, "Home Cellar"), "1 bottle in Home Cellar");
    assert.equal(heldLine(2, "Home Cellar"), "2 bottles in Home Cellar");
    assert.equal(heldLine(0, "Home Cellar"), null);
    assert.equal(heldLine(1, undefined), null);
  });

  test("a vintage as its year", () => {
    assert.equal(readYear("2010"), "2010");
    assert.equal(readYear("2010-01-01"), "2010");
    assert.equal(readYear(2010), "2010");
    assert.equal(readYear(""), undefined);
    assert.equal(readYear(undefined), undefined);
  });
});
