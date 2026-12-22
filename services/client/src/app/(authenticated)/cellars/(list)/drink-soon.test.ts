/**
 * F-73 (QACHECK-1): a Drink soon row's name starts with its visible text,
 * the title then the meta, as one run, so voice control matches it.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  readDrinkSoonNodes,
  soonRowLabel,
  soonRowsFromNodes,
} from "./drink-soon";

describe("soonRowLabel (F-73)", () => {
  test("the name is the visible title and meta, in order, as one run", () => {
    const row = {
      title: "2011 López de Heredia Viña Tondonia Blanco Reserva",
      meta: "Sealed · ended Jan 2016",
    };
    const visible = `${row.title} ${row.meta}`;
    assert.ok(soonRowLabel(row).startsWith(visible), soonRowLabel(row));
  });
});

const node = (
  id: string,
  until: string,
  over: Record<string, unknown> = {},
) => ({
  reason: "SEALED",
  urgency: "PAST",
  typicalFor: "white wine",
  window: { until, untilSource: "TYPICAL" },
  bottle: {
    __typename: "CellarItem",
    id,
    cellarId: "c1",
    cellar: { __typename: "Cellar", id: "c1", name: "Basement Racks" },
    location: null,
    displayImage: null,
    item: {
      __typename: "Wine",
      id: `i-${id}`,
      type: "WINE",
      name: `Bottle ${id}`,
      vintage: null,
    },
    ...over,
  },
});
const rowsOf = (nodes: unknown[]) =>
  soonRowsFromNodes(
    nodes as Parameters<typeof soonRowsFromNodes>[0],
    "2026-12-08",
  );

describe("Drink soon's rows (qa2)", () => {
  test("START-14: a style's usual date is labelled as one, with its year", () => {
    const [row] = rowsOf([node("a", "2026-01-31")]);
    assert.equal(row?.meta, "Sealed · usually best by Jan 2026 for white wine");
    assert.equal(row?.typical, true);
  });

  test("CELLAR-29: this month, then next, then past with the latest first", () => {
    const rows = rowsOf([
      node("old", "2011-01-31"),
      node("late", "2026-11-30"),
      node("feb", "2027-02-01"),
      node("now", "2026-12-31"),
      node("jan", "2027-01-31"),
    ]);
    assert.deepEqual(
      rows.map((row) => [row.id, row.due]),
      [
        ["now", "month"],
        ["jan", "next"],
        ["feb", "next"],
        ["late", "past"],
        ["old", "past"],
      ],
    );
  });

  test("CELLAR-30, CELLAR-7: one item in one cellar is one row, with its shelves", () => {
    const item = {
      __typename: "Wine",
      id: "w",
      type: "WINE",
      name: "Vigna Alta",
      vintage: null,
    };
    const rows = rowsOf([
      node("a", "2027-01-31", { item, location: "Rack C, row 8" }),
      node("b", "2027-01-31", { item, location: "Rack C, row 8" }),
      node("c", "2027-01-31", {
        item,
        cellarId: "c2",
        cellar: { __typename: "Cellar", id: "c2", name: "Garage" },
      }),
    ]);
    assert.deepEqual(
      rows.map((row) => [row.id, row.count, row.where]),
      [
        ["a", 2, "Basement Racks · Rack C, row 8"],
        ["c", 1, "Garage"],
      ],
    );
    assert.match(
      soonRowLabel(rows[0] ?? assert.fail()),
      /Vigna Alta ×2 Sealed/,
    );
  });

  test("CELLAR-29: reads past a first page of long-overdue bottles", async () => {
    const page = (id: string, endCursor: string | null) => ({
      me: {
        drinkSoon: {
          edges: [{ node: node(id, "2011-01-31") }],
          pageInfo: { hasNextPage: endCursor !== null, endCursor },
        },
      },
    });
    const asked: (string | null)[] = [];
    const nodes = await readDrinkSoonNodes(async (after) => {
      asked.push(after);
      return (after === null ? page("a", "x") : page("b", null)) as never;
    });
    assert.deepEqual(asked, [null, "x"]);
    assert.equal(nodes.length, 2);
  });
});

describe("Drink soon's rows (qa2 fix-v)", () => {
  const mine = (until: string) =>
    rowsOf([{ ...node("a", until), window: { until, untilSource: "USER" } }])[0]
      ?.meta;

  test("VK-3: your date that has passed says so, with another year's year", () => {
    assert.equal(mine("2026-01-31"), "Sealed · your date was Jan");
    assert.equal(mine("2025-01-31"), "Sealed · your date was Jan 2025");
    assert.equal(mine("2026-12-07"), "Sealed · your date was Dec");
    assert.equal(mine("2026-12-08"), "Sealed · your date: drink by Dec");
    assert.equal(mine("2027-01-31"), "Sealed · your date: drink by Jan 2027");
  });

  test("VK-2: the drink's photo when the bottle has none, else its own", () => {
    const photo = (url: string) => ({ placeholder: `p-${url}`, file: { url } });
    const item = {
      ...node("a", "2027-01-31").bottle.item,
      images: { edges: [{ node: photo("drink") }] },
    };
    const [drink] = rowsOf([node("a", "2027-01-31", { item })]);
    assert.equal(drink?.photoUrl, "drink");
    assert.equal(drink?.placeholder, "p-drink");
    const [own] = rowsOf([
      node("a", "2027-01-31", { item, displayImage: photo("own") }),
    ]);
    assert.equal(own?.photoUrl, "own");
  });
});
