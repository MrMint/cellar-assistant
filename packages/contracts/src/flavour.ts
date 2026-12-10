/**
 * The flavour lexicon: the axes a flavour profile scores and the tags a
 * tasting note can carry, per item type (decisions build, part C).
 *
 * `probes` drafted it from common tasting vocabulary and the tags today's
 * flavour-tag seam suggests; the lead ruled the wording (L36, the lexicon
 * ruling on draft `d13d9297`), since the P11 coherence probe measures exactly
 * these texts. An empty axis list means
 * "no lexicon yet", never "this type has no flavour".
 *
 * Axis names are plain words a casual drinker uses. Each axis's five `levels`
 * read on their own, lowest first ("Very bitter", not "4"). The decider's
 * `score` question sends them too, unless the axis carries its own `prompt`
 * and `promptLevels` (lexicon v2: tea's seven axes, in a tea drinker's words,
 * L48); the app always shows `label` and `levels`.
 */
import type { ItemType } from "./items.ts";

export type FlavourAxis = {
  /** Stable id, `[a-z][a-z0-9_]*`; stored in `item_flavour_profiles.axes`. */
  readonly id: string;
  /** Plain words a casual drinker uses, sentence case. */
  readonly label: string;
  /** What the lowest level means, in a few words. */
  readonly low: string;
  /** What the highest level means, in a few words. */
  readonly high: string;
  /** The five level texts shown in the app, lowest first (L36). The `score`
   * question sends them too when the axis has no `promptLevels`. */
  readonly levels: readonly [string, string, string, string, string];
  /**
   * The axis as the `score` question words it, in place of `label` (L48).
   * Wording for the decider only: display never reads it.
   */
  readonly prompt?: string;
  /**
   * The five level texts the `score` question sends in place of `levels`,
   * lowest first, each meaning the same as the display level at its index
   * (L48). Wording for the decider only: display never reads them.
   */
  readonly promptLevels?: readonly [string, string, string, string, string];
};

export type FlavourTag = {
  readonly id: string;
  readonly label: string;
  /** The item types this tag applies to; never empty. */
  readonly types: readonly ItemType[];
};

/** Bumped on any axis or level wording change; a manual backfill recomputes (L44). */
export const FLAVOUR_LEXICON_VERSION = 2;

const axis = (
  id: string,
  label: string,
  levels: readonly [string, string, string, string, string],
): FlavourAxis => ({ id, label, low: levels[0], high: levels[4], levels });

/** An axis with its decider wording (L48): `prompt`/`promptLevels`. */
const prompted = (
  base: FlavourAxis,
  prompt: string,
  promptLevels: readonly [string, string, string, string, string],
): FlavourAxis => ({ ...base, prompt, promptLevels });

// Axes shared by several types, worded so they read right for each.
const sweetness = axis("sweetness", "Sweetness", [
  "Bone dry",
  "Dry",
  "Off-dry",
  "Sweet",
  "Very sweet",
]);
/** Coffee and tea: "dry" is wine language there (lexicon ruling 5). */
const plainSweetness = axis("sweetness", "Sweetness", [
  "Not sweet",
  "A little sweet",
  "Some sweetness",
  "Sweet",
  "Very sweet",
]);
const body = axis("body", "Body", [
  "Very light",
  "Light",
  "Medium",
  "Full",
  "Heavy and rich",
]);
const bitterness = axis("bitterness", "Bitterness", [
  "Not bitter at all",
  "A little bitter",
  "Moderately bitter",
  "Very bitter",
  "Intensely bitter",
]);
const acidity = axis("acidity", "Acidity", [
  "Very low acidity",
  "Low acidity",
  "Medium acidity",
  "Bright acidity",
  "Sharp, tart acidity",
]);
const fruit = axis("fruit", "Fruitiness", [
  "No fruit",
  "A hint of fruit",
  "Some fruit",
  "Fruity",
  "Bursting with fruit",
]);
const fizz = axis("fizz", "Fizz", [
  "Still, no bubbles",
  "Gently fizzy",
  "Lively",
  "Very fizzy",
  "Very highly carbonated",
]);
const roast = axis("roast", "Roast", [
  "No roast",
  "Lightly toasted",
  "Toasty",
  "Roasty",
  "Deeply roasted",
]);
const smoke = axis("smoke", "Smokiness", [
  "No smoke",
  "A wisp of smoke",
  "Some smoke",
  "Smoky",
  "Heavily smoky",
]);
const oak = axis("oak", "Oak", [
  "No oak",
  "A touch of oak",
  "Some oak",
  "Oaky",
  "Heavily oaked",
]);

