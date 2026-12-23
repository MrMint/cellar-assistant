/**
 * The shelf's table (Cellars-desktop `table`): which columns fit (DESK-6),
 * cells that stay cells (CELLAR-41), and the owner's drink-by and location
 * columns (CELLAR-9, CELLAR-10).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { textOf } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { columnsThatFit, leftLabel, ShelfTable, sortSections, tableSortOf } =
  await import("./ShelfTable");
const { ShelfVisitorContext } = await import("./ListTile");
type Bottle = Parameters<
  typeof ShelfTable
>[0]["sections"][number]["bottles"][number];

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const bottle: Bottle = {
  key: "b1",
  itemId: "i1",
  type: "WINE",
  name: "Barolo",
  maker: "Demo Valley",
  makerId: null,
  year: "2016",
  style: "Red",
  photoUrl: null,
  photoPlaceholder: null,
  plate: null,
  rating: null,
  publicScore: null,
  publicCount: null,
  favorite: false,
  open: false,
  percent: 100,
  count: 1,
  match: null,
  note: null,
  noteDate: null,
  addedAt: "2026-12-01T00:00:00Z",
  href: "/cellars/c1/wines/b1",
  drinkBy: "2027-03-01",
  due: "soon",
  bottles: [
    {
      id: "b1",
      location: "Rack C, row 8",
      open: false,
      percent: 100,
      drinkBy: "2027-03-01",
      due: "soon",
    },
  ],
};

const table = (
  visitor: { ownerName: string } | null,
  count = 1,
  over: Partial<Bottle> = {},
) =>
  renderToStaticMarkup(
    <Provider value={client}>
      <ShelfVisitorContext.Provider value={visitor}>
        <ShelfTable
          sections={[
            {
              key: "all",
              count,
              average: null,
              bottles: [{ ...bottle, count, ...over }],
            },
          ]}
          sort={null}
          onSort={() => {}}
          selectedKey={null}
          picked={null}
        />
      </ShelfVisitorContext.Provider>
    </Provider>,
  );

describe("ShelfTable", () => {
  test("VK-1: Left says and sorts by the open one of several bottles", () => {
    const [sealed] = bottle.bottles ?? [];
    assert.ok(sealed);
    const mixed = {
      ...bottle,
      key: "mixed",
      name: "Zeta",
      count: 2,
      bottles: [sealed, { ...sealed, id: "b2", open: true, percent: 34 }],
    };
    assert.equal(leftLabel(bottle), "Sealed");
    assert.equal(leftLabel(mixed), "34%");
    assert.match(textOf(table(null, 2, mixed)), /34%/);
    const [section] = sortSections(
      [{ key: "all", count: 3, average: null, bottles: [bottle, mixed] }],
      { column: "left", direction: "asc" },
    );
    assert.deepEqual(
      section?.bottles.map((b) => b.key),
      ["mixed", "b1"],
    );
  });

  test("DESK-6: columns go in order as it narrows; Name and Rating never do", () => {
    const own = ["cellar"] as const;
    const none = ["drink", "location", ...own] as const;
    assert.deepEqual(columnsThatFit(1319, none), [
      "name",
      "kind",
      "vintage",
      "maker",
      "rating",
      "left",
      "added",
    ]);
    // 1440 with the pane open, and 1024 with and without it.
    assert.deepEqual(columnsThatFit(880, none), [
      "name",
      "kind",
      "vintage",
      "rating",
      "left",
    ]);
    // The full width at 1440: Added goes before the name is cut short.
    assert.equal(columnsThatFit(1320, own).includes("added"), false);
    assert.equal(columnsThatFit(1320, own).includes("maker"), true);
    assert.deepEqual(columnsThatFit(880, own), [
      "name",
      "rating",
      "left",
      "drink",
      "location",
    ]);
    assert.deepEqual(columnsThatFit(463, own), ["name", "rating"]);
    assert.equal(columnsThatFit(null, own).length, 9);
    // All bottles: the cellar is after the name and goes last.
    assert.deepEqual(columnsThatFit(780, ["drink", "location"]), [
      "name",
      "cellar",
      "rating",
      "left",
    ]);
  });

  test("All bottles: a Cellar column after the name, only where rows say it", () => {
    assert.doesNotMatch(textOf(table(null)), /Cellar/);
    const text = textOf(table(null, 1, { where: "Lake House" }));
    assert.match(text, /Name\s*Cellar\s*Kind/);
    assert.match(text, /Lake House/);
  });

  test("CELLAR-41: no cell is a flex box, so every one is centred", () => {
    const cells = table(null).match(/<td[^>]*>/g) ?? [];
    assert.equal(cells.length, 11);
    for (const cell of cells) assert.doesNotMatch(cell, /[" ]flex[" ]/);
  });

  test("VA-2: a row of several counts its dates and places, and the counts wrap", () => {
    const [one] = bottle.bottles;
    assert.ok(one);
    const html = table(null, 2, {
      bottles: [
        one,
        { ...one, id: "b2", location: null, drinkBy: null, due: null },
      ],
    });
    for (const line of [
      "1 of 2 by Mar 2027",
      "1 of 2 to drink soon",
      "1 of 2 in Rack C, row 8",
    ]) {
      const tag = new RegExp(`<span class="([^"]*)">${line}<`).exec(html)?.[1];
      assert.match(tag ?? line, /line-clamp-2/);
      assert.doesNotMatch(tag ?? "", /truncate/);
    }
  });

  test("V1-19: a row of several says how many; one says nothing", () => {
    const row = (count: number) => textOf(table(null, count));
    assert.match(row(4), /×4/);
    assert.doesNotMatch(row(1), /×/);
  });

  test("CELLAR-9, CELLAR-10: the owner reads drink-by and location; a friend neither", () => {
    const mine = textOf(table(null));
    assert.match(mine, /Drink by/);
    assert.match(mine, /Mar 2027\s*Drink soon/);
    assert.match(mine, /Rack C, row 8/);
    const friends = textOf(table({ ownerName: "Sam" }));
    assert.doesNotMatch(friends, /Drink by|Drink soon|Location|Rack C/);
    assert.deepEqual(tableSortOf("drink-by"), {
      column: "drink",
      direction: "asc",
    });
  });
});
