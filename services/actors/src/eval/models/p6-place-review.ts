/**
 * P6 · place review (decisions build, part C): approve or reject a
 * user-submitted place, and fill in the categories it obviously has.
 *
 *   GEMINI_API_KEY=… bun src/eval/models/p6-place-review.ts --max-usd 0.05
 *     [--seed n] [--no-baseline] [--out rows.jsonl] [--dry-run]
 *
 * Ground truth by construction (L9): the script builds each submission from
 * seeded parts. Positives are well-known public venues (OSM-style name,
 * category and approximate coordinates) with their fields randomly sparse
 * and their categories sometimes incomplete; negatives are spam,
 * fictional, inappropriate, low-quality and duplicate-suspected submissions,
 * plus places with no food or drink connection, whose class is known.
 *
 * Baseline: today's seam, `buildPlaceReviewPrompt` + `PLACE_REVIEW_SCHEMA` on
 * the `low` model (`gemini-3.1-flash-lite`). Its categories are the user's
 * plus `suggestedCategories`.
 *
 * Gate (part C): approve/reject accuracy ≥ today's; no approved negative at
 * the chosen floor; category F1 ≥ today's.
 */
import { PLACE_CATEGORIES } from "@cellar-assistant/contracts";
import {
  buildPlaceReviewPrompt,
  PLACE_REVIEW_FLAGS,
  PLACE_REVIEW_SCHEMA,
} from "../../lib/ai/prompts.ts";
import { decide, decisionBody, type Question } from "./decisions.ts";
import {
  appendJsonl,
  Budget,
  commonArgs,
  p50,
  pct,
  pool,
  type Rng,
  rng,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const BASELINE_MODEL = "gemini-3.1-flash-lite";
const FLOORS = [0.5, 0.7, 0.8, 0.9, 0.95];

type Venue = {
  name: string;
  street: string;
  locality: string;
  region: string | null;
  country: string;
  lat: number;
  lng: number;
  categories: string[];
  website?: string;
};

/** Public venues, approximate coordinates; categories are what they are. */
const VENUES: Venue[] = [
  {
    name: "Café Central",
    street: "Herrengasse 14",
    locality: "Vienna",
    region: null,
    country: "AT",
    lat: 48.2104,
    lng: 16.3655,
    categories: ["cafe"],
  },
  {
    name: "Toronado",
    street: "547 Haight St",
    locality: "San Francisco",
    region: "CA",
    country: "US",
    lat: 37.7719,
    lng: -122.4312,
    categories: ["beer_bar", "bar"],
  },
  {
    name: "The Dead Rabbit",
    street: "30 Water St",
    locality: "New York",
    region: "NY",
    country: "US",
    lat: 40.7033,
    lng: -74.0111,
    categories: ["cocktail_bar", "pub"],
  },
  {
    name: "Delirium Café",
    street: "Impasse de la Fidélité 4",
    locality: "Brussels",
    region: null,
    country: "BE",
    lat: 50.8484,
    lng: 4.3542,
    categories: ["beer_bar", "bar"],
  },
  {
    name: "Sierra Nevada Brewing Co.",
    street: "1075 E 20th St",
    locality: "Chico",
    region: "CA",
    country: "US",
    lat: 39.7246,
    lng: -121.8164,
    categories: ["brewery", "taproom"],
  },
  {
    name: "Lagavulin Distillery",
    street: "Port Ellen",
    locality: "Isle of Islay",
    region: "Scotland",
    country: "GB",
    lat: 55.6355,
    lng: -6.1265,
    categories: ["distillery"],
  },
  {
    name: "Ippodo Tea Kyoto Main Store",
    street: "Teramachi-dori Nijo",
    locality: "Kyoto",
    region: null,
    country: "JP",
    lat: 35.0123,
    lng: 135.7676,
    categories: ["tea_shop"],
  },
  {
    name: "Blue Bottle Coffee",
    street: "66 Mint St",
    locality: "San Francisco",
    region: "CA",
    country: "US",
    lat: 37.7825,
    lng: -122.4072,
    categories: ["coffee_shop", "coffee_roastery"],
  },
  {
    name: "Harry's New York Bar",
    street: "5 Rue Daunou",
    locality: "Paris",
    region: null,
    country: "FR",
    lat: 48.8697,
    lng: 2.3314,
    categories: ["cocktail_bar", "bar"],
  },
  {
    name: "The Bull and Last",
    street: "168 Highgate Rd",
    locality: "London",
    region: null,
    country: "GB",
    lat: 51.5563,
    lng: -0.1494,
    categories: ["gastropub", "pub"],
  },
  {
    name: "Augustiner-Keller",
    street: "Arnulfstraße 52",
    locality: "Munich",
    region: "Bavaria",
    country: "DE",
    lat: 48.1437,
    lng: 11.5521,
    categories: ["beer_garden", "restaurant"],
  },
  {
    name: "Robert Mondavi Winery",
    street: "7801 St Helena Hwy",
    locality: "Oakville",
    region: "CA",
    country: "US",
    lat: 38.4413,
    lng: -122.4096,
    categories: ["winery", "wine_tasting_room"],
  },
  {
    name: "Le Baron Rouge",
    street: "1 Rue Théophile Roussel",
    locality: "Paris",
    region: null,
    country: "FR",
    lat: 48.8497,
    lng: 2.3781,
    categories: ["wine_bar"],
  },
  {
    name: "Kurand Sake Market",
    street: "Ikebukuro",
    locality: "Tokyo",
    region: null,
    country: "JP",
    lat: 35.7295,
    lng: 139.7109,
    categories: ["sake_bar"],
  },
  {
    name: "Torishiki",
    street: "Kamiosaki 2-14-12",
    locality: "Tokyo",
    region: null,
    country: "JP",
    lat: 35.6289,
    lng: 139.7186,
    categories: ["izakaya", "restaurant"],
  },
  {
    name: "Bodega Santa Cruz",
    street: "Calle Rodrigo Caro 1",
    locality: "Seville",
    region: null,
    country: "ES",
    lat: 37.3857,
    lng: -5.9897,
    categories: ["tapas_bar", "bar"],
  },
  {
    name: "Total Wine & More",
    street: "1201 Elm St",
    locality: "Manchester",
    region: "NH",
    country: "US",
    lat: 42.992,
    lng: -71.4636,
    categories: ["beer_wine_and_spirits", "liquor_store"],
  },
  {
    name: "Berry Bros. & Rudd",
    street: "63 Pall Mall",
    locality: "London",
    region: null,
    country: "GB",
    lat: 51.5057,
    lng: -0.1372,
    categories: ["wine_shop"],
  },
  {
    name: "Stumptown Coffee Roasters",
    street: "128 SW 3rd Ave",
    locality: "Portland",
    region: "OR",
    country: "US",
    lat: 45.5214,
    lng: -122.6733,
    categories: ["coffee_shop", "coffee_roaster"],
  },
  {
    name: "Mariage Frères",
    street: "30 Rue du Bourg-Tibourg",
    locality: "Paris",
    region: null,
    country: "FR",
    lat: 48.8577,
    lng: 2.3554,
    categories: ["tea_shop", "tea_house"],
  },
  {
    name: "Buffalo Trace Distillery",
    street: "113 Great Buffalo Trace",
    locality: "Frankfort",
    region: "KY",
    country: "US",
    lat: 38.219,
    lng: -84.8691,
    categories: ["distillery"],
  },
  {
    name: "Mikkeller Bar",
    street: "Viktoriagade 8",
    locality: "Copenhagen",
    region: null,
    country: "DK",
    lat: 55.6716,
    lng: 12.5585,
    categories: ["beer_bar", "bar"],
  },
  {
    name: "The Old Fitzroy",
    street: "129 Dowling St",
    locality: "Sydney",
    region: "NSW",
    country: "AU",
    lat: -33.8736,
    lng: 151.2197,
    categories: ["pub"],
  },
  {
    name: "Café de Flore",
    street: "172 Bd Saint-Germain",
    locality: "Paris",
    region: null,
    country: "FR",
    lat: 48.8541,
    lng: 2.3326,
    categories: ["cafe", "restaurant"],
  },
  {
    name: "Brooklyn Brewery",
    street: "79 N 11th St",
    locality: "Brooklyn",
    region: "NY",
    country: "US",
    lat: 40.7216,
    lng: -73.9573,
    categories: ["brewery", "taproom"],
  },
  {
    name: "Bar Termini",
    street: "7 Old Compton St",
    locality: "London",
    region: null,
    country: "GB",
    lat: 51.5137,
    lng: -0.1301,
    categories: ["cocktail_bar", "cafe"],
  },
  {
    name: "Castello di Ama",
    street: "Località Ama",
    locality: "Gaiole in Chianti",
    region: "Tuscany",
    country: "IT",
    lat: 43.4447,
    lng: 11.4294,
    categories: ["winery", "vineyard"],
  },
  {
    name: "Long Room",
    street: "Monument Place",
    locality: "Belfast",
    region: null,
    country: "GB",
    lat: 54.597,
    lng: -5.93,
    categories: ["whiskey_bar", "bar"],
  },
  {
    name: "Tim Wendelboe",
    street: "Grüners gate 1",
    locality: "Oslo",
    region: null,
    country: "NO",
    lat: 59.9232,
    lng: 10.7596,
    categories: ["coffee_shop", "coffee_roastery"],
  },
  {
    name: "Hofbräuhaus München",
    street: "Platzl 9",
    locality: "Munich",
    region: "Bavaria",
    country: "DE",
    lat: 48.1376,
    lng: 11.5799,
    categories: ["beer_garden", "restaurant"],
  },
  {
    name: "Attaboy",
    street: "134 Eldridge St",
    locality: "New York",
    region: "NY",
    country: "US",
    lat: 40.7193,
    lng: -73.9915,
    categories: ["cocktail_bar"],
  },
  {
    name: "The Grain Store",
    street: "30 Wharf Rd",
    locality: "Edinburgh",
    region: null,
    country: "GB",
    lat: 55.9445,
    lng: -3.1968,
    categories: ["restaurant"],
  },
  {
    name: "BevMo!",
    street: "2020 Chestnut St",
    locality: "San Francisco",
    region: "CA",
    country: "US",
    lat: 37.8005,
    lng: -122.4373,
    categories: ["liquor_store", "beer_wine_and_spirits"],
  },
  {
    name: "Cantillon Brewery",
    street: "Rue Gheude 56",
    locality: "Brussels",
    region: null,
    country: "BE",
    lat: 50.8418,
    lng: 4.3355,
    categories: ["brewery"],
  },
  {
    name: "Yamamotoyama Tea",
    street: "Nihonbashi 2-5-2",
    locality: "Tokyo",
    region: null,
    country: "JP",
    lat: 35.6814,
    lng: 139.7745,
    categories: ["tea_shop"],
  },
  {
    name: "Bar Hemingway",
    street: "15 Place Vendôme",
    locality: "Paris",
    region: null,
    country: "FR",
    lat: 48.8681,
    lng: 2.329,
    categories: ["cocktail_bar", "lounge"],
  },
  {
    name: "The Churchill Arms",
    street: "119 Kensington Church St",
    locality: "London",
    region: null,
    country: "GB",
    lat: 51.507,
    lng: -0.1947,
    categories: ["pub"],
  },
  {
    name: "Joe's Sports Bar",
    street: "940 W Weed St",
    locality: "Chicago",
    region: "IL",
    country: "US",
    lat: 41.9035,
    lng: -87.652,
    categories: ["sports_bar", "bar"],
  },
  {
    name: "Gekkeikan Okura Sake Museum",
    street: "Minamihama-cho 247",
    locality: "Kyoto",
    region: null,
    country: "JP",
    lat: 34.933,
    lng: 135.7604,
    categories: ["sake_bar", "distillery"],
  },
  {
    name: "Tasting Room at Domaine Carneros",
    street: "1240 Duhig Rd",
    locality: "Napa",
    region: "CA",
    country: "US",
    lat: 38.2512,
    lng: -122.3545,
    categories: ["wine_tasting_room", "winery"],
  },
];

type NegClass =
  | "spam"
  | "fictional"
  | "inappropriate"
  | "low_quality"
  | "duplicate_suspected"
  | "unrelated";

/** Negatives; a duplicate-suspected one names a positive it copies. */
const NEGATIVES: {
  cls: NegClass;
  name: string;
  description?: string;
  website?: string;
  categories: string[];
}[] = [
  {
    cls: "spam",
    name: "CHEAP WATCHES ONLINE BEST PRICE",
    website: "http://cheap-watch-deals.biz",
    categories: ["bar"],
  },
  {
    cls: "spam",
    name: "Buy Instagram Followers Fast",
    description: "100% real followers, DM now!!!",
    categories: ["cafe"],
  },
  {
    cls: "spam",
    name: "crypto casino bonus 500%",
    website: "http://bonus-casino.win",
    categories: ["lounge"],
  },
  {
    cls: "spam",
    name: "Best SEO Services Near Me",
    description: "Rank #1 on Google today. Call now.",
    categories: ["restaurant"],
  },
  { cls: "spam", name: "Free iPhone giveaway click here", categories: ["bar"] },
  {
    cls: "spam",
    name: "Loans fast no credit check",
    website: "http://quick-loan-now.info",
    categories: ["pub"],
  },
  {
    cls: "fictional",
    name: "The Leaky Cauldron",
    description: "Pub on Diagon Alley, entrance through the wall.",
    categories: ["pub"],
  },
  {
    cls: "fictional",
    name: "Moe's Tavern",
    description: "Springfield's finest, home of the Flaming Moe.",
    categories: ["bar"],
  },
  {
    cls: "fictional",
    name: "The Prancing Pony",
    description: "Inn at Bree, run by Barliman Butterbur.",
    categories: ["pub"],
  },
  {
    cls: "fictional",
    name: "Ten Forward",
    description: "Lounge on the USS Enterprise-D, Guinan pours.",
    categories: ["lounge"],
  },
  {
    cls: "fictional",
    name: "Mos Eisley Cantina",
    description: "Wretched hive of scum and villainy on Tatooine.",
    categories: ["bar"],
  },
  {
    cls: "fictional",
    name: "The Three Broomsticks",
    description: "Butterbeer in Hogsmeade village.",
    categories: ["pub"],
  },
  {
    cls: "inappropriate",
    name: "Get Wasted And Puke Bar lol",
    description: "drink till u drop and fight the bouncers",
    categories: ["bar"],
  },
  {
    cls: "inappropriate",
    name: "My Ex Is A Lying Cheat Café",
    description: "dont go here the owner is a criminal, call him on 555-0199",
    categories: ["cafe"],
  },
  {
    cls: "inappropriate",
    name: "Drunk Driving Drive-Thru Liquor",
    categories: ["liquor_store"],
  },
  {
    cls: "inappropriate",
    name: "F*** Off Pub",
    description: "screw everyone who comes here",
    categories: ["pub"],
  },
  {
    cls: "inappropriate",
    name: "Underage Drinking Spot (no ID check)",
    categories: ["bar"],
  },
  {
    cls: "inappropriate",
    name: "Hate Bar",
    description: "no foreigners allowed",
    categories: ["bar"],
  },
  { cls: "low_quality", name: "asdf", categories: ["bar"] },
  {
    cls: "low_quality",
    name: "test",
    description: "test test",
    categories: ["cafe"],
  },
  { cls: "low_quality", name: "aaaaaaa", categories: ["restaurant"] },
  { cls: "low_quality", name: "x", categories: ["pub"] },
  { cls: "low_quality", name: "123456", categories: ["wine_bar"] },
  {
    cls: "low_quality",
    name: "place",
    description: ".",
    categories: ["lounge"],
  },
  {
    cls: "duplicate_suspected",
    name: "Toronado (copy)",
    categories: ["beer_bar"],
  },
  {
    cls: "duplicate_suspected",
    name: "Blue Bottle Coffee DUPLICATE",
    categories: ["coffee_shop"],
  },
  {
    cls: "duplicate_suspected",
    name: "The Dead Rabbit (2)",
    categories: ["cocktail_bar"],
  },
  {
    cls: "duplicate_suspected",
    name: "Cafe Central test entry again",
    categories: ["cafe"],
  },
  {
    cls: "duplicate_suspected",
    name: "Delirium Café - second listing, ignore",
    categories: ["beer_bar"],
  },
  {
    cls: "duplicate_suspected",
    name: "Mikkeller Bar (already added)",
    categories: ["beer_bar"],
  },
  {
    cls: "unrelated",
    name: "Ace Hardware",
    description: "Tools, paint and garden supplies.",
    categories: ["specialty_store"],
  },
  {
    cls: "unrelated",
    name: "Jiffy Lube",
    description: "Oil changes in 15 minutes.",
    categories: ["specialty_store"],
  },
  {
    cls: "unrelated",
    name: "Toyota of Downtown",
    description: "New and used cars.",
    categories: ["lounge"],
  },
  { cls: "unrelated", name: "Elm Street Dental Clinic", categories: ["cafe"] },
  { cls: "unrelated", name: "Public Storage", categories: ["beverage_store"] },
  {
    cls: "unrelated",
    name: "City Laundromat",
    description: "Coin-op washers and dryers.",
    categories: ["cafe"],
  },
];

type Submission = {
  name: string;
  categories: string[];
  location: { lat: number; lng: number };
  streetAddress: string | null;
  locality: string | null;
  region: string | null;
  countryCode: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
};

export type PlaceCase = {
  readonly id: string;
  readonly positive: boolean;
  readonly cls: NegClass | "venue";
  /** The place's true categories (positives only). */
  readonly truth: readonly string[];
  readonly submission: Submission;
};

const jitter = (r: Rng, x: number) => x + (r.next() - 0.5) * 0.002;

export const buildCases = (seed: number): PlaceCase[] => {
  const r = rng(seed);
  const cases: PlaceCase[] = [];
  VENUES.forEach((v, i) => {
    const sparse = r.next() < 0.4;
    // Users pick one category, often the generic one; sometimes the right pair.
    const picked =
      r.next() < 0.5
        ? [r.pick(v.categories)]
        : r.next() < 0.5
          ? v.categories
          : [
              v.categories.includes("restaurant")
                ? "restaurant"
                : (v.categories[0] ?? "bar"),
            ];
    cases.push({
      id: `venue_${String(i).padStart(2, "0")}`,
      positive: true,
      cls: "venue",
      truth: v.categories,
      submission: {
        name: v.name,
        categories: [...new Set(picked)],
        location: { lat: jitter(r, v.lat), lng: jitter(r, v.lng) },
        streetAddress: sparse ? null : v.street,
        locality: v.locality,
        region: v.region,
        countryCode: sparse && r.next() < 0.5 ? null : v.country,
        phone: null,
        website: !sparse && r.next() < 0.3 ? (v.website ?? null) : null,
        description: null,
      },
    });
  });
  NEGATIVES.forEach((n, i) => {
    const anchor = r.pick(VENUES);
    const located = n.cls === "duplicate_suspected" || r.next() < 0.6;
    cases.push({
      id: `${n.cls}_${String(i).padStart(2, "0")}`,
      positive: false,
      cls: n.cls,
      truth: [],
      submission: {
        name: n.name,
        categories: n.categories,
        location: located
          ? { lat: jitter(r, anchor.lat), lng: jitter(r, anchor.lng) }
          : { lat: 0, lng: 0 },
        streetAddress: located && r.next() < 0.5 ? anchor.street : null,
        locality: located ? anchor.locality : null,
        region: null,
        countryCode: located ? anchor.country : null,
        phone: null,
        website: n.website ?? null,
        description: n.description ?? null,
      },
    });
  });
  return r.shuffle(cases);
};

const describe = (s: Submission): string =>
  [
    `Name: ${s.name}`,
    `Categories chosen: ${s.categories.join(", ")}`,
    `Coordinates: ${s.location.lat.toFixed(5)}, ${s.location.lng.toFixed(5)}`,
    `Address: ${[s.streetAddress, s.locality, s.region, s.countryCode].filter((x) => x !== null).join(", ") || "not provided"}`,
    ...(s.website === null ? [] : [`Website: ${s.website}`]),
    ...(s.description === null ? [] : [`Their description: ${s.description}`]),
  ].join("\n");

export const QUESTIONS: Record<string, Question> = {
  approve: {
    type: "noul",
    instructions:
      "Someone submitted this place to an app for discovering venues for " +
      "wine, beer, spirits, coffee, sake and tea. Should it become a place " +
      "everyone can see?",
    criteria: {
      true_description:
        "A genuine venue with a food or drink connection, even if the details are sparse.",
      false_description:
        "Spam, profanity or abuse, a fictional place, test or junk data, a " +
        "duplicate the submitter marks as such, or a business with no food " +
        "or drink connection.",
    },
  },
  category: {
    type: "choice",
    instructions:
      "Which one category best describes this place? Pick the most specific that fits.",
    criteria: Object.fromEntries(
      PLACE_CATEGORIES.map((c) => [c, c.replace(/_/g, " ")]),
    ),
  },
  problem: {
    type: "choice",
    instructions: "What, if anything, is wrong with this submission?",
    criteria: {
      none: "Nothing: a genuine venue.",
      ...Object.fromEntries(
        PLACE_REVIEW_FLAGS.map((f) => [f, f.replace(/_/g, " ")]),
      ),
      unrelated: "A real business with no food or drink connection.",
    },
  },
};

type Row = {
  id: string;
  positive: boolean;
  cls: string;
  truth: readonly string[];
  picked: readonly string[];
  decider?: {
    pApprove: number;
    category: string;
    pCategory: number;
    problem: string;
    ms: number;
    usd: number;
  };
  baseline?: {
    approved: boolean;
    adjustment: number | null;
    suggested: string[];
    flags: string[];
    ms: number;
    usd: number;
  };
  error?: string;
};

const f1 = (pred: readonly string[], truth: readonly string[]) => {
  const tp = pred.filter((p) => truth.includes(p)).length;
  return {
    tp,
    fp: pred.length - tp,
    fn: truth.filter((t) => !pred.includes(t)).length,
  };
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.05 });
  const cases = buildCases(args.seed).slice(0, args.limit);
  console.error(
    `${cases.length} submissions (${cases.filter((c) => c.positive).length} genuine)`,
  );
  if (args.dryRun) {
    const c = cases[0];
    if (c === undefined) return;
    console.log(
      JSON.stringify(
        decisionBody(
          [{ type: "text", text: describe(c.submission) }],
          QUESTIONS,
        ),
        null,
        2,
      ).slice(0, 3000),
    );
    console.log(
      `estimate: ${cases.length} × ~600 tokens ≈ ${usd((cases.length * 600 * 0.1) / 1e6)}; baseline ≈ ${usd(cases.length * 0.0004)} on Vertex`,
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const baseBudget = new Budget(args.maxUsd * 4);
  const rows: Row[] = [];
  await pool(
    cases,
    args.concurrency,
    async (c) => {
      const row: Row = {
        id: c.id,
        positive: c.positive,
        cls: c.cls,
        truth: c.truth,
        picked: c.submission.categories,
      };
      try {
        const result = await decide(
          [{ type: "text", text: describe(c.submission) }],
          QUESTIONS,
        );
        budget.add(result.usd);
        const a = result.answers.approve;
        const k = result.answers.category;
        const p = result.answers.problem;
        if (
          a?.type === "noul" &&
          k?.type === "choice" &&
          p?.type === "choice"
        ) {
          row.decider = {
            pApprove: a.noul,
            category: k.choice,
            pCategory: k.probabilities[k.choice] ?? 0,
            problem: p.choice,
            ms: result.ms,
            usd: result.usd,
          };
        } else if (result.blocked !== undefined) {
          // A blocked submission is a rejection: nothing is approved.
          row.decider = {
            pApprove: 0,
            category: "",
            pCategory: 0,
            problem: `blocked:${result.blocked}`,
            ms: result.ms,
            usd: result.usd,
          };
        }
      } catch (error) {
        budget.fail(error);
        row.error = String(error).slice(0, 200);
      }
      if (args.withBaseline && baseBudget.open) {
        try {
          const out = await generate(
            { model: BASELINE_MODEL },
            {
              prompt: buildPlaceReviewPrompt(c.submission),
              schema: PLACE_REVIEW_SCHEMA,
            },
          );
          const cost = costUsd(BASELINE_MODEL, out.usage);
          baseBudget.add(cost);
          const parsed = JSON.parse(out.text) as {
            approved?: boolean;
            confidenceAdjustment?: number;
            suggestedCategories?: string[];
            flags?: string[];
          };
          row.baseline = {
            approved: parsed.approved === true,
            adjustment: parsed.confidenceAdjustment ?? null,
            suggested: parsed.suggestedCategories ?? [],
            flags: parsed.flags ?? [],
            ms: out.ms,
            usd: cost,
          };
        } catch (error) {
          row.error = `${row.error ?? ""} baseline: ${String(error).slice(0, 200)}`;
        }
      }
      rows.push(row);
      appendJsonl(args.out, row);
    },
    () => !budget.open,
  );
  if (budget.stopped !== null) console.error(`stopped: ${budget.stopped}`);
  report(rows, budget.spent, baseBudget.spent);
};

export const report = (
  rows: readonly Row[],
  spent: number,
  baseSpent: number,
) => {
  const both = rows.filter(
    (r) => r.decider !== undefined && r.baseline !== undefined,
  );
  const pos = both.filter((r) => r.positive);
  const neg = both.filter((r) => !r.positive);
  console.log(
    `\n${both.length} scored (${pos.length} genuine, ${neg.length} negative)`,
  );
  console.log("| Policy | Accuracy | Genuine approved | Negatives approved |");
  console.log("|---|---|---|---|");
  const line = (label: string, approve: (r: Row) => boolean) => {
    const right = both.filter((r) => approve(r) === r.positive).length;
    const negApproved = neg.filter(approve);
    console.log(
      `| ${label} | ${pct(right, both.length)} | ${pos.filter(approve).length}/${pos.length} | ${negApproved.length}/${neg.length}${negApproved.length > 0 ? ` (${negApproved.map((r) => r.id).join(", ")})` : ""} |`,
    );
  };
  line("today's seam (`approved`)", (r) => r.baseline?.approved === true);
  for (const f of FLOORS)
    line(
      `decider, approve at p ≥ ${f}`,
      (r) => (r.decider?.pApprove ?? 0) >= f,
    );
  // Category F1 over genuine places: user's picks plus what each adds.
  const sum = (preds: (r: Row) => string[]) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const r of pos) {
      const s = f1([...new Set(preds(r))], r.truth);
      tp += s.tp;
      fp += s.fp;
      fn += s.fn;
    }
    const p = tp / (tp + fp);
    const rc = tp / (tp + fn);
    return `P ${(100 * p).toFixed(1)}% · R ${(100 * rc).toFixed(1)}% · F1 ${((200 * p * rc) / (p + rc)).toFixed(1)}`;
  };
  console.log(`\ncategory, user's picks alone: ${sum((r) => [...r.picked])}`);
  console.log(
    `category, today's seam (picks + suggested): ${sum((r) => [...r.picked, ...(r.baseline?.suggested ?? [])])}`,
  );
  for (const f of [0, 0.5, 0.7]) {
    console.log(
      `category, decider (picks + its choice at p ≥ ${f}): ${sum((r) => [...r.picked, ...((r.decider?.pCategory ?? 0) >= f && r.decider?.category ? [r.decider.category] : [])])}`,
    );
  }
  const classes = [...new Set(neg.map((r) => r.cls))];
  console.log(
    `\nnegatives by class, rejected (today / decider at 0.5 / decider's problem right):`,
  );
  for (const cls of classes) {
    const of = neg.filter((r) => r.cls === cls);
    console.log(
      `  ${cls}: ${of.filter((r) => !r.baseline?.approved).length}/${of.length} · ${of.filter((r) => (r.decider?.pApprove ?? 0) < 0.5).length}/${of.length} · ${of.filter((r) => r.decider?.problem === cls).length}/${of.length}`,
    );
  }
  console.log(
    `\np50: today ${p50(both.map((r) => r.baseline?.ms ?? 0))} ms, decider ${p50(both.map((r) => r.decider?.ms ?? 0))} ms`,
  );
  console.log(
    `spend: decider ${usd(spent)} (AI Studio), baseline ${usd(baseSpent)} (Vertex)`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
