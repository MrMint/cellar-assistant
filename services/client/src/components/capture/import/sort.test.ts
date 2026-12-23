/**
 * Finish-many `import`: a file as people save them, sorted into what goes in,
 * what you have and what isn't ready, and what one press sends.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { importNeedOf } from "@cellar-assistant/contracts/draft-needs";
import { readColumns, rowsOf } from "./columns";
import { parseSheet } from "./parse";
import type { RowMatch } from "./plan";
import {
  NO_PICKS,
  type Picks,
  rowsNeeding,
  sendingOf,
  sortFile,
  sortRow,
} from "./sort";
import { type StyleLists, styleIn } from "./style";

const LISTS: StyleLists = {
  WINE: ["RED", "WHITE", "ROSE", "SPARKLING", "DESSERT"],
  BEER: ["IPA", "DOUBLE_IPA", "STOUT"],
  SPIRIT: ["SCOTCH", "WHISKEY", "GIN", "RUM", "AMARO_APERITIF_VERMOUTH"],
  COFFEE: ["LIGHT", "MEDIUM_DARK"],
  SAKE: ["junmai", "junmai_ginjo"],
  TEA: ["green", "oolong"],
};

const matchOf = (
  rowIndex: number,
  status: RowMatch["status"],
  more: Partial<RowMatch> = {},
): RowMatch => ({
  rowIndex,
  status,
  candidates:
    status === "NEW"
      ? []
      : [
          {
            itemId: `i${rowIndex}`,
            name: "It",
            itemType: "WINE",
            vintage: null,
            score: 1,
          },
        ],
  ...more,
});

const sorted = (
  text: string,
  verdict: (name: string, rowIndex: number) => RowMatch = (_, i) =>
    matchOf(i, "NEW"),
  picks: Picks = NO_PICKS,
  name = "cellar.csv",
) => {
  const read = parseSheet(text, name);
  if (!read.ok) throw new Error(read.reason);
  const rows = rowsOf(read.sheet, readColumns(read.sheet).map);
  return sortFile(
    rows.map((row) =>
      sortRow(
        row,
        row.name === "" ? undefined : verdict(row.name, row.rowIndex),
        picks,
        LISTS,
      ),
    ),
  );
};

test("the boards' file: the button says what the server begins at (R-334)", () => {
  const text = readFileSync(
    new URL(
      "../../../../../../packages/board-harness/assets/cellar-200.csv",
      import.meta.url,
    ),
    "utf8",
  );
  // A few the catalogue has, and a few it isn't sure of.
  const file = sorted(text, (_, i) =>
    matchOf(i, i % 9 === 0 ? "MATCH" : i % 7 === 0 ? "CHECK" : "NEW"),
  );
  const sending = sendingOf(file, true);
  expect(file.rows).toHaveLength(200);
  expect(sending.toFinish).toBeGreaterThan(0);
  expect(
    sending.rows
      .filter((row) => importNeedOf(row) === null)
      .reduce((sum, { quantity }) => sum + quantity, 0),
  ).toBe(sending.bottles);
});

describe("what no drink may have (R-337)", () => {
  const needs = (text: string, picks?: Picks) =>
    sorted(text, undefined, picks).rows.map(({ need, vintage }) => [
      need,
      vintage,
    ]);

  test("a year to come isn't ready, where its kind keeps one", () => {
    expect(
      needs(
        "Name,Type,Year\nA,Red,2091\nB,Beer,2091\nC,Tea,2091\nD,Red,1850\n",
      ),
    ).toEqual([
      ["NO_YEAR", 2091],
      ["NO_YEAR", 2091],
      [null, 2091],
      [null, 1850],
    ]);
  });

  test("a year picked for it, or none, takes its place", () => {
    const text = "Name,Type,Year\nA,Red,2091\nB,Red,2091\nC,Red,2016\n";
    const picks = {
      ...NO_PICKS,
      years: new Map([
        [0, { vintage: 2019 }],
        [1, { vintage: null }],
        [2, { vintage: 2019 }],
      ]),
    };
    expect(needs(text, picks)).toEqual([
      [null, 2019],
      [null, null],
      [null, 2016],
    ]);
  });

  test("a name over a drink's 200 goes to To finish to be shortened", () => {
    const file = sorted(
      `Name,Type,Year\n${"x".repeat(201)},Red,2016\n${"x".repeat(200)},Red,2016\n`,
    );
    expect(file.rows.map(({ need }) => need)).toEqual(["SHORTEN_NAME", null]);
    expect(sendingOf(file, false)).toMatchObject({ bottles: 1, toFinish: 1 });
  });
});

describe("a row's place", () => {
  test("in the catalog, or new and complete: ready", () => {
    const file = sorted(
      "Name,Type,Vintage\nA,Red,2016\nB,Red,2016\nC,Champagne,NV\nD,Beer,\n",
      (name, i) => matchOf(i, name === "A" ? "MATCH" : "NEW"),
    );
    expect(file.ready.map(({ row }) => row.name)).toEqual(["A", "B", "C", "D"]);
  });

  test("each thing missing is said, and the kind before the year", () => {
    const file = sorted(
      `Name,Type,Year\nMany,Red,2016\n,Red,2016\nKindless,,\nStyleless,Wine,\nYearless,Red,\n${"x".repeat(501)},Red,2016\n`,
      (name, i) => matchOf(i, name === "Many" ? "CHECK" : "NEW"),
    );
    expect(file.ready).toEqual([]);
    expect(file.notReady.map(({ need }) => need)).toEqual([
      "ONE_MATCH",
      "NO_NAME",
      "NO_KIND",
      "NO_STYLE",
      "NO_YEAR",
      "LONG_NAME",
    ]);
  });

  test("in the cellar or in To finish: yours, whatever else it lacks", () => {
    const file = sorted("Name\nA\nB\n", (name, i) =>
      name === "A"
        ? matchOf(i, "MATCH", { inCellar: 6 })
        : matchOf(i, "NEW", { draftWaiting: true }),
    );
    expect(file.have).toHaveLength(2);
    expect(file.notReady).toEqual([]);
  });

  test("a picked kind and year make it ready; a kind the file has is kept", () => {
    const picks: Picks = {
      ...NO_PICKS,
      kinds: new Map([
        [0, { type: "WINE", style: "RED" }],
        [1, { type: "WINE", style: "RED" }],
      ]),
      years: new Map([[0, { vintage: null }]]),
    };
    const file = sorted("Name,Type\nA,\nB,Spirit\n", undefined, picks);
    expect(file.ready.map(({ row }) => row.name)).toEqual(["A"]);
    expect(rowsNeeding(file, "NO_STYLE").map((row) => row.itemType)).toEqual([
      "SPIRIT",
    ]);
    expect(sendingOf(file, false).rows[0]).toEqual({
      rowIndex: 0,
      name: "A",
      quantity: 1,
      itemType: "WINE",
      style: "RED",
      nonVintage: true,
    });
  });
});

describe("rows nobody means to add (R-393)", () => {
  const text =
    "Name,Kind,Qty\nNone,Beer,0\nOwed,Beer,-3\nLots,Beer,lots\nFine,Beer,2\n";
  const having = (rows: [number, "in" | "out"][]) =>
    sorted(text, undefined, { ...NO_PICKS, rows: new Map(rows) });

  test("0 or fewer bottles goes nowhere, and not to To finish", () => {
    const file = having([]);
    expect(file.notReady.map(({ need }) => need)).toEqual([
      "NO_BOTTLES",
      "NO_BOTTLES",
    ]);
    const { rows, bottles, toFinish } = sendingOf(file, true);
    expect(rows.map(({ rowIndex }) => rowIndex)).toEqual([2, 3]);
    expect([bottles, toFinish]).toEqual([3, 0]);
  });

  test("each can be put in, and any other left out", () => {
    const file = having([
      [0, "in"],
      [2, "out"],
    ]);
    expect(file.ready.map(({ row }) => row.name)).toEqual(["None", "Fine"]);
    expect(rowsNeeding(file, "LEFT_OUT").map(({ row }) => row.name)).toEqual([
      "Lots",
    ]);
    expect(sendingOf(file, true).bottles).toBe(3);
  });

  test("one you have already stays out with it", () => {
    const file = sorted("Name,Kind,Qty\nNone,Beer,0\n", (_, i) =>
      matchOf(i, "MATCH", { inCellar: 6 }),
    );
    expect(file.have).toEqual([]);
    expect(sendingOf(file, true).rows).toEqual([]);
  });
});

test("one possible match isn't several, and still asks which one (R-395)", () => {
  const file = sorted("Name,Type,Year\nA,Red,2016\nB,Red,2016\n", (_, i) => {
    const one = matchOf(i, "CHECK");
    return i === 0
      ? one
      : { ...one, candidates: [...one.candidates, ...one.candidates] };
  });
  expect(file.notReady.map(({ need, like }) => [need, like])).toEqual([
    ["ONE_MATCH", "It"],
    ["SEVERAL_MATCHES", "It"],
  ]);
  for (const row of sendingOf(file, false).rows)
    expect(row.askWhichOne).toBe(true);
});

describe("a style", () => {
  test("is the kind's own value for the file's words", () => {
    expect(styleIn("WINE", "Rosé", LISTS.WINE)).toBe("ROSE");
    expect(styleIn("WINE", "Dry red wine", LISTS.WINE)).toBe("RED");
    expect(styleIn("WINE", "Champagne", LISTS.WINE)).toBe("SPARKLING");
    expect(styleIn("SPIRIT", "Islay Scotch", LISTS.SPIRIT)).toBe("SCOTCH");
    expect(styleIn("SPIRIT", "Vermouth", LISTS.SPIRIT)).toBe(
      "AMARO_APERITIF_VERMOUTH",
    );
    expect(styleIn("BEER", "Double IPA", LISTS.BEER)).toBe("DOUBLE_IPA");
    expect(styleIn("SAKE", "Junmai Ginjo", LISTS.SAKE)).toBe("junmai_ginjo");
    // Whole words: "ginger" is no gin.
    expect(styleIn("SPIRIT", "Ginger", LISTS.SPIRIT)).toBeNull();
  });

  test("the kind lacks is said, and never sent", () => {
    const file = sorted(
      "Name,Kind,Style\nA,Beer,Smoked thing\nB,Spirit,Smoked thing\n",
    );
    expect(file.ready[0]?.lostStyle).toBe("Smoked thing");
    expect(file.notReady[0]).toMatchObject({
      need: "NO_STYLE",
      unread: "Smoked thing",
    });
    for (const row of sendingOf(file, false).rows)
      expect(row.style).toBeUndefined();
  });

  test("a kind column that says only the kind loses nothing", () => {
    expect(sorted("Name,Kind\nA,Beer\n").ready[0]?.lostStyle).toBeNull();
  });
});

describe("what one press sends", () => {
  const text =
    "Name,Type,Year,Qty\nA,Red,2016,6\nB,Red,2016,2\nC,Red,2016,3\nD,,,4\n";
  const verdict = (name: string, i: number) =>
    name === "A"
      ? matchOf(i, "MATCH")
      : name === "B"
        ? matchOf(i, "MATCH", { inCellar: 2 })
        : matchOf(i, "NEW");

  test("the ready ones as bottles, the rest as drafts, yours left out", () => {
    const sending = sendingOf(sorted(text, verdict), false);
    expect(sending.rows.map(({ rowIndex }) => rowIndex)).toEqual([0, 2, 3]);
    expect(sending).toMatchObject({ bottles: 9, newDrinks: 1, toFinish: 1 });
    expect(sending.leftOut.map(({ row }) => row.name)).toEqual(["B"]);
  });

  test("with the box ticked, yours too", () => {
    const sending = sendingOf(sorted(text, verdict), true);
    expect(sending.bottles).toBe(11);
    expect(sending.leftOut).toEqual([]);
  });

  test("a repeated row goes twice, and is one new drink", () => {
    const sending = sendingOf(
      sorted("Name,Type,Year,Qty\nC,Red,2016,3\n c ,Red,2016,1\n"),
      false,
    );
    expect(sending.rows).toHaveLength(2);
    expect(sending).toMatchObject({ bottles: 4, newDrinks: 1 });
  });

  test("a maker spelled two ways is one; a word for one is nobody's (LB22)", () => {
    const newOf = (...makers: string[]) =>
      sendingOf(
        sorted(
          `Name,Type,Year,Maker\n${makers.map((m) => `Cuvée,Red,2016,${m}\n`).join("")}`,
        ),
        false,
      ).newDrinks;
    expect(newOf("Bodega Norton", "Bodegas Norton")).toBe(1);
    expect(newOf("Bodega Norton", "Bodega Catena")).toBe(2);
    expect(newOf("Bodega Norton", "")).toBe(2);
    expect(newOf("", "")).toBe(1);
    expect(newOf("Bodega", "Bodega")).toBe(2);
  });

  test("one you may have by an unnamed maker is left out, and asks when added", () => {
    const file = sorted("Name,Type,Year,Maker\nC,Red,2016,Norton\n", (_, i) =>
      matchOf(i, "CHECK", { inCellar: 1 }),
    );
    expect(sendingOf(file, false).rows).toEqual([]);
    expect(sendingOf(file, true).rows).toMatchObject([{ askWhichOne: true }]);
  });

  test("an unsure row asks Which one?; a name too long never goes", () => {
    const sending = sendingOf(
      sorted(`Name\nA\n${"x".repeat(501)}\n`, (_, i) => matchOf(i, "CHECK")),
      false,
    );
    expect(sending.rows).toEqual([
      { rowIndex: 0, name: "A", quantity: 1, askWhichOne: true },
    ]);
  });
});

describe("real files", () => {
  test("500 rows, and quantities over 99", () => {
    const lines = Array.from({ length: 500 }, (_, i) => `W${i},Red,2016,120`);
    const file = sorted(`Name,Type,Year,Qty\n${lines.join("\n")}\n`);
    expect(file.ready).toHaveLength(500);
    expect(file.ready[0]?.row).toMatchObject({
      quantity: 99,
      checkBottles: true,
    });
  });

  test("quotes, tabs and Windows line ends", () => {
    const file = sorted(
      'Name\tMaker\tType\tVintage\r\n"The ""Big"" one, red"\tA, B & Co\tRed\t2016\r\n',
      undefined,
      NO_PICKS,
      "cellar.tsv",
    );
    expect(file.ready[0]?.row).toMatchObject({
      name: 'The "Big" one, red',
      maker: "A, B & Co",
      vintage: 2016,
    });
  });
});
