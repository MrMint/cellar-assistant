/**
 * F-42: the desktop results' order for J/K (and ↑/↓), and which rows open
 * in the quick-look pane (Recipes-Search desktop: Move, Enter Quick look,
 * Esc Close, O Open the page).
 */
import { describe, expect, test } from "vitest";
import { lookOrder } from "./search-quick-look";
import type { SearchRow, SectionModel } from "./universal-search";

const row = (key: string, extra: Partial<SearchRow> = {}): SearchRow => ({
  key,
  title: key,
  href: `/x/${key}`,
  thumb: { kind: "icon", icon: "brand" },
  ...extra,
});

const section = (
  name: SectionModel["section"],
  rows: SearchRow[],
): SectionModel =>
  ({
    section: name,
    label: name,
    rows,
    total: rows.length,
    totalIsLowerBound: false,
  }) as SectionModel;

describe("lookOrder: the rows J and K move through", () => {
  const item = row("i1", {
    look: { kind: "item", itemId: "i1", itemType: "WINE" },
  });
  const sections = [
    section("items", [
      item,
      ...Array.from({ length: 7 }, (_, n) => row(`i${n + 2}`)),
    ]),
    section("people", [row("u1", { href: undefined }), row("u2")]),
  ];

  test("every section's preview (three, the board's), in order, linked rows only", () => {
    expect(lookOrder(sections, null).map((r) => r.key)).toEqual([
      "i1",
      "i2",
      "i3",
      "u2",
    ]);
  });

  test("an opened section: every row it holds", () => {
    expect(lookOrder(sections, "items")).toHaveLength(8);
  });

  test("a row keeps what the pane needs", () => {
    expect(lookOrder(sections, null)[0]).toEqual({
      key: "i1",
      title: "i1",
      href: "/x/i1",
      thumb: { kind: "icon", icon: "brand" },
      look: { kind: "item", itemId: "i1", itemType: "WINE" },
    });
  });
});
