/**
 * FR-8: an item that carries a photo takes the name its photo's label shows: the producer and the
 * product as printed, and the vintage when it is visible. Each entry below was read from the image
 * in `../photos/` (not from its file name or source page) and patches the generated item of the same
 * key; its attributes are made to agree with the label (a Graves is a white blend, a Norton Reserva
 * is a Malbec). Real, publicly sold products are fine here.
 *
 * `legible: false` is a photo whose label cannot be read (a glass, a shelf, an unmarked tin): the
 * item keeps a plain name with no brand, so the picture contradicts nothing.
 *
 * Two photos of one product attach to the same item (`ATTRIBUTION.json`), so no two items share
 * a name; `x_s001.jpg` (Hendrick's) attaches to demo's own Hendrick's Gin.
 */

export type Label = {
  readonly legible: boolean;
  readonly name: string;
  /** "" when the label shows no producer. */
  readonly brand: string;
  readonly country?: string;
  /** Merged over the generated attributes; `undefined` removes one. */
  readonly attrs?: Readonly<Record<string, unknown>>;
};

const wine = (
  name: string,
  brand: string,
  country: string,
  style: string,
  variety: string | undefined,
  region: string | undefined,
  vintage: number | null,
): Label => ({
  legible: true,
  name,
  brand,
  country,
  attrs: {
    style,
    variety,
    region,
    vintage: vintage === null ? null : `${vintage}-01-01`,
  },
});

const beer = (
  name: string,
  brand: string,
  country: string,
  style: string,
  abv?: number,
): Label => ({
  legible: true,
  name,
  brand,
  country,
  attrs: {
    style,
    ...(abv === undefined ? {} : { alcoholContentPercentage: abv }),
  },
});

const spirit = (
  name: string,
  brand: string,
  country: string,
  spiritType: string,
  abv: number,
): Label => ({
  legible: true,
  name,
  brand,
  country,
  attrs: { spiritType, alcoholContentPercentage: abv },
});

const coffee = (name: string, brand: string, roastLevel: string): Label => ({
  legible: true,
  name,
  brand,
  attrs: { roastLevel },
});

const plain = (
  name: string,
  attrs?: Readonly<Record<string, unknown>>,
  country?: string,
): Label => ({
  legible: false,
  name,
  brand: "",
  ...(country === undefined ? {} : { country }),
  ...(attrs === undefined ? {} : { attrs }),
});

