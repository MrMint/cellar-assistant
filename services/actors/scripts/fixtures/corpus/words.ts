/**
 * Word pools the `scale` corpus draws its names and notes from. Every name here is invented
 * (boards-cast plan, L1 and L2): producers, places, people and notes are made up in the style of
 * `../../demo-seed-data.ts`, and no string comes from anyone's real collection.
 *
 * Enum-valued attributes use only values `demo-seed-data.ts` already sends, so every item this
 * corpus makes passes the same validation demo's do.
 */

export const WINE_HOUSES = [
  "Domaine",
  "Château",
  "Bodega",
  "Weingut",
  "Tenuta",
  "Quinta",
  "Clos",
  "Cave",
] as const;

export const SURNAMES = [
  "Varenne",
  "Maucourt",
  "Delorme",
  "Ferrandière",
  "Albrecht-Steiner",
  "Ostavel",
  "Bellacqua",
  "Rocamora",
  "Quillan",
  "Tessaro",
  "Valdefrío",
  "Lindenhof",
  "Marchetti-Orsoni",
  "Brévannes",
  "Castellort",
  "Oyarzún",
  "Hallowell",
  "Kesselring",
  "Pradelle",
  "Sorrentaz",
] as const;

export const WINE_CUVEES = [
  "Les Pierres Hautes",
  "Vieilles Vignes",
  "Cuvée Silène",
  "Riserva del Fondatore",
  "Hangkante",
  "Alto de la Cruz",
  "Old Vine",
  "Reserva Familiar",
  "Terrasses du Midi",
  "Ladera Norte",
  "Vieilles Vignes Cuvée Réservée Lieu-dit Les Grandes Côtes Élevé en Fût de Chêne",
] as const;

/** [style, variety, region, country] — the combinations demo-seed-data already sends. */
export const WINE_KINDS = [
  ["RED", "ZINFANDEL", "Sonoma County", "UNITED_STATES"],
  ["RED", "MOURVEDRE_MONASTRELL", "Jumilla", "SPAIN"],
  ["RED", "NEBBIOLO", "Langhe", "ITALY"],
  ["WHITE", "SAUVIGNON_BLANC", "Touraine", "FRANCE"],
  ["WHITE", "RIESLING", "Rheingau", "GERMANY"],
  ["RED", "MALBEC", "Uco Valley", "ARGENTINA"],
  ["SPARKLING", "CHAMPAGNE", "Champagne", "FRANCE"],
  ["RED", "TEMPRANILLO", "Ribera del Duero", "SPAIN"],
  ["DESSERT", "SEMILLON", "Barsac", "FRANCE"],
  ["RED", "RED_BLEND", "Bekaa Valley", "LEBANON"],
  ["RED", "BARBERA", "Monferrato", "ITALY"],
  ["WHITE", "BLEND", "Rioja", "SPAIN"],
  ["WHITE", "SAUVIGNON_BLANC", "Awatere Valley", "NEW_ZEALAND"],
] as const;

export const BREWERY_ADJ = [
  "Copper",
  "Hollow",
  "Northbound",
  "Driftless",
  "Lantern",
  "Ironweed",
  "Quiet",
  "Saltmarsh",
  "Ridgeback",
  "Burnt Orchard",
  "Little Otter",
  "Tall Pines",
] as const;

export const BREWERY_NOUN = [
  "Kettle",
  "Barn",
  "Ferry",
  "Foundry",
  "Lockworks",
  "Meadow",
  "Signal",
] as const;

export const BEER_NAMES = [
  "Morning Fog",
  "Second Shift",
  "Tin Roof",
  "Slow Ferry",
  "Half Moon",
  "Paper Kite",
  "Low Tide",
  "Brass Lantern",
  "Ember Field",
  "Night Swim",
  "Cold Frame",
  "Long Walk Home",
  "Pocket Change",
  "Wild Plum",
  "Saint Ostavel's Abbey-Style Quadrupel Aged Eighteen Months in Tawny Port Barrels",
] as const;

