/**
 * Word pools the `scale` corpus draws its names and notes from. Every name here is invented
 * (boards-cast plan, L1 and L2): producers, places, people and notes are made up in the style of
 * `../../demo-seed-data.ts`, and no string comes from anyone's real collection. The exceptions are
 * the items whose photo shows a real label (`labelled.ts`, FR-8) and the real streets places sit on.
 *
 * FR-10: a name reads like a real one. Each producer, cuvée and label is in the language of the
 * country it comes from, so no name mixes languages; places are written out by hand, not crossed
 * from two lists.
 *
 * Enum-valued attributes use only values the database vocabulary holds (`wine_variety`,
 * `beer_style`, `spirit_type`, `country`), as `demo-seed-data.ts` does.
 */

/* Wine */

export type WineLang =
  | "fr"
  | "champagne"
  | "es"
  | "ar"
  | "it"
  | "de"
  | "en"
  | "lb";

/** Per language: producer forms (`{}` is the family name), family names, cuvées. */
export const WINE_LANGS: Record<
  WineLang,
  {
    readonly houses: readonly string[];
    readonly names: readonly string[];
    readonly cuvees: readonly string[];
  }
> = {
  fr: {
    houses: ["Domaine {}", "Château {}", "Clos {}"],
    names: [
      "Varenne",
      "Maucourt",
      "Delorme",
      "Ferrandière",
      "Brévannes",
      "Pradelle",
      "Castellort",
    ],
    cuvees: [
      "Les Pierres Hautes",
      "Vieilles Vignes",
      "Cuvée Silène",
      "Terrasses du Midi",
      "Les Grandes Côtes",
      "Clos des Merles",
      "Coteau des Fées",
    ],
  },
  champagne: {
    houses: ["Champagne {}", "{} & Fils"],
    names: ["Delorme", "Maucourt", "Brévannes", "Varenne"],
    cuvees: ["Brut Réserve", "Blanc de Blancs", "Extra Brut", "Cuvée Prestige"],
  },
  es: {
    houses: ["Bodegas {}", "Viñedos {}"],
    names: ["Rocamora", "Valdefrío", "Oyarzún", "Arrieta", "Montalbán"],
    cuvees: [
      "Alto de la Cruz",
      "Reserva Familiar",
      "Ladera Norte",
      "Viñas Viejas",
      "Finca El Cerro",
    ],
  },
  ar: {
    houses: ["Bodega {}", "Finca {}"],
    names: ["Rocamora", "Valdefrío", "Arrieta", "Montalbán"],
    cuvees: ["Alto de la Cruz", "Reserva", "Ladera Norte", "Gran Malbec"],
  },
  it: {
    houses: ["Tenuta {}", "Cascina {}"],
    names: ["Bellacqua", "Tessaro", "Marchetti-Orsoni", "Ravizza"],
    cuvees: [
      "Riserva del Fondatore",
      "Vigna Alta",
      "Bricco Rosso",
      "Sorì del Mulino",
    ],
  },
  de: {
    houses: ["Weingut {}"],
    names: ["Albrecht-Steiner", "Lindenhof", "Kesselring", "Brückner"],
    cuvees: ["Hangkante", "Alte Reben", "Schieferterrasse", "Kabinett trocken"],
  },
  en: {
    houses: ["{} Cellars", "{} Vineyards", "{} Estate"],
    names: ["Hallowell", "Quillan", "Ashby", "Thornbury", "Merriweather"],
    cuvees: ["Old Vine", "Reserve", "Hillside", "Estate Grown", "Gravel Bench"],
  },
  lb: {
    houses: ["Château {}"],
    names: ["Kfardane", "Qanafar"],
    cuvees: ["Rouge", "Cuvée des Cèdres", "Grand Vin"],
  },
};

/** The one deliberately long name (a French wine), for truncation (L2 long tails). */
export const LONG_CUVEE =
  "Vieilles Vignes Cuvée Réservée Lieu-dit Les Grandes Côtes Élevé en Fût de Chêne";

