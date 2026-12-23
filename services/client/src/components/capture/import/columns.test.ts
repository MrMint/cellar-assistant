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
  readColumns,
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

  it("R-396: a letter saved as text is no table, a plain list of names is", () => {
    const table = (text: string, name = "a.txt") => {
      const outcome = parseSheet(text, name);
      return outcome.ok || outcome.reason;
    };
    for (const letter of [
      "Dear Anna,\n\nThank you for the wine on Saturday\nWe loved it\n",
      "Hello\nThank you for the wine.\nWe loved it, truly.\nJo\n",
      "Dear Anna, thank you for dinner.\nThe wine was good.\nJo\n",
    ])
      expect(table(letter)).toBe("table");
    for (const list of [
      "Name\nBarolo\nSt. Emilion Grand Cru\nQ.S.\n",
      "Barolo\nChianti\n",
      "Name,\nA,\nB,\n",
      "Name,Notes\nA,Lovely.\nB,Too warm.\n",
      "Wine\tQty\nA\t2\nB\n",
    ])
      expect([list, table(list)]).toEqual([list, true]);
  });

  it("R-432: a sheet with uneven rows is a table, however its lines end", () => {
    const ok = (text: string) => parseSheet(text, "a.csv").ok;
    const long = "a long note ".repeat(12);
    for (const sheet of [
      // A spare comma on every row, or only on the header.
      "Name,Kind,Year,Qty\nAlpha,Red,2016,2,\nBeta,Red,2017,1,\n",
      "Name,Kind,Year,Qty,\nAlpha,Red,2016,Two.\nBeta,Red,2017,One.\n",
      // Trailing blanks trimmed from a wide export.
      "Name,Kind,Year,Qty,Notes,Shop,Price\nAlpha,Red,2016,2,Good.\nBeta,Red,2017,1,Fine.\n",
      // Commas in the notes, with no quotes round them.
      `Name,Kind,Notes\nAlpha,Red,plum, oak, ${long}\nBeta,Red,dry, thin.\n`,
      // No name column, or headers in words this app doesn't know.
      "Producer,Cuvee,Year\nNorton,Reserva,2016,\nNorton,Malbec,2017,\n",
      "Vino,Tipo,Cant.\nAlpha,Tinto,2,\nBeta,Blanco,1,\n",
      // One column.
      "My wines:\nBarolo\nChianti\n",
      "Wine\nBarolo.\nChianti.\n",
      "My wines,\nBarolo,\nChianti,\n",
    ])
      expect([sheet, ok(sheet)]).toEqual([sheet, true]);
    for (const letter of [
      "Dear Anna:\nThank you for the wine on Saturday\nWe loved it\n",
      "Dear Anna, thank you for dinner.\nThe wine was good.\nWe loved it, all of it.\nJo\n",
      `Notes on the evening\n${long}\n${long}\n`,
    ])
      expect([letter, ok(letter)]).toEqual([letter, false]);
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

  it("takes the usual short forms, whatever their case, dots and spaces", () => {
    for (const [field, headers] of [
      ["year", ["Vint.", "VINT", "Vtg", "vtg.", "Yr", "Yr.", "V i n t a g e"]],
      ["bottles", ["Qty.", "QTY", "Btls", "Btl.", "On-hand", "# of bottles"]],
      ["maker", ["Prod.", "Mfr."]],
      ["kind", ["Cat."]],
      ["style", ["Sub-Type", "Colour"]],
    ] as const) {
      for (const header of headers) {
        expect([header, guessMap(["Name", header])[1]]).toEqual([
          header,
          field,
        ]);
      }
    }
  });

  it("never takes two columns for the same field", () => {
    expect(
      guessMap(["Vintage", "Vint.", "Name", "Wine", "Qty", "Btls"]),
    ).toEqual(["year", "skip", "name", "skip", "bottles", "skip"]);
    const { map } = readColumns({
      headers: ["Name", "Yr.", "When"],
      rows: [["A", "2006", "2019"]],
      numbers: [2],
      over: 0,
    });
    expect(map).toEqual(["name", "year", "skip"]);
  });

  it("NV among the years still reads as a year column", () => {
    const sheet = (cells: string[]) => ({
      headers: ["Name", "When"],
      rows: cells.map((cell) => ["A", cell]),
      numbers: cells.map((_, i) => i + 2),
      over: 0,
    });
    expect(readColumns(sheet(["NV", "NV", "2006"])).map[1]).toBe("year");
    expect(readColumns(sheet(["NV", "NV"])).map[1]).toBe("skip");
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
      ["1.5", 1],
      ["1,000", 1],
      ["3-4", 3],
      ["1-2", 1],
      ["0.5", 1],
      ["240", 99],
      ["5000", 99],
    ] as const) {
      expect([cell, bottlesOf(cell)]).toEqual([
        cell,
        { quantity, sure: false },
      ]);
    }
  });

  it("R-393: 0 or fewer is none, one added anyway", () => {
    for (const cell of ["0", "-3", "−3", "0.0", "0 bottles", "x0", "- 2"])
      expect([cell, bottlesOf(cell)]).toEqual([
        cell,
        { quantity: 1, sure: false, none: true },
      ]);
    for (const cell of ["", "10", "x20", "case-6"])
      expect(bottlesOf(cell).none).toBeUndefined();
  });

  it("keeps every row, one with no name too, and its place in the file", () => {
    const sheet = {
      headers: ["Wine", "Type", "Qty"],
      rows: [
        ["A", "Red", "2"],
        ["", "Red", "1"],
      ],
      numbers: [2, 3],
      over: 0,
    };
    const row = {
      maker: "",
      itemType: "WINE" as const,
      vintage: null,
      checkBottles: false,
      styleWords: ["Red"],
    };
    expect(rowsOf(sheet, ["name", "kind", "bottles"])).toEqual([
      { ...row, rowIndex: 0, name: "A", quantity: 2 },
      { ...row, rowIndex: 1, name: "", quantity: 1 },
    ]);
  });

  it("a style of its own column gives the kind when no other does, and NV is an answer", () => {
    const sheet = {
      headers: ["Name", "Style", "Year"],
      rows: [["A", "Riesling", "NV"]],
      numbers: [2],
      over: 0,
    };
    expect(rowsOf(sheet, guessMap(sheet.headers))[0]).toMatchObject({
      itemType: "WINE",
      styleWords: ["Riesling"],
      nonVintage: true,
    });
  });

  it("a column no header explains is guessed from its cells, and says so", () => {
    const sheet = {
      headers: ["Wine", "When", "Sort", "Price"],
      rows: [
        ["A", "2006", "Wine", "20"],
        ["B", "", "beer", "2010"],
      ],
      numbers: [2, 3],
      over: 0,
    };
    const { map, guessed } = readColumns(sheet);
    expect(map).toEqual(["name", "year", "kind", "skip"]);
    expect([...guessed]).toEqual([1, 2]);
    expect([
      ...readColumns({ ...sheet, headers: ["Notes", "x", "y", "z"] }).guessed,
    ]).toContain(0);
  });
});