/** [style, abv, ibu, country] */
export const BEER_KINDS = [
  ["INDIA_PALE_ALE", 6.8, 65, "UNITED_STATES"],
  ["HEFEWEIZEN", 5.3, 14, "GERMANY"],
  ["CREAM_ALE", 4.9, 18, "UNITED_STATES"],
  ["STOUT", 8.5, 55, "UNITED_STATES"],
  ["SAISON", 6.4, 28, "BELGIUM"],
  ["PILSENER_PILSNER_PILS", 4.8, 38, "CZECH_REPUBLIC"],
  ["FLANDERS_RED_ALE", 6.2, 14, "BELGIUM"],
  ["PALE_ALE", 5.6, 40, "UNITED_STATES"],
  ["DOPPELBOCK", 7.4, 22, "GERMANY"],
  ["WITBIER", 5.1, 12, "BELGIUM"],
  ["GEUZE", 5.8, 9, "BELGIUM"],
  ["HELLES", 5, 19, "GERMANY"],
  ["BLONDE_ALE", 7.9, 30, "BELGIUM"],
  ["STOUT", 4.3, 42, "IRELAND"],
] as const;

export const DISTILLERIES = [
  "Glen Ostavel",
  "Harrowgate",
  "Pinebluff",
  "Casa Ferrandière",
  "Old Lockworks",
  "Kesselring & Daughters Craft Distilling Company of the Upper Driftless",
  "Saltmarsh",
  "Bellacqua",
  "Black Heron",
  "Varenne Frères",
] as const;

/** [spiritType, abv, country, label] */
export const SPIRIT_KINDS = [
  ["SCOTCH", 46, "SCOTLAND", "Single Malt"],
  ["BOURBON", 50, "UNITED_STATES", "Straight Bourbon"],
  ["GIN", 42, "SCOTLAND", "Dry Gin"],
  ["MEZCAL", 45, "MEXICO", "Mezcal Artesanal"],
  ["AMARO_APERITIF_VERMOUTH", 23, "ITALY", "Amaro"],
  ["RUM", 43, "BARBADOS", "Aged Rum"],
  ["TEQUILA", 40, "MEXICO", "Blanco"],
  ["WHISKEY", 48, "IRELAND", "Single Pot Still"],
  ["WHISKEY", 50, "UNITED_STATES", "Straight Rye"],
] as const;

export const SPIRIT_FINISHES = [
  "",
  "Sherry Cask",
  "Port Finish",
  "Cask Strength",
  "Small Batch",
  "Bottled in Bond",
  "Double Oak, Finished in Toasted French Oak and First-Fill Oloroso Butts",
] as const;

export const ROASTERS = [
  "Lantern Coffee Roasters",
  "Slow Ferry Coffee",
  "Ostavel & Sons Roasting Co.",
  "Morning Signal",
  "Paper Kite Coffee",
] as const;

/** [country, region, cultivar, process, roast] */
export const COFFEE_KINDS = [
  ["ETHIOPIA", "Guji Hambela", "YIRGACHEFFE", "WASHED", "LIGHT"],
  ["COLOMBIA", "Nariño", "GEISHA", "WASHED", "LIGHT"],
  ["INDONESIA", "Aceh", "SUMATRA", "WET_HULLED", "DARK"],
  ["KENYA", "Kirinyaga", "SL28", "WASHED", "LIGHT"],
  ["GUATEMALA", "Acatenango", "BOURBON", "WASHED", "MEDIUM"],
] as const;

export const FARMS = [
  "Finca La Ladera",
  "Small Holders Lot",
  "Hilltop Cooperative",
  "Finca El Mirador",
  "Washing Station 7",
] as const;

export const SAKE_BREWERIES = [
  "Kurayama Shuzo",
  "Mizuhara Brewing",
  "Tsukinoya Sake Co.",
  "Hoshizora Shuzo",
] as const;

/** [category, rice, polish, region, sakeType, label] */
export const SAKE_KINDS = [
  [
    "junmai_daiginjo",
    "yamadanishiki",
    40,
    "Hyogo",
    "fruity",
    "Junmai Daiginjo",
  ],
  ["ginjo", "gohyakumangoku", 55, "Niigata", "dry", "Ginjo"],
  [
    "tokubetsu_honjozo",
    "gohyakumangoku",
    60,
    "Akita",
    "light",
    "Tokubetsu Honjozo",
  ],
  ["namazake", "gohyakumangoku", 70, "Fukushima", "rich", "Nama Genshu"],
] as const;

export const TEA_SHOPS = [
  "Quiet Leaf Tea Co.",
  "Paper Lantern Teas",
  "Hillside Tea Traders",
] as const;

