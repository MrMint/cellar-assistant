/**
 * F-37: the chips To finish's pane offers from a `suggestNewItemDetails`
 * answer. Only fields the draft does not already hold that value for; never
 * the name or the vintage; a closed list only takes its own options.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { draftSuggestions, suggestInput } from "./suggest";

describe("draftSuggestions", () => {
  test("offers country and the type's own fields, not the name or the vintage", () => {
    const offered = draftSuggestions(
      { itemType: "WINE" },
      { name: "Hillside Garnacha", country: "SPAIN" },
      {
        name: "Another name",
        country: "FRANCE",
        wine: { style: "RED", vintage: "2019" },
      },
    );
    const paths = offered.map((proposal) => proposal.path);
    assert.ok(paths.includes("country"));
    assert.ok(paths.includes("attributes.style"));
    assert.equal(paths.includes("name"), false);
    assert.equal(paths.includes("attributes.vintage"), false);
    const country = offered.find((proposal) => proposal.path === "country");
    assert.equal(country?.value, "FRANCE");
    assert.equal(country?.display, "France");
  });

  test("a value the draft already holds is not an offer; junk JSON is none", () => {
    assert.deepEqual(
      draftSuggestions(
        { itemType: "WINE" },
        { name: "Hillside Garnacha", country: "SPAIN" },
        { country: "SPAIN" },
      ),
      [],
    );
    assert.deepEqual(
      draftSuggestions({ itemType: "WINE" }, { name: "x" }, "not json"),
      [],
    );
  });
});

describe("suggestInput", () => {
  test("sends the draft's own fields as context, scalars only", () => {
    assert.deepEqual(
      suggestInput(
        { country: "SPAIN", attributes: { style: "RED", grapes: ["a"] } },
        "Hillside Garnacha",
      ),
      {
        name: "Hillside Garnacha",
        country: "SPAIN",
        brandName: null,
        attributes: { style: "RED" },
      },
    );
  });
});