describe("headers in six languages (R-459)", () => {
  const read = (headers: string, ...rows: string[]) =>
    readColumns({
      headers: headers.split(", "),
      rows: rows.map((row) => row.split(", ")),
      numbers: rows.map((_, at) => at + 2),
      over: 0,
    }).map.join(", ");

  const NAMES: Readonly<Record<string, string>> = {
    name: "Name, Wine, Wein, Bezeichnung, Nom, Cuvée, Désignation, Vino, Descripción, Nome, Etichetta, Vinho, Rótulo",
    maker:
      "Producer, Weingut, Erzeuger, Brauerei, Producteur, Domaine, Château, Bodega, Productor, Cervecería, Produttore, Cantina, Produtor, Adega, Vinícola",
    year: "Year, Vintage, Vin, Jahrgang, Jahr, Millésime, Année, Añada, Año, Annata, Anno, Ano, Colheita, Safra",
    kind: "Kind, Type, Typ, Art, Kategorie, Rebsorte, Catégorie, Cépage, Tipo, Categoría, Uva, Tipologia, Casta",
    style: "Style, Colour, Farbe, Stil, Couleur, Color, Estilo, Colore, Cor",
    bottles:
      "Bottles, Qty, No. of bottles, # of bottles, Anzahl, Anzahl (Flaschen), Menge, Flaschen, Stück, Quantité, Qté, Bouteilles, Nb de bouteilles, Cantidad, Botellas, N° botellas, Nº de botellas, Quantità, Bottiglie, N. bottiglie, Quantidade, Qtd, Garrafas, Número de garrafas",
  };
  for (const [field, headers] of Object.entries(NAMES))
    it(field, () => {
      for (const header of headers.split(", "))
        for (const written of [
          header,
          header.toUpperCase(),
          header.normalize("NFD"),
        ])
          expect([written, guessMap(["Region", written])[1]]).toEqual([
            written,
            field as never,
          ]);
    });

  it.each([
    [
      "Weingut, Wein, Jahrgang, Typ, Anzahl",
      "maker, name, year, kind, bottles",
    ],
    [
      "Producteur, Nom, Millésime, Couleur, Quantité",
      "maker, name, year, style, bottles",
    ],
    [
      "Bodega, Nombre, Añada, Tipo, Cantidad",
      "maker, name, year, kind, bottles",
    ],
    [
      "Produttore, Nome, Annata, Tipologia, Bottiglie",
      "maker, name, year, kind, bottles",
    ],
    [
      "Produtor, Vinho, Colheita, Tipo, Garrafas",
      "maker, name, year, kind, bottles",
    ],
  ])("%s", (headers, map) => {
    expect(guessMap(headers.split(", ")).join(", ")).toBe(map);
  });

  it("reads Vin and Nombre by what is under them", () => {
    expect(read("Vin, Domaine, Nombre", "Chablis, Raveneau, 3")).toBe(
      "name, maker, bottles",
    );
    expect(
      read("Name, Vin, Qty", "Chablis, 2019, 3", "Brut, NV, 1", "B, 2020, 1"),
    ).toBe("name, year, bottles");
    expect(read("Nombre, Bodega", "Protos, Protos")).toBe("name, maker");
  });

  it("takes a word that means something else in English only where nothing plainer is there", () => {
    expect(guessMap(["Name", "Art", "Type"])).toEqual(["name", "skip", "kind"]);
    expect(guessMap(["Name", "Rebsorte", "Typ"])).toEqual([
      "name",
      "skip",
      "kind",
    ]);
    expect(guessMap(["Name", "Cantina", "Produttore"])).toEqual([
      "name",
      "skip",
      "maker",
    ]);
    expect(read("Name, Art", "Chablis, label-12.png")).toBe("name, skip");
    expect(read("Name, Art", "Chablis, Weißwein")).toBe("name, kind");
    for (const other of [
      "Menu",
      "Core",
      "Price",
      "Preis",
      "Region",
      "Notes",
      "Bin",
      "Bottle size",
      "Flaschengröße",
      "Part number",
    ])
      expect([other, guessMap(["Name", other])[1]]).toEqual([other, "skip"]);
  });
});