/** [style, variety, region, country, language] — the combinations demo-seed-data already sends. */
export const WINE_KINDS = [
  ["RED", "ZINFANDEL", "Sonoma County", "UNITED_STATES", "en"],
  ["RED", "MOURVEDRE_MONASTRELL", "Jumilla", "SPAIN", "es"],
  ["RED", "NEBBIOLO", "Langhe", "ITALY", "it"],
  ["WHITE", "SAUVIGNON_BLANC", "Touraine", "FRANCE", "fr"],
  ["WHITE", "RIESLING", "Rheingau", "GERMANY", "de"],
  ["RED", "MALBEC", "Uco Valley", "ARGENTINA", "ar"],
  ["SPARKLING", "CHAMPAGNE", "Champagne", "FRANCE", "champagne"],
  ["RED", "TEMPRANILLO", "Ribera del Duero", "SPAIN", "es"],
  ["DESSERT", "SEMILLON", "Barsac", "FRANCE", "fr"],
  ["RED", "RED_BLEND", "Bekaa Valley", "LEBANON", "lb"],
  ["RED", "BARBERA", "Monferrato", "ITALY", "it"],
  ["WHITE", "BLEND", "Rioja", "SPAIN", "es"],
  ["WHITE", "SAUVIGNON_BLANC", "Awatere Valley", "NEW_ZEALAND", "en"],
] as const satisfies readonly (readonly [
  string,
  string,
  string,
  string,
  WineLang,
])[];

/* Beer: American craft breweries, brewing American and European styles. */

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
  "Porch Light",
  "Snow Day",
  "Rust Belt",
  "Back Forty",
  "Dog Days",
  "Lake Effect",
  "Hay Loft",
  "Cut Bank",
  "Old Glory",
  "Fair Weather",
  "Sleeper Car",
  "Corn Moon",
  "Fence Line",
  "Grain Elevator",
  "Quiet Hours",
  "Kingfisher",
] as const;

/** [style, abv, ibu, the word on the can] */
export const BEER_KINDS = [
  ["INDIA_PALE_ALE", 6.8, 65, "IPA"],
  ["HEFEWEIZEN", 5.3, 14, "Hefeweizen"],
  ["CREAM_ALE", 4.9, 18, "Cream Ale"],
  ["STOUT", 8.5, 55, "Imperial Stout"],
  ["SAISON", 6.4, 28, "Saison"],
  ["PILSENER_PILSNER_PILS", 4.8, 38, "Pils"],
  ["FLANDERS_RED_ALE", 6.2, 14, "Flanders Red"],
  ["PALE_ALE", 5.6, 40, "Pale Ale"],
  ["DOPPELBOCK", 7.4, 22, "Doppelbock"],
  ["WITBIER", 5.1, 12, "Wit"],
  ["WILD_BEER", 5.8, 9, "Wild Ale"],
  ["HELLES", 5, 19, "Helles"],
  ["BLONDE_ALE", 7.9, 30, "Belgian Blonde"],
  ["STOUT", 4.3, 42, "Dry Stout"],
] as const;

/* Spirits: each distillery makes what its country makes. */

/** The one deliberately long brand (an American distillery), for truncation (L2 long tails). */
export const LONG_DISTILLERY =
  "Kesselring & Daughters Craft Distilling Company of the Upper Driftless";

/** [spiritType, abv, country, label, distilleries, finishes, aged] */
export const SPIRIT_KINDS = [
  [
    "SCOTCH",
    46,
    "SCOTLAND",
    "Single Malt",
    ["Glen Ostavel", "Inverlochan", "Ardcraig"],
    ["", "Sherry Cask", "Port Finish", "Cask Strength"],
    true,
  ],
  [
    "BOURBON",
    50,
    "UNITED_STATES",
    "Straight Bourbon",
    ["Pinebluff", "Old Lockworks", "Black Heron"],
    ["", "Small Batch", "Bottled in Bond", "Single Barrel"],
    true,
  ],
  [
    "GIN",
    42,
    "SCOTLAND",
    "Dry Gin",
    ["Harrowgate", "Saltmarsh"],
    ["", "Navy Strength"],
    false,
  ],
  [
    "MEZCAL",
    45,
    "MEXICO",
    "Mezcal Artesanal",
    ["Tres Cerros", "Casa Valdefrío"],
    ["Espadín", "Tobalá", "Ensamble"],
    false,
  ],
  [
    "AMARO_APERITIF_VERMOUTH",
    23,
    "ITALY",
    "Amaro",
    ["Bellacqua", "Fratelli Tessaro"],
    ["", "Riserva"],
    false,
  ],
  [
    "RUM",
    43,
    "BARBADOS",
    "Aged Rum",
    ["Codrington Hill", "Saltmarsh Bay"],
    ["", "Cask Strength"],
    true,
  ],
  [
    "TEQUILA",
    40,
    "MEXICO",
    "Tequila",
    ["Tres Cerros", "Casa Valdefrío"],
    ["Blanco", "Reposado", "Añejo"],
    false,
  ],
  [
    "WHISKEY",
    48,
    "IRELAND",
    "Single Pot Still",
    ["Kilbrannon", "Ballycroft"],
    ["", "Sherry Cask"],
    true,
  ],
  [
    "WHISKEY",
    50,
    "UNITED_STATES",
    "Straight Rye",
    ["Pinebluff", "Black Heron"],
    ["", "Bottled in Bond"],
    true,
  ],
] as const;

