/**
 * DSA-56: reading a spreadsheet in the browser (L7) and mapping its
 * columns. CSV and TSV, quoted fields, at most 500 rows.
 */
import { describe, expect, it } from "bun:test";
import {
  assignField,
  bottlesOf,
  guessMap,
  kindOf,
  rowsOf,
  yearOf,
  yearReadOf,
} from "./columns";
import { MAX_IMPORT_ROWS, parseDelimited, parseSheet } from "./parse";

describe("parseDelimited", () => {
  it("reads quoted fields with commas, quotes and line breaks", () => {
    expect(
      parseDelimited('a,"b, c","say ""hi""","two\nlines"\r\nx,y,z,w', ","),
    ).toEqual([
      ["a", "b, c", 'say "hi"', "two\nlines"],
      ["x", "y", "z", "w"],
    ]);
  });
});

describe("parseSheet", () => {
  it("takes a TSV by its name and pads short rows", () => {
    const outcome = parseSheet("Wine\tQty\nA\t2\nB\n\n", "list.tsv");
    expect(outcome).toEqual({
      ok: true,
      sheet: {
        headers: ["Wine", "Qty"],
        rows: [
          ["A", "2"],
          ["B", ""],
        ],
        numbers: [2, 3],
        over: 0,
      },
    });
  });

  it("R-244: a row keeps its number in the file past blank rows and line breaks", () => {
    const outcome = parseSheet('Name,Qty\n\n"A\nB",1\n,\nC,2\n', "a.csv");
    expect(outcome.ok && outcome.sheet.numbers).toEqual([3, 5]);
  });

  it("detects tabs in a file with no telling name", () => {
    const outcome = parseSheet("﻿Name\tYear\nA\t2019", "paste.txt");
    expect(outcome.ok && outcome.sheet.headers).toEqual(["Name", "Year"]);
  });

  it("stops at 500 rows and says how many more there were", () => {
    const body = Array.from({ length: 503 }, (_, i) => `w${i}`).join("\n");
    const outcome = parseSheet(`Name\n${body}`, "big.csv");
    expect(outcome.ok && outcome.sheet.rows.length).toBe(MAX_IMPORT_ROWS);
    expect(outcome.ok && outcome.sheet.over).toBe(3);
  });

  it("calls a header with no rows empty", () => {
    expect(parseSheet("Name,Year\n", "a.csv")).toEqual({
      ok: false,
      reason: "empty",
    });
  });
});

describe("column map", () => {
  it("guesses each field once from the headers", () => {
    expect(guessMap(["Wine", "Producer", "Vintage", "Type", "Qty"])).toEqual([
      "name",
      "maker",
      "year",
      "kind",
      "bottles",
    ]);
    expect(guessMap(["Notes", "Price"])).toEqual(["name", "skip"]);
  });

  it("moving a field to another column skips the old one", () => {
    expect(assignField(["name", "maker", "skip"], 2, "name")).toEqual([
      "skip",
      "maker",
      "name",
    ]);
    expect(assignField(["name", "maker"], 1, "skip")).toEqual(["name", "skip"]);
  });
});

describe("cells", () => {
  it("reads a kind from the file's words", () => {
    expect(kindOf("Oolong")).toBe("TEA");
    expect(kindOf("Scotch")).toBe("SPIRIT");
    expect(kindOf("Doppelbock")).toBe("BEER");
    expect(kindOf("Junmai Ginjo")).toBe("SAKE");
    expect(kindOf("Red")).toBe("WINE");
    expect(kindOf("wine")).toBe("WINE");
    expect(kindOf("")).toBeNull();
    expect(kindOf("Something")).toBeNull();
  });

  it("reads a year and a bottle count", () => {
    expect(yearOf("2016")).toBe(2016);
    expect(yearOf("NV")).toBeNull();
    for (const [cell, quantity] of [
      ["6", 6],
      ["x6", 6],
      ["6 bottles", 6],
      ["", 1],
    ] as const) {
      expect(bottlesOf(cell)).toEqual({ quantity, sure: true });
    }
  });

  it("R-84: a year it can't take as written is not sure", () => {
    for (const [cell, vintage, sure] of [
      ["2016", 2016, true],
      ["Vintage 2016", 2016, true],
      ["", null, true],
      ["NV", null, true],
      ["N.V.", null, true],
      ["non-vintage", null, true],
      ["–", null, true],
      ["20199", null, false],
      ["’98", null, false],
      ["soon", null, false],
      ["2019/2020", 2019, false],
    ] as const) {
      expect([cell, yearReadOf(cell)]).toEqual([cell, { vintage, sure }]);
    }
  });

  it("CAPTURE-14: a bottle count it can't take as written is not sure", () => {
    for (const [cell, quantity] of [
      ["lots", 1],
      ["-3", 1],
      ["1.5", 1],
      ["1,000", 1],
      ["3-4", 3],
      ["0", 1],
      ["240", 99],
      ["5000", 99],
    ] as const) {
      expect([cell, bottlesOf(cell)]).toEqual([
        cell,
        { quantity, sure: false },
      ]);
    }
  });

  it("drops rows with no name and keeps each row's place in the file", () => {
    const sheet = {
      headers: ["Wine", "Type", "Qty"],
      rows: [
        ["A", "Red", "2"],
        ["", "Red", "1"],
        ["C", "", ""],
      ],
      numbers: [2, 3, 4],
      over: 0,
    };
    expect(rowsOf(sheet, ["name", "kind", "bottles"])).toEqual([
      {
        rowIndex: 0,
        name: "A",
        maker: "",
        itemType: "WINE",
        vintage: null,
        quantity: 2,
        checkBottles: false,
      },
      {
        rowIndex: 2,
        name: "C",
        maker: "",
        itemType: null,
        vintage: null,
        quantity: 1,
        checkBottles: false,
      },
    ]);
  });
});
