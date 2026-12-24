/** R-391, R-392: a file's words for a kind and for a style. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { kindOf, rowsOf } from "./columns";
import { styleIn, styleOf } from "./style";
import { KIND_WORDS, MEANS } from "./words";

const REFERENCE = JSON.parse(
  readFileSync(
    new URL(
      "../../../../../actors/scripts/reference-data.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
/** A list the server holds, wherever it sits in the file. */
const listOf = (key: string, at: unknown = REFERENCE): string[] => {
  if (typeof at !== "object" || at === null) return [];
  for (const [name, value] of Object.entries(at)) {
    if (name === key && Array.isArray(value))
      return value.map((each: { value: string }) => each.value);
    const deeper = listOf(key, value);
    if (deeper.length > 0) return deeper;
  }
  return [];
};
const VALUES: Partial<Record<ApiItemType, string[]>> = {
  WINE: listOf("wine_style"),
  BEER: listOf("beer_style"),
  SPIRIT: listOf("spirit_type"),
  SAKE: listOf("sake_type"),
  TEA: listOf("tea_category"),
};

const bare = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "");

describe("a kind", () => {
  test("is known by every word for it, accented or not, in any case", () => {
    for (const [type, words] of KIND_WORDS)
      for (const word of words)
        for (const written of [
          word,
          bare(word),
          word.normalize("NFD"),
          word.toUpperCase(),
          `Old ${word}`,
          `${word}, dry`,
          `(${word})`,
        ])
          expect([written, kindOf(written)]).toEqual([written, type]);
  });

  test("ends in an accent or not", () => {
    expect(kindOf("Rosé")).toBe("WINE");
    expect(kindOf("rose")).toBe("WINE");
    expect(kindOf("Crémant de Loire")).toBe("WINE");
    expect(kindOf("Kölsch")).toBe("BEER");
    expect(kindOf("Apéritif")).toBe("SPIRIT");
    expect(kindOf("Yerba maté")).toBe("TEA");
    expect(kindOf("Weißbier")).toBe("BEER");
  });

  test("is no part of another word, in any alphabet", () => {
    for (const text of [
      "Ginger",
      "Portée",
      "Ginéa",
      "Éale",
      "Rumänien",
      "Čaj",
      "Teaк",
      "Winery",
    ])
      expect([text, kindOf(text)]).toEqual([text, null]);
  });
});

describe("a style", () => {
  test("every short form names one the server has", () => {
    for (const [type, meanings] of Object.entries(MEANS)) {
      const values = VALUES[type as ApiItemType] ?? [];
      for (const [value, words] of meanings) {
        expect(values).toContain(value);
        for (const word of words)
          expect([word, styleIn(type as ApiItemType, word, values)]).toEqual([
            word,
            value,
          ]);
      }
    }
  });

  test.each([
    ["BEER", "IPA", "INDIA_PALE_ALE"],
    ["BEER", "NEIPA", "INDIA_PALE_ALE"],
    ["BEER", "DIPA", "INDIA_PALE_ALE"],
    ["BEER", "Double IPA", "INDIA_PALE_ALE"],
    ["BEER", "APA", "PALE_ALE"],
    ["BEER", "ESB", "BITTER"],
    ["BEER", "RIS", "STOUT"],
    ["BEER", "Hefe", "HEFEWEIZEN"],
    ["BEER", "Pils", "PILSENER_PILSNER_PILS"],
    ["BEER", "Märzen", "OKTOBERFESTBIER_MARZENDBIER"],
    ["BEER", "Barleywine", "BARLEY_WINE"],
    ["BEER", "Gueuze", "GEUZE"],
    ["SPIRIT", "Whisky", "WHISKEY"],
    ["SPIRIT", "Scotch", "SCOTCH"],
    ["SPIRIT", "Single malt Scotch whisky", "SCOTCH"],
    ["SPIRIT", "Kentucky bourbon whiskey", "BOURBON"],
    ["SPIRIT", "Armagnac", "BRANDY_COGNAC"],
    ["SPIRIT", "Liqueur", "LIQUEURS"],
    ["SPIRIT", "Rhum agricole", "RUM"],
    ["SPIRIT", "Amaro", "AMARO_APERITIF_VERMOUTH"],
    ["WINE", "Rosado", "ROSE"],
    ["WINE", "Bubbles", "SPARKLING"],
    ["WINE", "Tinto", "RED"],
    ["WINE", "Sauternes", "DESSERT"],
    ["SAKE", "Karakuchi", "dry"],
    ["TEA", "Sencha", "green"],
    ["TEA", "Pu'er", "pu_erh"],
    ["TEA", "Earl Grey", "black"],
  ] as const)("%s %s is %s", (type, words, value) => {
    expect(styleIn(type, words, VALUES[type] ?? [])).toBe(value);
    expect(kindOf(words)).toBe(words === "Rhum agricole" ? "SPIRIT" : type);
  });
});