/* Coffee, sake, tea */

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
  "Mizuhara Shuzo",
  "Tsukinoya Shuzo",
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

/** Romanised Japanese, so a sake's name stays in one language. */
export const SAKE_NAMES = [
  "Hoshi no Shizuku",
  "Yukidoke",
  "Hatsuhi",
  "Kawaishi",
  "Aki no Tsuki",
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

/** A place's kind: its categories (`@cellar-assistant/contracts` place-categories) and what is drunk there. */
export const PLACE_KINDS = {
  pub: { categories: ["pub"], drinks: ["BEER", "SPIRIT"] },
  beer_bar: { categories: ["beer_bar"], drinks: ["BEER"] },
  brewery: { categories: ["brewery", "taproom"], drinks: ["BEER"] },
  beer_garden: { categories: ["beer_garden"], drinks: ["BEER"] },
  gastropub: { categories: ["gastropub"], drinks: ["BEER", "WINE"] },
  cocktail: { categories: ["cocktail_bar"], drinks: ["SPIRIT", "WINE"] },
  whiskey: { categories: ["whiskey_bar"], drinks: ["SPIRIT"] },
  distillery: { categories: ["distillery"], drinks: ["SPIRIT"] },
  wine_bar: { categories: ["wine_bar"], drinks: ["WINE"] },
  restaurant: { categories: ["restaurant"], drinks: ["WINE", "BEER"] },
  bottle: {
    categories: ["liquor_store", "wine_shop"],
    drinks: ["WINE", "SPIRIT"],
  },
  coffee: { categories: ["coffee_shop"], drinks: ["COFFEE", "TEA"] },
  roaster: {
    categories: ["coffee_shop", "coffee_roastery"],
    drinks: ["COFFEE"],
  },
  tea: { categories: ["tea_house"], drinks: ["TEA"] },
  izakaya: { categories: ["izakaya", "sake_bar"], drinks: ["SAKE", "BEER"] },
} as const;

export type PlaceKind = keyof typeof PLACE_KINDS;

/**
 * A real street, as a straight segment: [name, postcode, first number, lat, lng, last number,
 * lat, lng]. A place's number and pin are read off the same point along it, so the address and
 * the pin agree (W-10).
 */
export type Street = readonly [
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** [locality, region, phone area code, streets, places as [name, kind]] */
export const CITIES: readonly (readonly [
  string,
  string,
  string,
  readonly Street[],
  readonly (readonly [string, PlaceKind])[],
])[] = [
  [
    "Madison",
    "WI",
    "608",
    [
      ["Williamson St", "53703", 600, 43.079, -89.3775, 1300, 43.087, -89.362],
      ["Atwood Ave", "53704", 1900, 43.0918, -89.3545, 2700, 43.0965, -89.341],
      ["State St", "53703", 100, 43.0748, -89.387, 600, 43.0748, -89.396],
      ["Monroe St", "53711", 1800, 43.0665, -89.412, 2700, 43.0597, -89.4245],
      ["E Johnson St", "53703", 300, 43.079, -89.3815, 900, 43.0855, -89.3715],
    ],
    [
      ["Badger Lantern Pub", "pub"],
      ["Old Sauk Taphouse", "beer_bar"],
      ["Yahara River Brewing", "brewery"],
      ["Monona Bay Brewing Co.", "brewery"],
      ["The Gilded Lily", "cocktail"],
      ["Lucky Penny Lounge", "cocktail"],
      ["Vin Rouge", "wine_bar"],
      ["Corkscrew & Cleaver", "restaurant"],
      ["Atwood Supper Club", "restaurant"],
      ["Little Sprout Coffee", "coffee"],
      ["Bean There Café", "coffee"],
      ["Ironhorse Roasters", "roaster"],
      ["Third Wave Bakehouse", "coffee"],
      ["Tanuki", "izakaya"],
      ["Pearl Street Teahouse", "tea"],
      ["Willy Street Wine & Spirits", "bottle"],
      ["Capitol Square Liquors", "bottle"],
      ["The Driftless Dram", "whiskey"],
      ["Spruce & Thistle", "gastropub"],
      ["Mendota Beer Garden", "beer_garden"],
      ["Union Corners Tavern", "pub"],
      ["Fox & Fiddle", "pub"],
      ["Cardinal Bar & Grill", "pub"],
      ["Brickyard Distilling", "distillery"],
      ["Two Lakes Taproom", "beer_bar"],
      ["Saint Agnes Cocktail Club", "cocktail"],
      ["Lindenwood Bistro", "restaurant"],
      ["Hilltop Kitchen & Bar", "restaurant"],
      ["Picnic Point Coffee", "coffee"],
    ],
  ],
  [
    "Milwaukee",
    "WI",
    "414",
    [
      ["E Brady St", "53202", 1000, 43.0527, -87.902, 1800, 43.0527, -87.889],
      [
        "S Kinnickinnic Ave",
        "53207",
        2100,
        43.0,
        -87.9045,
        2900,
        42.989,
        -87.899,
      ],
      ["N Water St", "53202", 600, 43.039, -87.9105, 1300, 43.0465, -87.91],
      ["S 2nd St", "53204", 100, 43.032, -87.9125, 800, 43.0235, -87.9125],
      [
        "N Old World 3rd St",
        "53203",
        900,
        43.041,
        -87.9145,
        1200,
        43.0445,
        -87.9145,
      ],
    ],
    [
      ["Cream City Brewing", "brewery"],
      ["Old World Taphouse", "beer_bar"],
      ["Riverwest Alehouse", "pub"],
      ["Bay View Brewing Collective", "brewery"],
      ["Kinnickinnic Kitchen", "restaurant"],
      ["The Iron Gate", "cocktail"],
      ["Velvet Hour", "cocktail"],
      ["Brady Street Wine Cellar", "bottle"],
      ["Third Ward Spirits", "bottle"],
      ["Harbor Light Roasters", "roaster"],
      ["Kettle Moraine Coffee", "coffee"],
      ["Ninebark Café", "coffee"],
      ["Shiroi", "izakaya"],
      ["Golden Crane Tea Room", "tea"],
      ["Five Points Pub", "pub"],
      ["Hob & Hearth", "gastropub"],
      ["Lindenhof Biergarten", "beer_garden"],
      ["Juneau Whiskey Room", "whiskey"],
      ["Menomonee Valley Distillery", "distillery"],
      ["La Petite Cave", "wine_bar"],
      ["Brass Rail Saloon", "pub"],
      ["Tannery Taproom", "beer_bar"],
      ["Copper Kettle Supper Club", "restaurant"],
      ["Northpoint Café", "coffee"],
      ["Bluff Street Bistro", "restaurant"],
      ["Polonia Tavern", "pub"],
      ["Steeple & Stein", "beer_bar"],
      ["The Night Owl", "cocktail"],
    ],
  ],
  [
    "Chicago",
    "IL",
    "773",
    [
      [
        "N Milwaukee Ave",
        "60622",
        1500,
        41.9085,
        -87.6775,
        2500,
        41.9255,
        -87.7,
      ],
      [
        "W Division St",
        "60622",
        1500,
        41.9033,
        -87.665,
        2300,
        41.9031,
        -87.6845,
      ],
      ["N Clark St", "60640", 5000, 41.9735, -87.668, 5600, 41.984, -87.669],
      [
        "W Randolph St",
        "60607",
        800,
        41.8843,
        -87.6475,
        1300,
        41.8844,
        -87.659,
      ],
      [
        "N Southport Ave",
        "60657",
        3300,
        41.942,
        -87.6637,
        3800,
        41.951,
        -87.664,
      ],
    ],
    [
      ["Logan Hound Tavern", "pub"],
      ["Wicker & Vine", "wine_bar"],
      ["Damen Avenue Taproom", "beer_bar"],
      ["Blue Line Brewing", "brewery"],
      ["Pilsen Yards Brewing", "brewery"],
      ["The Velvet Rope", "cocktail"],
      ["Midnight Circus", "cocktail"],
      ["Ukrainian Village Liquors", "bottle"],
      ["Andersonville Wine Shop", "bottle"],
      ["Fulton Grind", "coffee"],
      ["Southport Coffee Co.", "coffee"],
      ["Clark Street Roasters", "roaster"],
      ["Kanpai House", "izakaya"],
      ["Hinoki Sake Bar", "izakaya"],
      ["Jade Leaf Tea House", "tea"],
      ["Division Street Whiskey Club", "whiskey"],
      ["Kinzie Distilling", "distillery"],
      ["Sedgwick Ale Room", "pub"],
      ["Saint Lazarus", "gastropub"],
      ["Lincoln Square Biergarten", "beer_garden"],
      ["Bramble & Bone", "restaurant"],
      ["Bucktown Bistro", "restaurant"],
      ["Taverna Kyma", "restaurant"],
      ["The Gilded Pigeon", "cocktail"],
      ["Wrigley Corner Pub", "pub"],
      ["Ashland Avenue Tap", "beer_bar"],
      ["Lakeview Tea & Coffee", "coffee"],
      ["Humboldt Bottle Co.", "bottle"],
    ],
  ],
  [
    "Minneapolis",
    "MN",
    "612",
    [
      [
        "Hennepin Ave S",
        "55408",
        2400,
        44.957,
        -93.298,
        3000,
        44.948,
        -93.2985,
      ],
      [
        "Lyndale Ave S",
        "55408",
        2600,
        44.9545,
        -93.2884,
        3400,
        44.94,
        -93.2884,
      ],
      [
        "Central Ave NE",
        "55418",
        1800,
        45.0045,
        -93.247,
        2600,
        45.013,
        -93.247,
      ],
      [
        "Washington Ave N",
        "55401",
        100,
        44.9835,
        -93.2705,
        700,
        44.9905,
        -93.2775,
      ],
      ["W Lake St", "55408", 1000, 44.9485, -93.2925, 1600, 44.9485, -93.301],
    ],
    [
      ["North Loop Brewing", "brewery"],
      ["Nordeast Brewing Co.", "brewery"],
      ["Mill City Taproom", "beer_bar"],
      ["Lyndale Tap", "beer_bar"],
      ["Stone Arch Tavern", "pub"],
      ["Minnehaha Pub", "pub"],
      ["The Northern Light", "cocktail"],
      ["Bitter Root Lounge", "cocktail"],
      ["Vineland Wine Bar", "wine_bar"],
      ["Uptown Wine & Spirits", "bottle"],
      ["Hiawatha Liquors", "bottle"],
      ["Loring Park Coffee", "coffee"],
      ["Paper Boat Coffee", "coffee"],
      ["Blackbird Roasting Co.", "roaster"],
      ["Matsu", "izakaya"],
      ["Lotus Tea Room", "tea"],
      ["Nicollet Whiskey Bar", "whiskey"],
      ["Twin Rivers Distillery", "distillery"],
      ["Copper Hen", "gastropub"],
      ["Elmwood Beer Garden", "beer_garden"],
      ["Kingfield Kitchen", "restaurant"],
      ["Linden Hills Bistro", "restaurant"],
      ["Dinkytown Tavern", "pub"],
      ["Seward Supper Club", "restaurant"],
      ["Como Avenue Coffee", "coffee"],
      ["The Wandering Moose", "pub"],
      ["Pine & Paddle", "beer_bar"],
      ["The Lantern Room", "cocktail"],
    ],
  ],
];

/** A line about a place, by the first thing drunk there. */
export const PLACE_BLURBS: Record<string, readonly string[]> = {
  BEER: [
    "Rotating taps and a short food menu.",
    "Busy on weekends; go early for a seat at the bar.",
    "A patio in summer and a fireplace in winter.",
  ],
  SPIRIT: [
    "Small room, long list, friendly staff.",
    "Quiet weekday afternoons, good for a slow glass.",
    "Ask for the bartender's pick; it is usually right.",
  ],
  WINE: [
    "Small room, long list, friendly staff.",
    "A short list by the glass that changes every week.",
    "Quiet weekday afternoons, good for a slow glass.",
  ],
  COFFEE: [
    "Pour-over bar and a few tables by the window.",
    "Roasts on site on Tuesdays; the whole block smells of it.",
    "Good pastries, and the line moves fast.",
  ],
  TEA: ["Loose-leaf tins on the wall and a quiet back room."],
  SAKE: ["Sake by the glass and small plates late into the night."],
};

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
