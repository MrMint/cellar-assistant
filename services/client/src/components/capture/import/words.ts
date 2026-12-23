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

/** Each kind's own name in the six languages: a kind, and no style of it. */
const KIND_NAMES = {
  WINE: [
    ...["wine", "wines", "vin", "vins", "vino", "vinos", "vini", "vinho"],
    ...["vinhos", "wein", "weine"],
  ],
  BEER: [
    ...["beer", "beers", "bière", "bières", "cerveza", "cervezas", "birra"],
    ...["birre", "bier", "cerveja", "cervejas"],
  ],
  SPIRIT: [
    ...["spirit", "spirits", "spiritueux", "spirituose", "spirituosen"],
    ...["destilado", "destilados", "distillato", "distillati"],
  ],
  COFFEE: ["coffee", "coffees", "café", "cafés", "caffè", "kaffee"],
  SAKE: ["sake", "saquê"],
  TEA: ["tea", "teas", "tee", "tees", "chá", "chás"],
} as const satisfies Record<ApiItemType, readonly string[]>;

/** Tea only as a whole cell with its accent: "the" is in too much else. */
export const TEA_ALONE = ["thé", "té", "tè"] as const;

/** Whether `text` is only a kind's name (`type`'s, when given). */
export const isKindName = (text: string, type?: ApiItemType): boolean =>
  (Object.entries(KIND_NAMES) as [ApiItemType, readonly string[]][]).some(
    ([of, names]) =>
      (type === undefined || of === type) &&
      [...names, ...(of === "TEA" ? TEA_ALONE : [])].some(
        (name) => plain(name) === plain(text),
      ),
  );

/** White, of a wine or of a wheat beer: its column tells which (R-438). */
export const WEISS = ["weiß", "weiße"] as const;

/**
 * Words of a tequila or a mezcal. "Blanco", white of a wine or of one of
 * these, is no kind word of its own: `kindOf` reads what it stands beside.
 */
export const AGAVE = [
  ...["tequila", "tequilas", "mezcal", "mezcales", "agave"],
  ...["reposado", "añejo", "joven", "cristalino"],
] as const;

