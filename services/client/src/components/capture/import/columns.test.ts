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
import {
  MAX_IMPORT_ROWS,
  parseDelimited,
  parseSheet,
  withFirstRow,
} from "./parse";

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
        headerNumber: 1,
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

  it("R-470: a volume in a count's cell is no count", () => {
    for (const cell of ["75 cl", "750ml", "1 L", "12 fl. oz"])
      expect([cell, bottlesOf(cell)]).toEqual([
        cell,
        { quantity: 1, sure: false },
      ]);
    expect(bottlesOf("6 x 75 cl")).toEqual({ quantity: 6, sure: false });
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
      "Bottles, Qty, No. of bottles, # of bottles, Anzahl, Anzahl (Flaschen), Menge, Flaschen, Stück, Quantité, Qté, Bouteilles, Nb de bouteilles, Cantidad, Botellas, N° botellas, Nº de botellas, Quantità, Bottiglie, N. bottiglie, Quantidade, Qtd, Garrafas, Número de garrafas, Bags, Bag, No. of bags, Beutel, Tüten, Anzahl Beutel, Sachets, Sacs, Nb de sachets, Bolsas, Nº de bolsas, Sacchetti, Buste, N. sacchetti, Sacos, Número de sacos",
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

  /** Rows of a list: what is under each header, by its place. */
  const CELLS: Readonly<Record<string, readonly string[]>> = {
    number: ["1", "2", "3"],
    size: ["75 cl", "75 cl", "150 cl"],
    count: ["3", "6", "12"],
    name: ["Alpha", "Beta", "Gamma"],
    maker: ["Norton", "Ridge", "Protos"],
    year: ["2015", "NV", "2019"],
    kind: ["Red", "White", "Red"],
  };
  const orders = <T>(of: readonly T[]): T[][] =>
    of.length < 2
      ? [[...of]]
      : of.flatMap((first, at) =>
          orders(of.filter((_, other) => other !== at)).map((rest) => [
            first,
            ...rest,
          ]),
        );
  const list = (columns: readonly (readonly [string, readonly string[]])[]) => {
    const sheet = {
      headers: columns.map(([header]) => header),
      rows: [0, 1, 2].map((row) =>
        columns.map(([, cells]) => cells[row] ?? ""),
      ),
      numbers: [2, 3, 4],
      over: 0,
    };
    const { map, guessed } = readColumns(sheet);
    return {
      map: Object.fromEntries(
        sheet.headers.map((header, at) => [header, map[at]]),
      ),
      checked: [...guessed].map((at) => sheet.headers[at]),
      quantities: rowsOf(sheet, map).map(({ quantity }) => quantity),
      names: rowsOf(sheet, map).map(({ name }) => name),
    };
  };

  it.each([
    ["#", "Bottle", "Quantity", "Wine", "Producer", "Vintage", "Type"],
    ["Number", "Bottle", "Qty", "Name", "Winery", "Year", "Kind"],
    ["Numero", "Menge", "Anzahl", "Wein", "Weingut", "Jahrgang", "Typ"],
    ["Numéro", "Bouteille", "Quantité", "Vin", "Domaine", "Millésime", "Type"],
    ["Número", "Botella", "Cantidad", "Vino", "Bodega", "Añada", "Tipo"],
    [
      "Numero",
      "Bottiglia",
      "Quantità",
      "Vino",
      "Cantina",
      "Annata",
      "Tipologia",
    ],
    [
      "Número",
      "Garrafa",
      "Quantidade",
      "Vinho",
      "Produtor",
      "Colheita",
      "Tipo",
    ],
  ])(
    "R-470: %s, %s and %s, in every order: only the last is the count",
    (number, size, count, name, maker, year, kind) => {
      const fixed = [
        [name, CELLS.name ?? []],
        [maker, CELLS.maker ?? []],
        [year, CELLS.year ?? []],
        [kind, CELLS.kind ?? []],
      ] as const;
      for (const three of orders([
        [number, CELLS.number ?? []],
        [size, CELLS.size ?? []],
        [count, CELLS.count ?? []],
      ] as const))
        for (const columns of [
          [...three, ...fixed],
          [...fixed, ...three],
          [...three.slice(0, 1), ...fixed, ...three.slice(1)],
        ])
          expect([columns.map(([header]) => header), list(columns)]).toEqual([
            columns.map(([header]) => header),
            {
              map: {
                [number]: "skip",
                [size]: "skip",
                [count]: "bottles",
                [name]: "name",
                [maker]: "maker",
                [year]: "year",
                [kind]: "kind",
              },
              checked: [],
              quantities: [3, 6, 12],
              names: ["Alpha", "Beta", "Gamma"],
            },
          ]);
    },
  );

  it("R-470: a sized column is never the count, nor a numbered one under a weak word", () => {
    for (const cells of [
      ["75 cl", "75cl", "1,5 l"],
      ["750ml", "750 mL", "375 ml"],
      ["0,75", "0,75", "1,5"],
      ["750", "750", "1500"],
      ["1", "2", "3"],
      ["1.", "2.", "3."],
    ])
      for (const header of [
        ...["Menge", "Numero", "Bouteille", "#"],
        ...(/^1\.?$/.test(cells[0] ?? "") ? [] : ["Qty", "Flaschen"]),
      ])
        expect([
          header,
          cells,
          list([
            ["Name", CELLS.name ?? []],
            [header, cells],
          ]).map[header],
        ]).toEqual([header, cells, "skip"]);
    // Two rows of a number column already count down the file.
    expect(
      read(
        "Numero, Vino, Cantina, Annata, Tipologia, Quantità",
        "1, Alpha, A, 2015, Rosso, 3",
        "2, Beta, B, 2016, Rosso, 6",
      ),
    ).toBe("skip, name, maker, year, kind, bottles");
    // Two bottle counts of 1 and 2 are counts.
    expect(read("Name, Qty", "Alpha, 1", "Beta, 2")).toBe("name, bottles");
    expect(read("Name, Menge", "Alpha, 6", "Beta, 2")).toBe("name, bottles");
    expect(read("Name, Bottle", "Alpha, 6", "Beta, 2")).toBe("name, bottles");
    expect(read("Name, Qty", "Alpha, 6 x 75cl")).toBe("name, bottles");
    // Its rows' numbers are no names either.
    expect(read("#, Whatever, Qty", "1, Alpha, 3", "2, Beta, 6")).toBe(
      "skip, name, bottles",
    );
  });

  it("LB38: a plain count is one even where it reads 1, 2, 3, and says so", () => {
    for (const header of [
      ...["Qty", "Quantity", "Anzahl", "Quantité", "Cantidad", "Quantità"],
      ...["Quantidade", "No. of bottles", "Bottles", "Flaschen"],
    ])
      expect(
        list([
          ["Name", CELLS.name ?? []],
          [header, ["1", "2", "3"]],
        ]),
      ).toMatchObject({
        map: { [header]: "bottles" },
        checked: [header],
        quantities: [1, 2, 3],
      });
    expect(
      list([
        ["#", ["1", "2", "3"]],
        ["Name", CELLS.name ?? []],
        ["Qty", ["1", "2", "3"]],
      ]),
    ).toMatchObject({ map: { "#": "skip", Qty: "bottles" }, checked: ["Qty"] });
  });

  it("R-470: with two that could be the count, the one taken says so", () => {
    const two = (one: string, other: string) => {
      const { map, checked } = list([
        ["Name", CELLS.name ?? []],
        [one, ["4", "2", "9"]],
        [other, CELLS.count ?? []],
      ]);
      return [map[one], map[other], checked];
    };
    expect(two("Numero", "Quantità")).toEqual([
      "skip",
      "bottles",
      ["Quantità"],
    ]);
    expect(two("Bottles", "Qty")).toEqual(["skip", "bottles", ["Qty"]]);
    expect(two("Bottle", "Bottles")).toEqual(["skip", "bottles", ["Bottles"]]);
    expect(two("Qty", "Quantity")).toEqual(["bottles", "skip", ["Qty"]]);
    // An empty one couldn't be.
    expect(
      list([
        ["Name", CELLS.name ?? []],
        ["Qty", []],
        ["Bottles", CELLS.count ?? []],
      ]),
    ).toMatchObject({ map: { Qty: "skip", Bottles: "bottles" }, checked: [] });
  });

  it.each([
    ["Designation", "Wine"],
    ["Designation", "Name"],
    ["Désignation", "Vin"],
    ["Bezeichnung", "Wein"],
    ["Descripción", "Vino"],
    ["Descrizione", "Nome"],
    ["Designação", "Vinho"],
  ])("R-471: %s names the drink only without %s", (weak, plain) => {
    const maker = ["Producer", CELLS.maker ?? []] as const;
    const said = ["Monte Bello", "", "Geyserville"];
    for (const columns of orders([
      maker,
      [weak, said],
      [plain, CELLS.name ?? []],
    ] as const))
      expect(list(columns)).toMatchObject({
        map: { [weak]: "skip", [plain]: "name" },
        checked: [],
      });
    expect(list([maker, [weak, said]]).map[weak]).toBe("name");
    // "Vin: Rouge" is no name.
    expect(
      list([
        [weak, said],
        [plain, ["Rouge", "Blanc", "Red"]],
      ]).map[weak],
    ).toBe("name");
  });

  it("reads CellarTracker's and Vivino's own exports", () => {
    expect(
      read(
        "iWine, Type, Color, Category, Size, Currency, Value, Price, TotalQuantity, Quantity, Pending, Vintage, Wine, Locale, Country, Region, SubRegion, Appellation, Producer, SortProducer, Varietal, MasterVarietal, Designation, Vineyard, CT, BeginConsume, EndConsume",
        "101, Red, Red, Dry, 750ml, USD, 200, 180, 3, 3, 0, 2015, Ridge Monte Bello, x, USA, California, x, x, Ridge, Ridge, Blend, Blend, Monte Bello, x, 95, 2025, 2045",
        "102, White, White, Dry, 750ml, USD, 20, 18, 6, 6, 0, 2019, Ridge Chardonnay, x, USA, California, x, x, Ridge, Ridge, Chardonnay, Chardonnay, , x, 90, 2021, 2027",
      ),
    ).toBe(
      "skip, kind, style, skip, skip, skip, skip, skip, skip, bottles, skip, year, name, skip, skip, skip, skip, skip, maker, skip, skip, skip, skip, skip, skip, skip, skip",
    );
    expect(
      read(
        "Winery, Wine name, Vintage, Region, Country, Regional wine style, Average rating, User cellar count, Wine type, Link to wine",
        "Ridge, Monte Bello, 2015, California, USA, x, 4.5, 3, Red Wine, https://x",
      ),
    ).toBe("maker, name, year, skip, skip, skip, skip, bottles, kind, skip");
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

describe("what is left, cases, titles and totals (LB45)", () => {
  const readFile = (text: string) => {
    const outcome = parseSheet(text, "list.csv");
    if (!outcome.ok) throw new Error(outcome.reason);
    const { map, guessed } = readColumns(outcome.sheet);
    return {
      map: map.join(", "),
      checked: [...guessed].map((at) => outcome.sheet.headers[at]),
      rows: rowsOf(outcome.sheet, map).map(({ name, quantity }) => [
        name,
        quantity,
      ]),
      numbers: outcome.sheet.numbers,
    };
  };

  it("R-567: a last row that is only a number is a sum, a drink's number isn't", () => {
    const head = "Wine,Producer,Vintage,Color,Bottles";
    expect(
      readFile(`${head}\nAlpha,A,2019,Red,2\nBeta,B,,White,3\n,,,,5`).rows,
    ).toEqual([
      ["Alpha", 2],
      ["Beta", 3],
    ]);
    // Drinks named by a number, or with a year and no name.
    expect(readFile(`${head}\n1865,,,,5\n,,2015,,2`).rows).toEqual([
      ["1865", 5],
      ["", 2],
    ]);
  });

  it.each([
    "Cases",
    "No. of cases",
    "Cases in cellar",
    "Kisten",
    "Caisses",
    "Cajas",
    "Casse",
    "Caixas",
  ])("R-568: %s is the count, to be checked and not multiplied", (header) => {
    expect(
      readFile(
        `Wine,Producer,Vintage,Color,${header}\nAlpha,A,2019,Red,1\nBeta,B,2020,Red,2`,
      ),
    ).toMatchObject({
      checked: [header],
      rows: [
        ["Alpha", 1],
        ["Beta", 2],
      ],
    });
  });

  it("R-568: bottles are the count beside cases, and a case's price is none", () => {
    expect(readFile("Wine,Cases,Bottles\nAlpha,1,12\nBeta,2,24").rows).toEqual([
      ["Alpha", 12],
      ["Beta", 24],
    ]);
    expect(readFile("Wine,Case price\nAlpha,120\nBeta,90").map).toBe(
      "name, skip",
    );
  });

  it.each([
    ["Wein", "Kisten", "Menge"],
    ["Wine", "Cases", "Amount"],
    ["Wine", "Cases", "Btl"],
    ["Wine", "Cases", "Bottle"],
    ["Wine", "Cases", "Number"],
    ["Wein", "Kisten", "Flasche"],
    ["Vin", "Caisses", "Bouteille"],
  ])("R-591: %s, %s, %s: any count of bottles beats one of cases", (...on) => {
    const [wine, cases, bottles] = on;
    for (const headers of [
      [wine, cases, bottles],
      [wine, bottles, cases],
    ]) {
      const row = (name: string, inCases: number, count: number) =>
        headers
          .map((one) => (one === wine ? name : one === cases ? inCases : count))
          .join(",");
      expect(
        readFile([headers, row("A", 2, 24), row("B", 1, 12)].join("\n")).rows,
      ).toEqual([
        ["A", 24],
        ["B", 12],
      ]);
    }
  });

  it.each([
    ["Wine,Cases", 3],
    ["Wein,Kisten", 5],
  ])("R-596: %s reading 1 to %d is the count, to check", (headers, count) => {
    const file = Array.from({ length: count }, (_, at) => `W${at},${at + 1}`);
    const read = readFile([headers, ...file].join("\n"));
    expect(read.rows.map(([, bottles]) => bottles)).toEqual(
      file.map((_, at) => at + 1),
    );
    expect(read.checked).toEqual([headers.split(",")[1]]);
  });

  it("R-596: cases that read 1, 2, 3 still lose to a count of bottles", () => {
    expect(readFile("Wine,Cases,Menge\nA,1,12\nB,2,24\nC,3,36").rows).toEqual([
      ["A", 12],
      ["B", 24],
      ["C", 36],
    ]);
  });

  it("R-591: beside a size or a row number, cases are the count", () => {
    for (const file of [
      "Wine,Cases,Bottle\nA,2,75 cl\nB,1,75 cl",
      "Wine,Cases,Number\nA,2,1\nB,1,2\nC,4,3",
    ]) {
      expect(readFile(file).rows.slice(0, 2)).toEqual([
        ["A", 2],
        ["B", 1],
      ]);
    }
  });

  it("R-569: the first row can be a drink", () => {
    const outcome = parseSheet("\nAlpha\nBeta\nGamma\n", "names.csv");
    if (!outcome.ok) throw new Error(outcome.reason);
    const sheet = withFirstRow(outcome.sheet);
    expect(sheet).toMatchObject({
      headers: [""],
      rows: [["Alpha"], ["Beta"], ["Gamma"]],
      numbers: [2, 3, 4],
    });
    const { map } = readColumns(sheet);
    expect(rowsOf(sheet, map).map(({ name }) => name)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
  });

  it.each([
    ["Bottles Purchased", "Bottles Remaining"],
    ["Bought", "Left"],
    ["Qty Bought", "Qty In Cellar"],
    ["Quantity", "Remaining"],
    ["Gekauft", "Bestand"],
    ["Flaschen gekauft", "Flaschen übrig"],
    ["Bouteilles achetées", "Bouteilles restantes"],
    ["Botellas compradas", "Botellas restantes"],
    ["Bottiglie acquistate", "Bottiglie rimaste"],
    ["Garrafas compradas", "Garrafas restantes"],
  ])(
    "R-517: of %s and %s the second is the count, to be checked",
    (bought, left) => {
      for (const [headers, rows] of [
        [`Wine,${bought},${left}`, "Alpha,6,5\nBeta,3,2"],
        [`Wine,${left},${bought}`, "Alpha,5,6\nBeta,2,3"],
      ])
        expect(readFile(`${headers}\n${rows}`)).toMatchObject({
          checked: [left],
          rows: [
            ["Alpha", 5],
            ["Beta", 2],
          ],
        });
    },
  );

  it("R-517: what was bought is the count where nothing says what is left", () => {
    expect(readFile("Wine,Qty Bought\nAlpha,6\nBeta,3")).toMatchObject({
      map: "name, bottles",
      checked: ["Qty Bought"],
    });
    expect(readFile("Wine,Bottles left\nAlpha,6\nBeta,3")).toMatchObject({
      map: "name, bottles",
      checked: [],
    });
    expect(readFile("Wine,Qty Bought,Qty\nAlpha,6,4\nBeta,3,9").map).toBe(
      "name, skip, bottles",
    );
  });

  it("R-517: a day, a price, a place or the row's number is no count", () => {
    for (const [header, one, two, three] of [
      ["Purchased", "2023-05-01", "2022-01-09", "2022-01-10"],
      ["Bought", "12.50", "30.00", "9.95"],
      ["In cellar", "Yes", "No", "Yes"],
      ["Left", "1", "2", "3"],
      ["Purchase date", "1", "5", "9"],
      ["Bottles drunk", "1", "5", "9"],
    ])
      expect([
        header,
        readFile(`Wine,${header}\nAlpha,${one}\nBeta,${two}\nGamma,${three}`)
          .map,
      ]).toEqual([header, "name, skip"]);
  });

  it("R-518: a count in cases asks", () => {
    for (const cell of [
      ...["1 case", "2 cases", "2cs", "1 Kiste", "2 caisses", "1 caja"],
      ...["2 casse", "1 caixa", "1 dozen", "12er Karton"],
    ])
      expect([cell, bottlesOf(cell).sure]).toEqual([cell, false]);
    for (const cell of ["6", "x6", "6 bottles", "6 Flaschen"])
      expect([cell, bottlesOf(cell)]).toEqual([
        cell,
        { quantity: 6, sure: true },
      ]);
  });

  const TABLE = "Wine;Year;Qty\nAlpha;2015;3\nBeta;2016;6";
  const AS_IT_IS = {
    map: "name, year, bottles",
    checked: [],
    rows: [
      ["Alpha", 3],
      ["Beta", 6],
    ],
  };
  it.each([
    ["Excel’s sep line", `sep=;\n${TABLE}`, 2],
    ["one with a byte-order mark", `\uFEFFsep=;\r\n${TABLE}`, 2],
    ["one with another mark", `sep=|\n${TABLE.replaceAll(";", "|")}`, 2],
    ["a title", `My cellar\n${TABLE}`, 2],
    ["a padded title", `My cellar;;\n\n${TABLE}`, 3],
    ["a title with commas", `Wines, beers and more\n${TABLE}`, 2],
    ["two titles", `My cellar\nExported 2026-12-01\n${TABLE}`, 3],
    ["all of it", `sep=;\nMy cellar;;\n${TABLE}\nTotal;;9`, 3],
  ])("R-519: the header is found under %s", (_, text, header) => {
    expect(readFile(text)).toEqual({
      ...AS_IT_IS,
      numbers: [header + 1, header + 2],
    });
  });

  it("R-519: a Total row is no drink", () => {
    for (const total of [
      ...["Total;;9", ";Total;9", "Total: 9 bottles", "Grand total;;9"],
      ...["Summe;;9", "Total général;;9 bouteilles", "Subtotal;;€9.00"],
    ])
      expect([total, readFile(`${TABLE}\n${total}`)]).toMatchObject([
        total,
        AS_IT_IS,
      ]);
    // A drink called so has a maker, or a longer name.
    expect(
      readFile("Wine,Maker,Qty\nTotal,Ridge,2\nTotal Eclipse,,1").rows,
    ).toEqual([
      ["Total", 2],
      ["Total Eclipse", 1],
    ]);
  });

  const headersOf = (text: string) => {
    const outcome = parseSheet(text, "list.csv");
    if (!outcome.ok) throw new Error(outcome.reason);
    return [outcome.sheet.headers.join("|"), outcome.sheet.rows.length];
  };
  const REGIONS = "Barolo,Piedmont,40\nRioja,Rioja,18\nChablis,Burgundy,25";
  const COUNTS = "Barolo,2\nRioja,3";
  it.each([
    ["one known column", `My wines\nWine,Region,Price\n${REGIONS}`],
    ["a padded title", `My wines,,\nWine,Region,Price\n${REGIONS}`],
    ["a bare word", `Wines\nWine,Region,Price\n${REGIONS}`],
    ["two titles", `Cellar list\nJared,2026\nWine,Region,Price\n${REGIONS}`],
    ["a maker’s column", `My beers\nBrewery,Region,Price\n${REGIONS}`],
    ["semicolons", `My wines\nWein;Region;Preis\nBarolo;Piemont;12,50`],
    ["as wide", `My cellar,December 2026\nWine,Qty\n${COUNTS}`],
    ["as wide, a name", `Cellar,Jared\nWine,Qty\n${COUNTS}`],
    ["as wide, known", `Vinos,Diciembre 2026\nVino,Cantidad\n${COUNTS}`],
    ["as wide, one", `My cellar,12/2026\nWine,Region\nBarolo,Piedmont`],
    ["wider", `My cellar,Home,May 2026\nWine,Qty,\n${COUNTS}`],
  ])("R-549: the header is found under a title: %s", (_, text) => {
    const at = text
      .split("\n")
      .findIndex((line) => /^(Wine|Wein|Brewery|Vino)[,;]/.test(line));
    const lines = text.split("\n");
    expect(headersOf(text)).toEqual([
      (lines[at] ?? "").replaceAll(/[,;]/g, "|"),
      lines.length - at - 1,
    ]);
  });

  it.each([
    [
      "one known word",
      "Wine,Region,Notes\nBarolo,Piedmont,Estate\nRioja,Rioja,House",
    ],
    [
      "no known word",
      "Naam,Merk,Soort\nHouse,Ridge,Coffee\nAlpha,Ridge,Coffee",
    ],
    [
      "no known word, and a kind",
      "Naam,Soort,Prijs\nBarolo,Wine,40\nRioja,Wine,18",
    ],
    ["one column, and a stray comma", "Wine\nBarolo, Estate\nRioja"],
    [
      "tabs, and commas in notes",
      "Wine\tRegion\tNotes\nBarolo\tPiedmont\tgood, estate\nRioja\tRioja\tfine, house",
    ],
    ["a year of prices", "Wine,2025,2026\nBarolo,30,40"],
  ])("R-549: a first row that is the header stays it: %s", (_, text) => {
    const lines = text.split("\n");
    expect(headersOf(text)).toEqual([
      (lines[0] ?? "").replaceAll(/[,\t]/g, "|"),
      lines.length - 1,
    ]);
  });

  const PRICED =
    "Wine,Region,Year,Qty,Price\nBarolo,Piedmont,2015,1,40\nRioja,Rioja,2016,3,18";
  it("R-550: a Total row by its other names is no drink", () => {
    for (const total of [
      ...["Total wines,,,4", "Total btls,,,4,", "Total value,,,,$400"],
      ...["Total cost,,,,120", "Total bottles in cellar,,,4,", "TOTAL:,,,4,94"],
      ...["Total value: $400", "Bottles total,,,4,", "Cellar total,,,4,$94.00"],
      ...['Grand total value (USD),,,,"1,094.00"', "Total,,,4 btls,94 USD"],
      ...["Total bottles,4,Total value,,$94", 'Gesamtwert,,,,"94,00 €"'],
      ...["Wert gesamt,,,,94", "Valeur totale,,,,94", "Total de vinos,,,4,"],
      ...["Valor total,,,,94", "Valore totale,,,,94", "Total des vins,,,4,"],
    ])
      expect([total, readFile(`${PRICED}\n${total}`).rows]).toEqual([
        total,
        [
          ["Barolo", 1],
          ["Rioja", 3],
        ],
      ]);
  });

  it("R-558: a sum that is less than a bottle’s price is no drink", () => {
    const under = (head: string, lines: string[]) =>
      readFile([head, ...lines].join("\n")).rows.map(([name]) => name);
    expect(
      under("Wine,Producer,Year,Bottles,Price", [
        ...["Muscadet,Luneau,2020,4,14", "Rioja,Muga,2018,5,18"],
        ...["Subtotal,,,9,32", "Barolo,Vajra,2016,2,60"],
        ...["Hermitage,Chave,2012,1,240", "Subtotal,,,3,300"],
        "Total,,,12,332",
      ]),
    ).toEqual(["Muscadet", "Rioja", "Barolo", "Hermitage"]);
    for (const total of ["Total,,,4,29.00", "Total,,,4,0", "Total Wine,,,1,12"])
      expect([total, readFile(`${PRICED}\n${total}`).rows.length]).toEqual([
        total,
        2,
      ]);
    expect(
      under("Wein,Weingut,Jahrgang,Anzahl,Bewertung", [
        ...["Riesling,Loosen,2019,12,93", "Silvaner,Wirsching,2020,6,91"],
        "Summe,,,18,91",
      ]),
    ).toEqual(["Riesling", "Silvaner"]);
  });

  it("R-550: a drink called Total has a year, a maker or a longer name", () => {
    for (const drink of [
      ...["Total,,2019,2,", "Total Value,,2019,1,12"],
      ...["Total,Piedmont,,1,", "Total Eclipse,,,1,", "Total Recall,,,,12"],
    ])
      expect([drink, readFile(`${PRICED}\n${drink}`).rows.length]).toEqual([
        drink,
        3,
      ]);
  });

  it("R-519: a title over one column, and a first row that is a header", () => {
    expect(readFile("My wines in Spain\nWine\nAlpha\nBeta").rows).toEqual([
      ["Alpha", 1],
      ["Beta", 1],
    ]);
    // No known word, but no title either: the rows under it stay.
    expect(
      readFile("Foo,Bar,Baz\nAlpha,Wine,Bottle\nBeta,Wine,Can").rows,
    ).toEqual([
      ["Alpha", 1],
      ["Beta", 1],
    ]);
  });
});
