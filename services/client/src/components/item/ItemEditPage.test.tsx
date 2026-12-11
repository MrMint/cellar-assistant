/**
 * The edit surfaces' layouts (F-103 Cellars-Pour `edit`, F-104 Cellar-flow
 * `edit`) and the Edit details page's compact bar title (FI2-2).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ITEM_TYPES } from "@/components/cellar-api/itemTypes";
import { ITEM_FORM_RULES } from "@/components/item-api/itemFormRules";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/cellars/c1/wines/b1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

const { editEntries, editLayout, slotPath } = await import("./itemFormLayout");
const { pickedMaker } = await import("./ItemForm");
const { ItemAppBar } = await import("./ItemAppBar");

const words = (type: (typeof ITEM_TYPES)[number], surface: "page" | "sheet") =>
  editLayout(type, surface).map((row) => row.map((slot) => slot.label));

describe("Edit details, the page (F-103, Cellars-Pour edit)", () => {
  test("wine: Name, Description, Vintage · Strength, Style, Variety, Region, …, Country, Maker", () => {
    assert.deepEqual(words("WINE", "page"), [
      ["Name"],
      ["Description"],
      ["Vintage", "Strength"],
      ["Style"],
      ["Variety"],
      ["Region"],
      ["Vineyard designation"],
      ["Special designation"],
      ["Country"],
      ["Maker"],
    ]);
    const strength = editLayout("WINE", "page")[2]?.[1];
    assert.equal(
      strength?.kind === "attribute" ? strength.suffix : undefined,
      "% ABV",
    );
  });

  test("every kind's page edits every attribute it has, and ends on Maker", () => {
    for (const type of ITEM_TYPES) {
      const shown = new Set(
        editEntries(editLayout(type, "page")).map((entry) =>
          entry.kind === "attribute" ? entry.field.key : entry.kind,
        ),
      );
      for (const field of ITEM_FORM_RULES[type].attributes) {
        assert.ok(shown.has(field.key), `${type} page edits ${field.key}`);
      }
      assert.ok(shown.has("description"), `${type} page has a description`);
      const rows = editLayout(type, "page");
      assert.equal(rows.at(-1)?.[0]?.kind, "maker", `${type} ends on Maker`);
    }
  });
});

describe("Edit item, the sheet (F-104, Cellar-flow edit)", () => {
  test("wine: Name, Maker, Style, Variety · Region, Strength % · Year, Country", () => {
    assert.deepEqual(words("WINE", "sheet"), [
      ["Name"],
      ["Maker"],
      ["Style"],
      ["Variety", "Region"],
      ["Strength %", "Year"],
      ["Country"],
    ]);
  });

  test("every kind's sheet holds the fields it requires, and no description", () => {
    for (const type of ITEM_TYPES) {
      const paths = editLayout(type, "sheet").flatMap((row) =>
        row.map(slotPath),
      );
      assert.ok(!paths.includes("description"), `${type}: no description`);
      assert.equal(paths[1], "brandName", `${type}: Maker second`);
      for (const field of ITEM_FORM_RULES[type].attributes) {
        if (field.required === true || field.nonVintage === true) {
          assert.ok(
            paths.includes(`attributes.${field.key}`),
            `${type} sheet holds required ${field.key}`,
          );
        }
      }
    }
  });
});

describe("the maker the picker shows as chosen", () => {
  const ridge = { brandId: "b1", name: "Ridge" };
  test("the item's own, a picked one, a new name, or none", () => {
    assert.deepEqual(pickedMaker("Ridge", null, ridge), {
      id: "b1",
      name: "Ridge",
    });
    const picked = { id: "b9", name: "Hoshizora" };
    assert.deepEqual(pickedMaker("Hoshizora", picked, ridge), picked);
    assert.deepEqual(pickedMaker("Thornapple", null, ridge), {
      id: "new:Thornapple",
      name: "Thornapple",
    });
    assert.equal(pickedMaker("", picked, ridge), null);
  });
});

describe("the Edit details bar (FI2-2)", () => {
  test("the title is the compact bar's 22/26 light, not the 28/32 screen title", () => {
    const html = renderToStaticMarkup(
      <ItemAppBar parent="/wines/w1" title="Edit details" itemName="Ridge" />,
    );
    const heading = /<h1[^>]*>Edit details<\/h1>/.exec(html)?.[0] ?? "";
    // F-49: a t-* class (t-section, 22/26 light), not arbitrary values.
    assert.match(heading, /\bt-section\b/);
    assert.doesNotMatch(heading, /text-\[/);
    assert.doesNotMatch(heading, /t-screen|t-large/);
  });
});