/** [category, country, region, name] */
export const TEA_KINDS = [
  ["green", "CHINA", "Anhui", "Mountain Mist Green"],
  ["black", "INDIA", "Assam", "Second Flush Estate Black"],
  ["oolong", "CHINA", "Fujian", "Roasted Rock Oolong"],
  ["green", "JAPAN", "Shizuoka", "Shaded Gyokuro"],
  ["pu_erh", "CHINA", "Yunnan", "Aged Raw Pu-erh Brick"],
] as const;

/* Places */

/** [locality, region, postcode, lat, lng] — a grid of distinct points is laid out from each. */
export const CITIES = [
  ["Madison", "WI", "53703", 43.04, -89.46],
  ["Milwaukee", "WI", "53202", 43.02, -87.95],
  ["Chicago", "IL", "60622", 41.88, -87.72],
  ["Minneapolis", "MN", "55401", 44.96, -93.3],
] as const;

export const PLACE_KINDS = [
  ["Tap House", ["beer_bar"]],
  ["Brewing", ["brewery", "taproom"]],
  ["Cocktail Room", ["cocktail_bar"]],
  ["Coffee", ["coffee_shop"]],
  ["Izakaya", ["izakaya", "sake_bar"]],
  ["Bottle Shop", ["liquor_store", "wine_shop"]],
] as const;

export const PLACE_STEMS = [
  "Copperline",
  "Blue Heron",
  "Northside",
  "Lantern",
  "Driftwood",
  "Old Mill",
  "Juniper",
  "Foxglove",
  "Ironweed",
  "Lakeshore",
  "Tin Cup",
  "Wren",
  "Two Rivers",
  "Mossbank",
  "Sundial",
  "Fernway",
  "Kestrel",
  "Hawthorn",
  "Saltbox",
  "Bramble",
  "Cedar Alley",
  "Quarry",
  "Larkspur",
  "Halfway",
  "Meridian",
  "Pinwheel",
  "Teasel",
  "Cobble",
  "Windrow",
  "Otterbrook",
] as const;

export const STREETS = [
  "Main St",
  "Willow Ave",
  "Mill Rd",
  "Lake St",
  "Harbor Way",
  "Oak Pl",
  "Elm St",
  "Station Rd",
] as const;

export const PLACE_BLURBS = [
  "Small room, long list, friendly staff.",
  "Busy on weekends; go early for a seat at the bar.",
  "A patio in summer and a fireplace in winter.",
  "Rotating taps and a short food menu.",
  "Quiet weekday afternoons, good for a slow glass.",
] as const;

/* Notes */

export const SHORT_NOTES = [
  "Better than last time.",
  "Would buy again.",
  "A bit flat tonight.",
  "Opened for a friend's birthday.",
  "Needs another year.",
  "Lovely with dinner.",
  "Too sweet for me.",
  "Bright, clean, gone fast.",
  "Shared on the porch.",
  "Not my style, but well made.",
] as const;

const LONG_SENTENCES = [
  "Poured a little too cold at first, so the first glass was tight and mostly acid, but it opened up beautifully over an hour.",
  "There is a savoury edge under the fruit that I did not expect, something like dried herbs and warm stone after rain.",
  "We drank it with roast chicken and a sharp cheddar and it held its own against both without getting lost.",
  "The finish goes on for a long time and leaves a faint bitterness that makes you want the next sip.",
  "I bought two of these on a whim at the shop and I am glad I kept one back to see how it changes.",
  "Compared with the last bottle from the same producer this one is rounder and less angular, which I prefer.",
  "On the second day it had faded a little, so this is one to finish the night you open it.",
  "Worth the price, though only just; I would pick it again for a dinner rather than for an ordinary weeknight.",
] as const;

/** A long note: four to six sentences from the pool, in a stable order for `n`. */
export const longNote = (n: number): string => {
  const count = 4 + (n % 3);
  const out: string[] = [];
  for (let i = 0; i < count; i++)
    out.push(LONG_SENTENCES[(n + i * 3) % LONG_SENTENCES.length] ?? "");
  return out.join(" ");
};

/* People (L19): one who asks to be friends with `me`, one `me` has asked. */

export const EXTRA_USERS = [
  { key: "lena", email: "lena.okafor@demo.test", name: "Lena Okafor" },
  { key: "theo", email: "theo.lindqvist@demo.test", name: "Theo Lindqvist" },
] as const;
