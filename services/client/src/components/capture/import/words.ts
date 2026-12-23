/**
 * The words a file uses for a kind and for a style, and how one is found in a
 * cell: as whole words in any alphabet, with or without accents (R-391).
 */
import { foldAccents } from "@cellar-assistant/contracts/batches";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

/** Its words alone: no case, accents or punctuation. */
export const plain = (text: string): string =>
  foldAccents(text)
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Whether `text` has `word` in it, whole. */
export const hasWord = (text: string, word: string): boolean =>
  ` ${plain(text)} `.includes(` ${plain(word)} `);

/** Words that say a kind, checked in this order (barley wine before wine). */
export const KIND_WORDS: readonly (readonly [
  ApiItemType,
  readonly string[],
])[] = [
  [
    "SAKE",
    [
      ...["sake", "junmai", "ginjo", "daiginjo", "honjozo", "nigori"],
      ...["namazake", "koshu", "nihonshu", "karakuchi", "amakuchi"],
    ],
  ],
  [
    "TEA",
    [
      ...["tea", "teas", "oolong", "sencha", "matcha", "gyokuro", "puerh"],
      ...["pu-erh", "pu'er", "puer", "darjeeling", "assam", "ceylon"],
      ...["earl grey", "chai", "rooibos", "tisane", "genmaicha", "hojicha"],
      ...["tieguanyin", "longjing", "lapsang souchong", "yerba mate"],
      ...["yerba maté"],
    ],
  ],
  [
    "COFFEE",
    [
      ...["coffee", "coffees", "espresso", "arabica", "robusta", "roast"],
      ...["single origin", "decaf", "geisha", "gesha"],
    ],
  ],
  [
    "BEER",
    [
      ...["beer", "beers", "ale", "ales", "lager", "lagers", "ipa", "neipa"],
      ...["dipa", "tipa", "wcipa", "apa", "esb", "ris", "stout", "porter"],
      ...["pils", "pilsner", "pilsener", "helles", "hell", "bock", "maibock"],
      ...["doppelbock", "eisbock", "dunkel", "dunkelweizen", "schwarzbier"],
      ...["weiss", "weissbier", "weizen", "weizenbock", "hefe", "hefeweizen"],
      ...["witbier", "wit", "saison", "sour", "gose", "geuze", "gueuze"],
      ...["lambic", "kriek", "tripel", "dubbel", "quadrupel", "quad"],
      ...["kölsch", "bitter", "cider", "märzen", "rauchbier", "roggenbier"],
      ...["barleywine", "barley wine", "altbier", "oktoberfest"],
      ...["oud bruin", "bière de garde"],
    ],
  ],
  [
    "SPIRIT",
    [
      ...["spirit", "spirits", "whisky", "whiskey", "whiskies", "whiskeys"],
      ...["scotch", "bourbon", "rye", "single malt", "rum", "ron", "rhum"],
      ...["cachaça", "gin", "vodka", "tequila", "mezcal", "brandy", "cognac"],
      ...["armagnac", "calvados", "grappa", "pisco", "amaro", "liqueur"],
      ...["liqueurs", "apéritif", "aperitivo", "vermouth", "vermut"],
      ...["absinthe", "baijiu", "shochu", "soju", "moonshine"],
      ...["eau de vie", "aquavit", "akvavit", "bitters"],
    ],
  ],
  [
    "WINE",
    [
      ...["wine", "wines", "red", "white", "rosé", "sparkling", "bubbles"],
      ...["champagne", "cava", "prosecco", "crémant", "franciacorta", "sekt"],
      ...["pét-nat", "lambrusco", "port", "sherry", "madeira", "marsala"],
      ...["sauternes", "tokaji", "icewine", "rouge", "tinto", "rosso"],
      ...["rosado", "rosato", "riesling", "chardonnay", "cabernet", "merlot"],
      ...["pinot", "syrah", "shiraz", "grenache", "malbec", "zinfandel"],
      ...["sangiovese", "nebbiolo", "barolo", "barbaresco", "chianti"],
      ...["rioja", "tempranillo", "sauvignon", "chenin", "gewürztraminer"],
      ...["grüner", "viognier", "barbera", "bordeaux", "burgundy"],
      ...["bourgogne", "beaujolais", "blend"],
    ],
  ],
];

