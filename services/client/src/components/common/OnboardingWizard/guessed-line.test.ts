/**
 * F-213: the draft guess banner names an enum by its label ("Rosé"), as the
 * Style picker below it does, never the raw value ("ROSE").
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { formLayout } from "@/components/item/itemFormLayout";
import { guessedLineOf } from "./guessed-line";

describe("guessedLineOf", () => {
  const layout = formLayout("WINE", "create");

  test("a guessed style reads as its label, not the enum", () => {
    const line = guessedLineOf(layout, new Set(["name", "attributes.style"]), {
      name: "Dockside Rosé",
      "attributes.style": "ROSE",
    });
    assert.equal(line, "Dockside Rosé · Rosé");
    assert.doesNotMatch(line, /ROSE/);
  });

  test("free text and the maker stay as read; blanks drop out", () => {
    const line = guessedLineOf(
      layout,
      new Set(["name", "description", "brandName", "attributes.style"]),
      {
        name: "Some Wine",
        description: "",
        brandName: "Some Maker",
        "attributes.style": " ",
      },
    );
    assert.equal(line, "Some Wine · Some Maker");
  });

  test("a guessed country reads as its name", () => {
    const line = guessedLineOf(layout, new Set(["country"]), {
      country: "UNITED_STATES",
    });
    assert.notEqual(line, "UNITED_STATES");
  });
});