/** Every way a list in one of six languages says a kind, and its style. */
const TABLE: readonly (readonly [ApiItemType, string | null, string])[] = [
  ["WINE", null, "Wine, Vin, Vino, Vinho, Wein, Weine"],
  ["WINE", "RED", "Red, Rouge, Vin rouge, Tinto, Vino tinto, Rosso"],
  ["WINE", "RED", "Vino rosso, Rot, Rotwein, Vinho tinto"],
  ["WINE", "WHITE", "White, Blanc, Vin blanc, Blanco, Vino blanco, Bianco"],
  ["WINE", "WHITE", "Vino bianco, Weißwein, Branco, Vinho branco"],
  ["WINE", "ROSE", "Rosé, Vin rosé, Rosado, Rosato, Roséwein, Vinho rosé"],
  ["WINE", "SPARKLING", "Sparkling, Vin mousseux, Espumoso, Spumante"],
  ["WINE", "SPARKLING", "Schaumwein, Espumante, Cava blanco, Sekt weiß"],
  ["WINE", "SPARKLING", "Crémant blanc, Sparkling red, Blanc de blancs"],
  ["WINE", "DESSERT", "Dessert wine, Vin doux, Vino dulce, Vino dolce"],
  ["WINE", "SPARKLING", "Schaumweine, Perlwein, Effervescent, Espumosos"],
  ["WINE", "ROSE", "Roséweine, Rosados, Rosati"],
  ["WINE", "DESSERT", "Süßwein, Vinho doce, White dessert wine"],
  ["BEER", null, "Beer, Bière, Cerveza, Birra, Bier, Cerveja"],
  ["BEER", "WEISSBIER", "Weißbier, Weizenbier"],
  ["BEER", "BERLINER_WEISSE", "Berliner Weiße"],
  ["BEER", "STOUT", "Stout, Barrel-aged stout, Barrel aged imperial stout"],
  ["BEER", "BARLEY_WINE", "Barrel-aged barleywine, Barley wine"],
  ["SPIRIT", null, "Spirits, Spiritueux, Destilado, Distillati, Spirituosen"],
  ["SPIRIT", "LIQUEURS", "Liqueur, Licor, Liquore, Likör, Licor de café"],
  ["SPIRIT", "RUM", "Rum, Rhum blanc, Ron blanco"],
  ["SPIRIT", "GIN", "Gin, Ginebra"],
  ["SPIRIT", "TEQUILA", "Tequila blanco"],
  ["SPIRIT", "AMARO_APERITIF_VERMOUTH", "Vermouth bianco, Vermut rosso"],
  ["COFFEE", null, "Coffee, Café, Caffè, Kaffee"],
  ["TEA", null, "Tea, Thé, Té, Tè, Tee, Chá"],
  ["TEA", "green", "Green tea, Thé vert, Té verde, Grüner Tee, Chá verde"],
  ["TEA", "black", "Black tea, Thé noir, Té negro, Tè nero, Schwarzer Tee"],
  ["SAKE", null, "Sake, Saké, Saquê"],
];