/** Words that say a kind, checked in this order (barley wine before wine). */
export const KIND_WORDS: readonly (readonly [
  ApiItemType,
  readonly string[],
])[] = [
  // Before what they are made with ("Licor de café").
  [
    "SPIRIT",
    [
      ...["liqueur", "liqueurs", "likör", "liköre", "licor", "licores"],
      ...["liquore", "liquori", "kräuterlikör"],
    ],
  ],
  [
    "SAKE",
    [
      ...KIND_NAMES.SAKE,
      ...["junmai", "ginjo", "daiginjo", "honjozo", "nigori"],
      ...["namazake", "koshu", "nihonshu", "karakuchi", "amakuchi"],
    ],
  ],
  [
    "TEA",
    [
      ...KIND_NAMES.TEA,
      ...["thé vert", "thé noir", "thé blanc", "té verde", "té negro"],
      ...["té blanco", "tè verde", "tè nero", "tè bianco", "grüntee"],
      ...["schwarztee", "kräutertee", "früchtetee"],
      ...["oolong", "sencha", "matcha", "gyokuro", "puerh"],
      ...["pu-erh", "pu'er", "puer", "darjeeling", "assam", "ceylon"],
      ...["earl grey", "chai", "rooibos", "tisane", "genmaicha", "hojicha"],
      ...["tieguanyin", "longjing", "lapsang souchong", "yerba mate"],
      ...["yerba maté"],
    ],
  ],
  [
    "COFFEE",
    [
      ...KIND_NAMES.COFFEE,
      ...["espresso", "arabica", "robusta", "roast"],
      ...["single origin", "decaf", "geisha", "gesha"],
    ],
  ],
  [
    "BEER",
    [
      ...KIND_NAMES.BEER,
      ...["ale", "ales", "lager", "lagers", "ipa", "neipa"],
      ...["dipa", "tipa", "wcipa", "apa", "esb", "ris", "stout", "porter"],
      ...["pils", "pilsner", "pilsener", "helles", "hell", "bock", "maibock"],
      ...["doppelbock", "eisbock", "dunkel", "dunkelweizen", "schwarzbier"],
      ...[
        "weissbier",
        "weizenbier",
        "berliner weisse",
        "weizen",
        "weizenbock",
        "hefe",
        "hefeweizen",
      ],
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
      ...KIND_NAMES.SPIRIT,
      ...["whisky", "whiskey", "whiskies", "whiskeys"],
      ...["scotch", "bourbon", "rye", "single malt", "rum", "ron", "rhum"],
      ...["cachaça", "gin", "vodka", "tequila", "mezcal", "brandy", "cognac"],
      ...["armagnac", "calvados", "grappa", "pisco", "amaro"],
      ...["ginebra", "wodka", "aguardiente", "aguardente", "acquavite"],
      ...[
        "schnaps",
        "obstbrand",
        "obstler",
        "weinbrand",
        "branntwein",
        "eaux de vie",
        "apéritif",
        "aperitivo",
        "vermouth",
        "vermut",
      ],
      ...["absinthe", "baijiu", "shochu", "soju", "moonshine"],
      ...["eau de vie", "aquavit", "akvavit", "bitters"],
    ],
  ],
  [
    "WINE",
    [
      ...KIND_NAMES.WINE,
      ...["rouges", "tintos", "rossi", "rot", "rotwein", "rotweine"],
      ...["blanc", "blancs", "blancos", "bianco", "bianchi"],
      ...["branco", "brancos", "weißwein", "weißweine", "roséwein"],
      ...["mousseux", "spumante", "espumoso", "espumante", "frizzante"],
      ...["schaumwein", "bubbly", "süßwein", "dessertwein", "eiswein"],
      ...["schaumweine", "perlwein", "roséweine", "süßweine", "rosés"],
      ...["effervescent", "effervescents", "pétillant", "liquoreux"],
      ...["espumosos", "espumantes", "spumanti", "rosados", "rosati"],
      ...["passito"],
      ...["blanc de blancs", "blanc de noirs", "porto", "jerez"],
      ...["red", "white", "rosé", "sparkling", "bubbles"],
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
    [
      "RED",
      [
        ...["rouge", "rouges", "tinto", "tintos", "rosso", "rossi", "rot"],
        ...["rotwein", "rotweine"],
      ],
    ],
    [
      "WHITE",
      [
        ...["blanc", "blancs", "blanco", "blancos", "bianco", "bianchi"],
        ...["branco", "brancos", "weißwein", "weißweine", ...WEISS],
      ],
    ],
    [
      "ROSE",
      [
        ...["rosado", "rosados", "rosato", "rosati", "roséwein", "roséweine"],
        ...["rosés"],
      ],
    ],
    [
      "SPARKLING",
      [
        ...["champagne", "cava", "prosecco", "crémant", "franciacorta"],
        ...["sekt", "pét-nat", "bubbles", "bubbly", "spumante", "espumante"],
        ...["mousseux", "espumoso", "frizzante", "schaumwein"],
        ...["schaumweine", "perlwein", "effervescent", "effervescents"],
        ...["pétillant", "espumosos", "espumantes", "spumanti"],
        ...["blanc de blancs", "blanc de noirs"],
      ],
    ],
    [
      "DESSERT",
      [
        ...["sauternes", "tokaji", "icewine", "ice wine", "eiswein"],
        ...["vin doux", "vino dulce", "vino dolce", "vinho doce", "süßwein"],
        ...["dessertwein", "süßweine", "liquoreux", "passito"],
      ],
    ],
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
    ["WEISSBIER", [...WEISS, "weizen", "weizenbier"]],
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
      [
        "brandy",
        "cognac",
        "armagnac",
        "calvados",
        "grappa",
        "pisco",
        "weinbrand",
      ],
    ],
    ["RUM", ["rhum", "ron", "cachaça"]],
    [
      "LIQUEURS",
      [
        ...["liqueur", "likör", "liköre", "licor", "licores", "liquore"],
        ...["liquori", "kräuterlikör"],
      ],
    ],
    ["GIN", ["ginebra"]],
    ["VODKA", ["wodka"]],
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
      [
        ...["sencha", "matcha", "gyokuro", "genmaicha", "hojicha", "longjing"],
        ...["thé vert", "té verde", "tè verde", "chá verde", "grüner tee"],
        ...["grüntee"],
      ],
    ],
    [
      "black",
      [
        ...["darjeeling", "assam", "ceylon", "earl grey", "english breakfast"],
        ...["lapsang souchong", "thé noir", "té negro", "tè nero"],
        ...["chá preto", "schwarzer tee", "schwarztee"],
      ],
    ],
    ["oolong", ["tieguanyin"]],
    ["pu_erh", ["puerh", "pu'er", "puer", "pu-erh"]],
    ["herbal", ["tisane", "kräutertee"]],
    ["mate", ["yerba maté"]],
  ],
};

/**
 * Styles that say how a drink was kept or what colour it is, so any other one
 * in the same words is the style: a barrel-aged stout is a stout (R-439), a
 * white crémant is sparkling.
 */
export const YIELDS: ReadonlySet<string> = new Set([
  "WOOD_AGED_BEER",
  "RED",
  "WHITE",
  "ROSE",
]);

/** Whether `text` is only a wine's colour ("Rouge", "White"). */
export const isColour = (text: string): boolean =>
  ["red", "white", "rosé"].some((word) => plain(word) === plain(text)) ||
  (MEANS.WINE ?? []).some(
    ([style, words]) =>
      ["RED", "WHITE", "ROSE"].includes(style) &&
      words.some((word) => plain(word) === plain(text)),
  );
