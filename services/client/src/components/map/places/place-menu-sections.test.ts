import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MenuItemView } from "../adapter";
import { menuSections } from "./PlaceMenuItems";

const line = (id: string, menu_category: string | null) =>
  ({ id, menu_category }) as unknown as MenuItemView;

describe("the place page's menu sections (DSB-34)", () => {
  test("lines go under the sections the menu printed, in the menu's order", () => {
    const sections = menuSections([
      line("a", "DRAFT"),
      line("b", "bottles"),
      line("c", "Draft"),
      line("d", "Cocktails"),
    ]);
    assert.deepEqual(
      sections.map((s) => [s.label, s.lines.map((l) => l.id)]),
      [
        ["Draft", ["a", "c"]],
        ["Bottles", ["b"]],
        ["Cocktails", ["d"]],
      ],
    );
  });

  test("a line with no section goes under Other, last", () => {
    const sections = menuSections([
      line("a", null),
      line("b", "Draft"),
      line("c", " "),
    ]);
    assert.deepEqual(
      sections.map((s) => [s.label, s.lines.map((l) => l.id)]),
      [
        ["Draft", ["b"]],
        ["Other", ["a", "c"]],
      ],
    );
  });
});