export const FLAVOUR_AXES: Readonly<Record<ItemType, readonly FlavourAxis[]>> =
  {
    BEER: [
      bitterness,
      sweetness,
      body,
      roast,
      axis("hoppy", "Hoppiness", [
        "No hop character",
        "A hint of hops",
        "Some hops",
        "Hoppy",
        "Bursting with hops",
      ]),
      axis("sourness", "Sourness", [
        "Not sour",
        "A little tart",
        "Tart",
        "Sour",
        "Mouth-puckering sour",
      ]),
      fizz,
    ],
    WINE: [
      sweetness,
      acidity,
      body,
      axis("tannin", "Tannin", [
        "Silky, no grip",
        "Soft",
        "Some grip",
        "Firm",
        "Very grippy and drying",
      ]),
      fruit,
      oak,
    ],
    SPIRIT: [
      sweetness,
      smoke,
      axis("heat", "Heat", [
        "Smooth, no burn",
        "Gentle warmth",
        "Warm",
        "Hot",
        "Fiery",
      ]),
      oak,
      axis("spice", "Spice", [
        "No spice",
        "A hint of spice",
        "Some spice",
        "Spicy",
        "Very spicy",
      ]),
      fruit,
    ],
    COFFEE: [
      axis("roast", "Roast", [
        "Very light roast",
        "Light roast",
        "Medium roast",
        "Dark roast",
        "Very dark roast",
      ]),
      acidity,
      body,
      plainSweetness,
      bitterness,
      fruit,
    ],
    SAKE: [
      sweetness,
      acidity,
      body,
      axis("fruit", "Fruity aroma", [
        "No fruity aroma",
        "A hint of fruit",
        "Some fruit",
        "Fruity",
        "Very fruity and fragrant",
      ]),
      axis("savory", "Savoriness", [
        "Not savory",
        "A hint of savory",
        "Some savory depth",
        "Savory",
        "Deeply savory",
      ]),
    ],
    // Lexicon v2 (L48): the decider asks tea in a tea drinker's words, the
    // `tea1` block from the teaprobe (services/actors/src/eval/models/README.md,
    // "P11 · tea") verbatim; the app keeps the short words.
    TEA: [
      prompted(
        axis("strength", "Strength", [
          "Very delicate",
          "Light",
          "Medium",
          "Strong",
          "Very strong",
        ]),
        "Strength and body of the brewed cup",
        [
          "Very light and delicate",
          "Light",
          "Medium-bodied",
          "Full and brisk",
          "Very strong and malty",
        ],
      ),
      prompted(
        axis("bitterness", "Bitterness", [
          "Smooth",
          "Slightly brisk",
          "Brisk",
          "Bitter, astringent",
          "Very bitter, drying",
        ]),
        "Bitterness and astringency (the drying grip on the tongue)",
        [
          "Smooth, no bitterness or astringency",
          "Slightly brisk",
          "Noticeably brisk or astringent",
          "Bitter and astringent",
          "Very bitter and mouth-drying",
        ],
      ),
      prompted(
        plainSweetness,
        "Natural sweetness in the cup (honey, fruit, sweet aftertaste)",
        [
          "Not sweet",
          "A faint sweetness",
          "Gently sweet",
          "Sweet",
          "Very sweet",
        ],
      ),
      prompted(
        axis("floral", "Floral", [
          "Not floral",
          "A hint of flowers",
          "Some floral notes",
          "Floral",
          "Intensely floral",
        ]),
        "Floral or fragrant aroma (orchid, jasmine, muscatel, blossom)",
        [
          "No floral aroma",
          "A faint floral note",
          "Some floral fragrance",
          "Clearly floral",
          "Intensely perfumed",
        ],
      ),
      prompted(
        axis("grassy", "Grassiness", [
          "Not grassy",
          "A hint of green",
          "Somewhat grassy",
          "Grassy",
          "Intensely grassy",
        ]),
        "Fresh green, vegetal taste (cut grass, spinach, seaweed, steamed greens)",
        [
          "Not vegetal at all",
          "A hint of fresh green",
          "Somewhat vegetal",
          "Clearly grassy and vegetal",
          "Intensely grassy, like seaweed or spinach",
        ],
      ),
      prompted(
        axis("earthy", "Earthiness", [
          "Not earthy",
          "A hint of earth",
          "Somewhat earthy",
          "Earthy",
          "Deeply earthy",
        ]),
        "Earthy, woody or aged character (forest floor, damp wood, leather, mushroom)",
        [
          "Not earthy",
          "A hint of wood or earth",
          "Somewhat earthy or woody",
          "Clearly earthy",
          "Deeply earthy, like forest floor",
        ],
      ),
      prompted(
        roast,
        "Roasted, toasty or smoky character from firing (charcoal, toasted grain, smoke)",
        [
          "Fresh, not roasted",
          "A light toastiness",
          "Toasty",
          "Clearly roasted",
          "Heavily roasted or smoky",
        ],
      ),
    ],
  };