/**
 * Words that mean a style without being its name, by the server's own values
 * (R-392). What no value fits ("lager", "sour", "port") is not here: the row
 * says that the style is left out.
 */
export const MEANS: Partial<
  Record<ApiItemType, readonly (readonly [string, readonly string[]])[]>
> = {
  WINE: [
    ["RED", ["rouge", "tinto", "rosso", "vin rouge", "vino tinto"]],
    ["WHITE", ["blanc", "blanco", "bianco", "branco"]],
    ["ROSE", ["rosado", "rosato"]],
    [
      "SPARKLING",
      [
        ...["champagne", "cava", "prosecco", "crémant", "franciacorta"],
        ...["sekt", "pét-nat", "bubbles", "bubbly", "spumante", "espumante"],
      ],
    ],
    ["DESSERT", ["sauternes", "tokaji", "icewine", "ice wine", "eiswein"]],
  ],
  BEER: [
    [
      "INDIA_PALE_ALE",
      ["ipa", "neipa", "dipa", "tipa", "wcipa", "ddh ipa", "double ipa"],
    ],
    ["PALE_ALE", ["apa", "xpa"]],
    ["BITTER", ["esb", "extra special bitter"]],
    ["STOUT", ["ris"]],
    ["BARLEY_WINE", ["barleywine"]],
    ["BERLINER_WEISSE", ["berliner"]],
    ["GEUZE", ["gueuze"]],
    ["HEFEWEIZEN", ["hefe"]],
    ["KOLSCH", ["kölsch"]],
    ["MAIBOCK_HELLES_BOCK", ["maibock", "heller bock"]],
    ["OKTOBERFESTBIER_MARZENDBIER", ["oktoberfest", "märzen", "festbier"]],
    ["PILSENER_PILSNER_PILS", ["pils", "pilsner", "pilsener"]],
    ["SCHWARZBIER", ["black lager"]],
    ["SMOKED_BEER", ["rauchbier"]],
    ["ALTBIER", ["alt"]],
    ["WEISSBIER", ["weiss", "weisse", "weizen"]],
    ["WITBIER", ["wit"]],
    ["DORTMUNDER_EXPORT", ["dortmunder"]],
    ["STEAM_BEER", ["california common"]],
    ["WOOD_AGED_BEER", ["barrel aged"]],
  ],
  SPIRIT: [
    [
      "SCOTCH",
      ["scotch whisky", "single malt scotch", "single malt scotch whisky"],
    ],
    ["WHISKEY", ["whisky", "rye", "single malt"]],
    [
      "BRANDY_COGNAC",
      ["brandy", "cognac", "armagnac", "calvados", "grappa", "pisco"],
    ],
    ["RUM", ["rhum", "ron", "cachaça"]],
    ["LIQUEURS", ["liqueur"]],
    [
      "AMARO_APERITIF_VERMOUTH",
      ["amaro", "apéritif", "aperitivo", "vermouth", "vermut"],
    ],
  ],
  SAKE: [
    ["dry", ["karakuchi"]],
    ["sweet", ["amakuchi"]],
    ["light", ["tanrei"]],
    ["rich", ["nojun"]],
  ],
  TEA: [
    [
      "green",
      ["sencha", "matcha", "gyokuro", "genmaicha", "hojicha", "longjing"],
    ],
    [
      "black",
      [
        ...["darjeeling", "assam", "ceylon", "earl grey", "english breakfast"],
        ...["lapsang souchong"],
      ],
    ],
    ["oolong", ["tieguanyin"]],
    ["pu_erh", ["puerh", "pu'er", "puer", "pu-erh"]],
    ["herbal", ["tisane"]],
    ["mate", ["yerba maté"]],
  ],
};