export const LABELLED: Readonly<Record<string, Label>> = {
  // Wine
  x_w000: wine(
    "Château Magneau Graves",
    "Château Magneau",
    "FRANCE",
    "WHITE",
    "BLEND",
    "Graves",
    2011,
  ),
  x_w004: wine(
    "Norton Reserva Malbec",
    "Bodega Norton",
    "ARGENTINA",
    "RED",
    "MALBEC",
    "Mendoza",
    2006,
  ),
  x_w006: wine(
    "Grão Vasco Dão",
    "Grão Vasco",
    "PORTUGAL",
    "RED",
    "RED_BLEND",
    "Dão",
    2010,
  ),
  x_w008: wine(
    "Zlatan Otok Zlatan Crljenak",
    "Zlatan Otok",
    "CROATIA",
    "RED",
    "ZINFANDEL",
    "Dalmatia",
    2013,
  ),
  x_w012: wine(
    "Clos Floridène Graves",
    "Clos Floridène",
    "FRANCE",
    "WHITE",
    "BLEND",
    "Graves",
    2011,
  ),
  x_w014: wine(
    "Viña Don Francisco Grand Coupage",
    "Viña Don Francisco",
    "CHILE",
    "WHITE",
    "BLEND",
    "Valle del Itata",
    1996,
  ),
  x_w018: wine(
    "Château Les Arromans Entre-Deux-Mers",
    "Château Les Arromans",
    "FRANCE",
    "WHITE",
    "BLEND",
    "Entre-Deux-Mers",
    2011,
  ),
  x_w022: wine(
    "California Square Paso Robles Red Blend",
    "California Square",
    "UNITED_STATES",
    "RED",
    "RED_BLEND",
    "Paso Robles",
    2012,
  ),
  x_w026: {
    ...wine(
      "Argentinian Trio",
      "",
      "ARGENTINA",
      "WHITE",
      "BLEND",
      undefined,
      2009,
    ),
    legible: false,
  },
  x_w028: wine(
    "Enebral Tinta de Toro",
    "Enebral",
    "SPAIN",
    "RED",
    "TEMPRANILLO",
    "Toro",
    2009,
  ),
  x_w030: wine(
    "Woodward Canyon Dry White Riesling",
    "Woodward Canyon",
    "UNITED_STATES",
    "WHITE",
    "RIESLING",
    undefined,
    2006,
  ),
  x_w032: wine(
    "Wild Thing! Zinfandel",
    "",
    "UNITED_STATES",
    "RED",
    "ZINFANDEL",
    undefined,
    null,
  ),
  x_w034: wine(
    "Barefoot White Zinfandel",
    "Barefoot",
    "UNITED_STATES",
    "ROSE",
    "ZINFANDEL",
    undefined,
    null,
  ),
  x_w038: wine(
    "Tom Thomson White Canoe",
    "",
    "CANADA",
    "WHITE",
    "BLEND",
    undefined,
    2018,
  ),
  x_w040: wine(
    "Château Carbonnieux Pessac-Léognan Blanc",
    "Château Carbonnieux",
    "FRANCE",
    "WHITE",
    "BLEND",
    "Pessac-Léognan",
    2009,
  ),
  x_w042: plain(
    "Red Table Wine",
    { style: "RED", variety: "RED_BLEND", region: undefined, vintage: null },
    "UNITED_STATES",
  ),
  x_w044: wine(
    "Kantina Kokomani Shesh i Zi",
    "Kantina Kokomani",
    "ALBANIA",
    "RED",
    undefined,
    undefined,
    2009,
  ),
  x_w048: plain(
    "House Red",
    { style: "RED", variety: "RED_BLEND", region: undefined, vintage: null },
    "UNITED_STATES",
  ),
  x_w050: wine(
    "Popov Sauvignon Blanc",
    "Popov",
    "NORTH_MACEDONIA",
    "WHITE",
    "SAUVIGNON_BLANC",
    "Tikveš",
    null,
  ),
  x_w054: wine(
    "Barons de Rothschild Sélection Prestige Blanc",
    "Barons de Rothschild",
    "FRANCE",
    "WHITE",
    "BLEND",
    "Bordeaux",
    2011,
  ),

  // Beer
  x_b001: beer(
    "Rock Leopard Step Up Stout",
    "Rock Leopard",
    "UNITED_KINGDOM",
    "STOUT",
  ),
  x_b003: beer("ÆRØ India Pale Ale", "ÆRØ", "DENMARK", "INDIA_PALE_ALE"),
  x_b005: beer(
    "Rothaus Hefe Weizen Zäpfle",
    "Badische Staatsbrauerei Rothaus",
    "GERMANY",
    "HEFEWEIZEN",
    5.4,
  ),
  x_b007: beer("La Cambre IPA", "La Cambre", "BELGIUM", "INDIA_PALE_ALE"),
  x_b009: beer("Nevel Minne", "Nevel", "NETHERLANDS", "WILD_BEER"),
  x_b011: beer(
    "Liefmans Vondel",
    "Liefmans Breweries",
    "BELGIUM",
    "BROWN_ALE",
    8.5,
  ),
  x_b013: beer("Blanche de Namur", "", "BELGIUM", "WITBIER", 4.5),
  x_b015: plain("Draught Pils", { style: "PILSENER_PILSNER_PILS" }, "GERMANY"),
  x_b017: beer(
    "Neuweiler Cream Ale",
    "Louis F. Neuweiler's Sons",
    "UNITED_STATES",
    "CREAM_ALE",
  ),
  x_b019: plain("Wheat Beer on Draught", { style: "HEFEWEIZEN" }, "GERMANY"),
  x_b023: plain("Draught Stout", { style: "STOUT" }, "IRELAND"),
  x_b025: beer("Petrus Oud Bruin", "Petrus", "BELGIUM", "OUD_BRUIN"),
  x_b029: beer(
    "Camden Town Pale Ale",
    "Camden Town Brewery",
    "UNITED_KINGDOM",
    "PALE_ALE",
  ),
  x_b031: beer(
    "Coopers Best Extra Stout",
    "Coopers Brewery",
    "AUSTRALIA",
    "STOUT",
    6.3,
  ),
  x_b035: beer("Wunderbraeu Helles", "Wunderbraeu", "GERMANY", "HELLES"),
  x_b041: beer("Bellegems Bruin", "", "BELGIUM", "OUD_BRUIN"),
  x_b045: beer("Rodenbach", "Rodenbach", "BELGIUM", "FLANDERS_RED_ALE", 5.2),
  x_b047: beer("Głoger Wilczy Dół", "Głoger", "POLAND", "PALE_ALE"),
  x_b049: plain("Nitro Stout", { style: "STOUT" }, "IRELAND"),
  x_b051: beer(
    "Boon Oude Geuze Mariage Parfait",
    "Boon",
    "BELGIUM",
    "GEUZE",
    8,
  ),
  x_b057: beer("Arcobräu Schloss Hell", "Arcobräu", "GERMANY", "HELLES"),
  x_b059: beer(
    "Vogelsberger Naturbursche Helles",
    "Vogelsberger",
    "GERMANY",
    "HELLES",
  ),

  // Coffee
  x_c001: coffee("Victor Allen's Morning Blend", "Victor Allen's", "LIGHT"),
  x_c003: plain("Dark Roast Espresso Blend", { roastLevel: "DARK" }),
  x_c007: coffee("Panera Bread Light Roast", "Panera Bread", "LIGHT"),
  x_c009: coffee("Gold Emblem French Vanilla", "Gold Emblem", "LIGHT"),
  x_c011: coffee("La Colombe Corsica", "La Colombe Coffee Roasters", "DARK"),
  x_c013: coffee("Peet's Holiday Blend", "Peet's Coffee", "DARK"),

  // Sake
  x_k000: plain("Tokubetsu Honjozo"),
  x_k002: {
    legible: true,
    name: "梵 超吟",
    brand: "梵",
    attrs: { category: "ginjo", region: undefined, polishGrade: undefined },
  },

  // Spirits
  x_s003: spirit(
    "Ron Zacapa Centenario XO",
    "Ron Zacapa",
    "GUATEMALA",
    "RUM",
    40,
  ),
  x_s005: spirit(
    "Captain Morgan Original Rum",
    "Captain Morgan",
    "JAMAICA",
    "RUM",
    35,
  ),
  x_s007: spirit(
    "Corralejo Reposado",
    "Tequila Corralejo",
    "MEXICO",
    "TEQUILA",
    38,
  ),
  x_s009: plain("Dark Rum", { spiritType: "RUM" }),
  x_s013: spirit(
    "Corralejo Blanco",
    "Tequila Corralejo",
    "MEXICO",
    "TEQUILA",
    38,
  ),
  x_s017: {
    ...spirit("Old Bourbon Whiskey", "", "UNITED_STATES", "BOURBON", 50),
    legible: false,
  },
  x_s019: plain("Mezcal Joven", { spiritType: "MEZCAL" }, "MEXICO"),
  x_s021: spirit(
    "Amaro Lucano",
    "Pasquale Vena & Figli",
    "ITALY",
    "AMARO_APERITIF_VERMOUTH",
    28,
  ),
  x_s023: plain("Kentucky Bourbon", { spiritType: "BOURBON" }, "UNITED_STATES"),
  x_s025: spirit(
    "The Scotch Malt Whisky Society Cask No. 37.31",
    "The Scotch Malt Whisky Society",
    "SCOTLAND",
    "SCOTCH",
    55,
  ),
  x_s027: spirit(
    "Kasser's 51 American Whiskey",
    "Kasser Distillers Products Corp.",
    "UNITED_STATES",
    "WHISKEY",
    43,
  ),
  x_s029: spirit(
    "Chattanooga Whiskey 1816 Reserve",
    "Chattanooga Whiskey Co.",
    "UNITED_STATES",
    "WHISKEY",
    45,
  ),

  // Tea: the tins show no maker.
  x_t004: plain("Rolled Oolong Pearls"),
  x_t008: plain("Dark Roast Oolong"),
};