const ALL: readonly ItemType[] = [
  "WINE",
  "BEER",
  "SPIRIT",
  "COFFEE",
  "SAKE",
  "TEA",
];
const W = "WINE";
const B = "BEER";
const S = "SPIRIT";
const C = "COFFEE";
const K = "SAKE";
const T = "TEA";

const tag = (
  id: string,
  label: string,
  types: readonly ItemType[],
): FlavourTag => ({ id, label, types });

export const FLAVOUR_TAGS: readonly FlavourTag[] = [
  // Citrus and orchard fruit
  tag("citrus", "Citrus", ALL),
  tag("lemon", "Lemon", ALL),
  tag("lime", "Lime", [W, B, S, K]),
  tag("grapefruit", "Grapefruit", [W, B, S, C]),
  tag("orange", "Orange", ALL),
  tag("orange_peel", "Orange peel", [B, S, C, T]),
  tag("apple", "Apple", [W, B, S, C, K]),
  tag("green_apple", "Green apple", [W, B, K]),
  tag("pear", "Pear", [W, B, S, K]),
  tag("peach", "Peach", ALL),
  tag("apricot", "Apricot", ALL),
  // Tropical
  tag("tropical", "Tropical fruit", [W, B, S, C, K]),
  tag("pineapple", "Pineapple", [W, B, S, C, K]),
  tag("mango", "Mango", [W, B, C, K]),
  tag("passion_fruit", "Passion fruit", [W, B, C]),
  tag("banana", "Banana", [B, S, C, K]),
  tag("melon", "Melon", [W, B, K, T]),
  tag("coconut", "Coconut", [B, S, C]),
  tag("lychee", "Lychee", [W, K, T]),
  // Red and dark fruit
  tag("red_fruit", "Red fruit", [W, B, S, C]),
  tag("cherry", "Cherry", [W, B, S, C]),
  tag("raspberry", "Raspberry", [W, B, C]),
  tag("strawberry", "Strawberry", [W, B, C, K]),
  tag("blackberry", "Blackberry", [W, B, C]),
  tag("blackcurrant", "Blackcurrant", [W, C]),
  tag("blueberry", "Blueberry", [W, B, C]),
  tag("plum", "Plum", [W, B, S, C]),
  tag("grape", "Grape", [W, S, C, K, T]),
  tag("jammy", "Jammy", [W, C]),
  // Dried fruit
  tag("dried_fruit", "Dried fruit", [W, B, S, C]),
  tag("raisin", "Raisin", [W, B, S, C]),
  tag("fig", "Fig", [W, B, S, C]),
  tag("date", "Date", [B, S, C]),
  // Floral
  tag("floral", "Floral", ALL),
  tag("rose", "Rose", [W, S, K, T]),
  tag("violet", "Violet", [W, S, T]),
  tag("jasmine", "Jasmine", [W, C, T]),
  tag("elderflower", "Elderflower", [W, B, S]),
  tag("orange_blossom", "Orange blossom", [W, C, T]),
  tag("bergamot", "Bergamot", [C, T]),
  // Green and herbal
  tag("grassy", "Grassy", [W, B, S, C, T]),
  tag("herbal", "Herbal", ALL),
  tag("mint", "Mint", [W, S, T]),
  tag("pine", "Pine", [B, S]),
  tag("resin", "Resinous", [B]),
  tag("dank", "Dank", [B]),
  tag("green_pepper", "Green pepper", [W]),
  tag("hay", "Hay", [B, S, T]),
  tag("vegetal", "Vegetal", [T]),
  tag("seaweed", "Seaweed", [S, K, T]),
  tag("cucumber", "Cucumber", [W, S, K]),
  // Spice
  tag("pepper", "Pepper", [W, B, S]),
  tag("cinnamon", "Cinnamon", [B, S, C, T]),
  tag("clove", "Clove", [B, S]),
  tag("nutmeg", "Nutmeg", [B, S]),
  tag("ginger", "Ginger", [B, S, T]),
  tag("anise", "Anise", [W, S]),
  tag("licorice", "Licorice", [W, B, S, T]),
  tag("vanilla", "Vanilla", [W, B, S, C]),
  tag("spicy", "Spicy", ALL),
  // Sweet things
  tag("honey", "Honey", ALL),
  tag("caramel", "Caramel", [W, B, S, C, T]),
  tag("toffee", "Toffee", [B, S, C]),
  tag("butterscotch", "Butterscotch", [W, B, S]),
  tag("brown_sugar", "Brown sugar", [B, S, C]),
  tag("molasses", "Molasses", [B, S, C]),
  tag("maple", "Maple", [B, S, C]),
  tag("chocolate", "Chocolate", [W, B, S, C]),
  tag("dark_chocolate", "Dark chocolate", [W, B, S, C]),
  tag("milk_chocolate", "Milk chocolate", [B, C]),
  tag("cocoa", "Cocoa", [W, B, S, C, T]),
  tag("marzipan", "Marzipan", [W, S, K]),
  tag("candy", "Candy", [W, B, S, K]),
  // Nuts
  tag("nutty", "Nutty", ALL),
  tag("almond", "Almond", [W, B, S, C, K]),
  tag("hazelnut", "Hazelnut", [W, B, S, C]),
  tag("walnut", "Walnut", [W, S, C]),
  tag("peanut", "Peanut", [C]),
  // Grain and bakery
  tag("malty", "Malty", [B, S, T]),
  tag("bread", "Bread", [W, B, S, K]),
  tag("biscuit", "Biscuit", [W, B, S, C]),
  tag("toast", "Toast", [W, B, S, C, T]),
  tag("cereal", "Cereal", [B, S, C, T]),
  tag("rice", "Rice", [K]),
  tag("yeasty", "Yeasty", [W, B, K]),
  tag("brioche", "Brioche", [W]),
  // Roast and smoke
  tag("coffee", "Coffee", [B, S, C]),
  tag("espresso", "Espresso", [B, C]),
  tag("roasted", "Roasted", [B, C, T]),
  tag("burnt", "Burnt", [B, S, C]),
  tag("smoky", "Smoky", [W, B, S, C, T]),
  tag("peat", "Peat", [S]),
  tag("campfire", "Campfire", [S, T]),
  tag("tobacco", "Tobacco", [W, S, C]),
  tag("leather", "Leather", [W, S]),
  // Wood
  tag("oak", "Oak", [W, B, S]),
  tag("cedar", "Cedar", [W, S, C]),
  tag("woody", "Woody", ALL),
  // Earth and mineral
  tag("earthy", "Earthy", ALL),
  tag("mushroom", "Mushroom", [W, K, T]),
  tag("forest_floor", "Forest floor", [W, T]),
  tag("mineral", "Mineral", [W, S, K, T]),
  tag("flint", "Flint", [W]),
  tag("salty", "Salty", [W, B, S, K]),
  tag("briny", "Briny", [W, S, K]),
  tag("iodine", "Iodine", [S]),
  tag("medicinal", "Medicinal", [S]),
  // Savoury
  tag("savoury", "Savory", [W, B, S, K, T]),
  tag("umami", "Umami", [K, T]),
  tag("soy", "Soy", [K]),
  // Dairy
  tag("buttery", "Buttery", [W, C, K]),
  tag("creamy", "Creamy", ALL),
  tag("yogurt", "Yogurt", [K]),
  // Sour and funky
  tag("tart", "Tart", [W, B, C]),
  tag("sour", "Sour", [B]),
  tag("funky", "Funky", [W, B, S]),
  tag("barnyard", "Barnyard", [W, B]),
  tag("vinegar", "Vinegar", [W, B]),
  // Basic tastes and feel
  tag("sweet", "Sweet", ALL),
  tag("bitter", "Bitter", ALL),
  tag("dry", "Dry", [W, B, S, K]),
  tag("crisp", "Crisp", [W, B, K]),
  tag("juicy", "Juicy", [W, B, C]),
  tag("smooth", "Smooth", ALL),
  tag("astringent", "Astringent", [W, T]),
];