describe("kinds and styles in six languages (R-437, R-439)", () => {
  for (const [type, style, words] of TABLE)
    test(`${words}: ${style ?? type}`, () => {
      for (const word of words.split(", "))
        expect([
          word,
          kindOf(word),
          styleIn(type, word, VALUES[type] ?? []),
        ]).toEqual([word, type, style]);
    });

  test("barrel aged is a style only where no other is named", () => {
    const beer = VALUES.BEER ?? [];
    expect(styleIn("BEER", "Barrel aged", beer)).toBe("WOOD_AGED_BEER");
    expect(styleIn("BEER", "Barrel-aged sour", beer)).toBe("WOOD_AGED_BEER");
    const lists = { ...VALUES, COFFEE: [] } as unknown as Parameters<
      typeof styleOf
    >[2];
    expect(
      styleOf({ styleWords: ["Barrel aged", "Stout"] }, "BEER", lists),
    ).toBe("STOUT");
    expect(styleOf({ styleWords: ["White", "Sparkling"] }, "WINE", lists)).toBe(
      "SPARKLING",
    );
  });
});

describe("Weiß alone is read by the rest of its column (R-438)", () => {
  const kinds = (field: "kind" | "style", ...cells: string[]) =>
    rowsOf(
      {
        headers: ["Name", "Farbe"],
        rows: cells.map((cell) => ["A", cell]),
        numbers: cells.map((_, at) => at + 2),
        over: 0,
      },
      ["name", field],
    ).map(({ itemType }) => itemType);

  test.each(["kind", "style"] as const)("in the %s column", (field) => {
    expect(kinds(field, "Rot", "Weiß")).toEqual(["WINE", "WINE"]);
    expect(kinds(field, "Weiss", "Rosé", "Bier")).toEqual([
      "WINE",
      "WINE",
      "BEER",
    ]);
    expect(kinds(field, "Pils", "Weiße", "Wein")).toEqual([
      "BEER",
      "BEER",
      "WINE",
    ]);
    // Nothing tells, or both are there: the page asks.
    expect(kinds(field, "Weiß", "Weiß")).toEqual([null, null]);
    expect(kinds(field, "Weiß", "Wein")).toEqual([null, "WINE"]);
    expect(kinds(field, "Rot", "Weiß", "Pils")).toEqual(["WINE", null, "BEER"]);
  });

  test("as a wine it is white, as a beer a Weissbier", () => {
    expect(styleIn("WINE", "Weiß", VALUES.WINE ?? [])).toBe("WHITE");
    expect(styleIn("BEER", "Weiß", VALUES.BEER ?? [])).toBe("WEISSBIER");
  });
});

describe("Blanco alone is read by the rest of its column (R-472)", () => {
  const kinds = (field: "kind" | "style", ...rows: [string, string][]) =>
    rowsOf(
      {
        headers: ["Name", "Type"],
        rows,
        numbers: rows.map((_, at) => at + 2),
        over: 0,
      },
      ["name", field],
    ).map(({ itemType }) => itemType);

  test.each(["kind", "style"] as const)("in the %s column", (field) => {
    for (const beside of ["Reposado", "Añejo", "Extra anejo", "Joven"])
      expect([
        beside,
        kinds(field, ["Fortaleza", "Blanco"], ["Ocho", beside]),
      ]).toEqual([beside, [null, null]]);
    for (const beside of ["Tequila", "Mezcal"])
      expect([
        beside,
        kinds(field, ["Fortaleza", "Blanco"], ["Ocho", beside]),
      ]).toEqual([beside, [null, "SPIRIT"]]);
    // The row itself says so.
    expect(
      kinds(field, ["Tequila Ocho", "Blanco"], ["Rueda", "Blanco"]),
    ).toEqual([null, "WINE"]);
    for (const beside of ["Tinto", "Tinto joven", "Blanco", "Crianza"])
      expect([
        beside,
        kinds(field, ["Rueda", "Blanco"], ["Protos", beside])[0],
      ]).toEqual([beside, "WINE"]);
    expect(
      kinds(
        field,
        ["Rueda", "Vino blanco"],
        ["Ocho", "Tequila blanco"],
        ["Ocho", "Reposado"],
      ),
    ).toEqual(["WINE", "SPIRIT", null]);
  });
});
