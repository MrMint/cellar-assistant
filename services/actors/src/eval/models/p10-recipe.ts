/**
 * P10 · the recipe read's closed fields (decisions build, part C): recipe
 * type, category, and each ingredient line's base spirit and role. Does
 * `gemini-decision-1`, given the lines today's extraction transcribed, set
 * those fields better than the extraction itself does?
 *
 *   GEMINI_API_KEY=… bun src/eval/models/p10-recipe.ts --max-usd 0.05
 *     [--seed n] [--texts 40] [--no-photos] [--baseline-usd 0.8]
 *     [--out rows.jsonl] [--dry-run]
 *
 * Ground truth by construction: the script writes each recipe text itself
 * from seeded parts whose fields are known (L9): a spirit line knows its
 * `baseSpirit` and role, a mocktail has no spirit, a punch serves a crowd, a
 * shot is a shot. Food recipes are the `food` type with no spirit. Nine
 * legible Commons recipe cards (all food) add the photo path for `type`.
 *
 * Baseline: today's single extraction, production's prompt and schema
 * (`buildRecipeTextPrompt` / `buildRecipePhotoPrompt`, `RECIPE_PHOTO_SCHEMA`)
 * on the `high` model, `gemini-3.5-flash`. The decider is asked about the
 * lines that extraction transcribed, so both are scored on the same lines.
 *
 * Gate (part C): closed fields better than the single extraction by ≥ 3
 * points, else no part.
 */

import { existsSync, readFileSync } from "node:fs";
import {
  BASE_SPIRIT_KINDS,
  INGREDIENT_ROLES,
} from "@cellar-assistant/contracts";
import {
  buildRecipePhotoPrompt,
  buildRecipeTextPrompt,
  RECIPE_PHOTO_SCHEMA,
} from "../../lib/ai/prompts.ts";
import { decide, decisionBody, type Question } from "./decisions.ts";
import { probeImages } from "./fetch-probe-images.ts";
import {
  appendJsonl,
  arg,
  Budget,
  commonArgs,
  flag,
  imageBlock,
  p50,
  pct,
  pool,
  type Rng,
  rng,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const BASELINE_MODEL = "gemini-3.5-flash";
const NONE = "none";

type Line = {
  readonly text: string;
  /** The ingredient's own words, for matching the extraction's line. */
  readonly name: string;
  readonly spirit: string | null;
  readonly role: string | null;
};
export type RecipeCase = {
  readonly id: string;
  readonly text: string | null;
  readonly photo: string | null;
  readonly type: "cocktail" | "food";
  /** null where the truth is not by construction (the photos). */
  readonly category: string | null;
  readonly lines: readonly Line[];
};

const SPIRITS: readonly [string, string][] = [
  ["London dry gin", "gin"],
  ["gin", "gin"],
  ["vodka", "vodka"],
  ["white rum", "rum"],
  ["aged rum", "rum"],
  ["cachaça", "cachaca"],
  ["blanco tequila", "tequila"],
  ["reposado tequila", "tequila"],
  ["mezcal", "mezcal"],
  ["bourbon", "bourbon"],
  ["rye whiskey", "rye"],
  ["blended scotch", "scotch"],
  ["Islay scotch", "scotch"],
  ["Irish whiskey", "irish_whiskey"],
  ["Japanese whisky", "whiskey"],
  ["cognac", "brandy"],
  ["apple brandy", "brandy"],
  ["pisco", "pisco"],
  ["soju", "soju"],
];
const MODIFIERS = [
  "sweet vermouth",
  "dry vermouth",
  "Cointreau",
  "triple sec",
  "Campari",
  "Aperol",
  "maraschino liqueur",
  "Green Chartreuse",
  "coffee liqueur",
  "elderflower liqueur",
];
const SWEETENERS = [
  "simple syrup",
  "honey syrup",
  "demerara syrup",
  "agave syrup",
  "orgeat",
  "grenadine",
];
const ACIDS = ["fresh lime juice", "fresh lemon juice", "grapefruit juice"];
const BITTERS = ["Angostura bitters", "orange bitters", "Peychaud's bitters"];
const MIXERS = ["soda water", "tonic water", "ginger beer", "cola", "prosecco"];
const GARNISHES = [
  "lime wheel",
  "orange twist",
  "lemon twist",
  "mint sprig",
  "cocktail cherry",
];
const JUICES = ["orange juice", "pineapple juice", "cranberry juice"];

const NAMES = [
  "Porch Light",
  "Late Bus",
  "Copper Hour",
  "Second Wind",
  "Low Tide",
  "Garden Gate",
  "Night Shift",
  "Old Habit",
  "Quiet Harbour",
  "Red Kite",
  "Paper Moon",
  "Fog Lifter",
];

const amount = (r: Rng, big: boolean): string =>
  big
    ? r.pick(["2 oz", "1½ oz", "60 ml", "50 ml", "1 3/4 oz"])
    : r.pick(["¾ oz", "½ oz", "1 oz", "20 ml", "15 ml", "1 tsp"]);

const drink = (
  r: Rng,
  category: "cocktail" | "mocktail" | "punch" | "shot",
): { title: string; lines: Line[]; method: string } => {
  const lines: Line[] = [];
  const add = (
    name: string,
    qty: string,
    spirit: string | null,
    role: string,
  ) => lines.push({ text: `${qty} ${name}`, name, spirit, role });
  const scale = category === "punch" ? 8 : 1;
  const qty = (big: boolean) =>
    scale === 1
      ? amount(r, big)
      : r.pick(["2 cups", "750 ml", "1 bottle", "3 cups"]);
  if (category !== "mocktail") {
    const [name, spirit] = r.pick(SPIRITS);
    add(name, category === "shot" ? "1 oz" : qty(true), spirit, "base");
    if (r.next() < 0.3 && category === "cocktail") {
      const [name2, spirit2] = r.pick(SPIRITS);
      if (name2 !== name) add(name2, amount(r, false), spirit2, "base");
    }
    if (r.next() < 0.6) add(r.pick(MODIFIERS), qty(false), null, "modifier");
  } else {
    add(r.pick(JUICES), qty(true), null, "mixer");
  }
  if (category !== "shot" || r.next() < 0.5) {
    add(r.pick(ACIDS), qty(false), null, "acid");
    add(r.pick(SWEETENERS), qty(false), null, "sweetener");
  }
  if (r.next() < 0.4) add(r.pick(BITTERS), "2 dashes", null, "bitters");
  if (category !== "shot" && r.next() < 0.5) {
    add(
      r.pick(MIXERS),
      category === "punch" ? "1 litre" : "top with",
      null,
      "mixer",
    );
  }
  if (category !== "shot") add(r.pick(GARNISHES), "", null, "garnish");
  const name = r.pick(NAMES);
  const title =
    category === "punch"
      ? `${name} Punch (serves 12)`
      : category === "shot"
        ? `${name} Shooter`
        : category === "mocktail"
          ? `${name} (alcohol-free)`
          : name;
  const method =
    category === "punch"
      ? "Combine everything but the garnish in a punch bowl over a big block of ice. Ladle into cups and garnish."
      : category === "shot"
        ? "Shake hard with ice and strain into two shot glasses. Shoot it."
        : r.pick([
            "Shake with ice, double strain into a chilled coupe, garnish.",
            "Build over ice in a highball, stir gently, top up and garnish.",
            "Stir with ice until very cold, strain into a rocks glass over a big cube, garnish.",
          ]);
  return {
    title,
    lines: lines.map((l) => ({ ...l, text: l.text.trim() })),
    method,
  };
};

const FOODS: readonly { title: string; lines: string[]; method: string }[] = [
  {
    title: "Weeknight lemon pasta",
    lines: [
      "200 g spaghetti",
      "2 lemons, zested and juiced",
      "40 g butter",
      "50 g parmesan",
      "black pepper",
    ],
    method:
      "Boil the pasta. Melt the butter with the zest, toss in the pasta, juice and cheese with a splash of pasta water.",
  },
  {
    title: "Banana bread",
    lines: [
      "3 ripe bananas",
      "75 g melted butter",
      "150 g sugar",
      "1 egg",
      "1 tsp baking soda",
      "190 g flour",
    ],
    method: "Mash the bananas, stir in the rest, bake at 175 °C for an hour.",
  },
  {
    title: "Beer-braised onions",
    lines: [
      "4 onions, sliced",
      "1 bottle brown ale",
      "2 tbsp butter",
      "1 tsp thyme",
      "salt",
    ],
    method:
      "Soften the onions in butter for 20 minutes, add the ale and thyme and simmer until jammy.",
  },
  {
    title: "Red wine beef stew",
    lines: [
      "1 kg beef chuck",
      "500 ml red wine",
      "2 carrots",
      "1 onion",
      "2 tbsp tomato paste",
      "500 ml stock",
    ],
    method:
      "Brown the beef, soften the veg, add paste, wine and stock and braise for 3 hours.",
  },
  {
    title: "Overnight oats",
    lines: [
      "50 g rolled oats",
      "150 ml milk",
      "1 tbsp chia seeds",
      "1 tsp honey",
      "handful of berries",
    ],
    method: "Stir together in a jar and leave in the fridge overnight.",
  },
  {
    title: "Garlic green beans",
    lines: [
      "300 g green beans",
      "2 cloves garlic",
      "1 tbsp olive oil",
      "pinch of chilli flakes",
      "lemon wedge",
    ],
    method:
      "Blanch the beans, then fry with garlic and chilli for two minutes. Squeeze over lemon.",
  },
  {
    title: "Chocolate mug cake",
    lines: [
      "4 tbsp flour",
      "3 tbsp sugar",
      "2 tbsp cocoa",
      "3 tbsp milk",
      "2 tbsp oil",
    ],
    method: "Whisk in a mug and microwave for 90 seconds.",
  },
  {
    title: "Tomato soup",
    lines: [
      "1 kg tomatoes",
      "1 onion",
      "2 cloves garlic",
      "750 ml stock",
      "splash of cream",
    ],
    method:
      "Roast the tomatoes, onion and garlic, blend with the stock and finish with cream.",
  },
  {
    title: "Sake-steamed clams",
    lines: [
      "500 g clams",
      "100 ml sake",
      "1 tbsp butter",
      "1 spring onion",
      "soy sauce",
    ],
    method:
      "Steam the clams in the sake with a lid on until they open, swirl in butter and soy.",
  },
  {
    title: "Pancakes",
    lines: [
      "200 g flour",
      "2 eggs",
      "300 ml milk",
      "1 tbsp sugar",
      "pinch of salt",
      "butter for the pan",
    ],
    method:
      "Whisk to a smooth batter and cook ladlefuls in a hot buttered pan.",
  },
];

const render = (
  r: Rng,
  title: string,
  lines: readonly Line[],
  method: string,
): string => {
  const style = r.int(3);
  if (style === 0) {
    return `${title}\n\nIngredients:\n${lines.map((l) => `- ${l.text}`).join("\n")}\n\nMethod: ${method}`;
  }
  if (style === 1) {
    return `${title.toUpperCase()}\n${lines.map((l) => l.text).join("\n")}\n${method}`;
  }
  return `ok so the ${title.toLowerCase()} — you need ${lines
    .map((l) => l.text)
    .join(", ")}. ${method}`;
};

export const buildCases = (seed: number, texts: number): RecipeCase[] => {
  const r = rng(seed);
  const cases: RecipeCase[] = [];
  const nFood = Math.round(texts / 4);
  for (let i = 0; i < texts - nFood; i++) {
    const category = r.pick([
      "cocktail",
      "cocktail",
      "cocktail",
      "mocktail",
      "punch",
      "shot",
    ] as const);
    const d = drink(r, category);
    cases.push({
      id: `text_${String(i).padStart(3, "0")}`,
      text: render(r, d.title, d.lines, d.method),
      photo: null,
      type: "cocktail",
      category,
      lines: d.lines,
    });
  }
  for (let i = 0; i < nFood; i++) {
    const f = FOODS[i % FOODS.length] ?? FOODS[0];
    if (f === undefined) break;
    const lines = f.lines.map((text) => ({
      text,
      name: text,
      spirit: null,
      role: null,
    }));
    cases.push({
      id: `food_${String(i).padStart(3, "0")}`,
      text: render(r, f.title, lines, f.method),
      photo: null,
      type: "food",
      category: null,
      lines,
    });
  }
  return cases;
};

/** The nine legible Commons recipe cards (all food), by manifest file. */
const FOOD_PHOTOS = [
  "recipe_006.jpg",
  "recipe_011.jpg",
  "recipe_013.jpg",
  "recipe_015.jpg",
  "recipe_016.jpg",
  "recipe_023.jpg",
  "recipe_024.jpg",
  "recipe_027.jpg",
  "recipe_028.jpg",
];

const photoCases = (): RecipeCase[] => {
  const byFile = new Map(probeImages("RECIPE").map((p) => [p.file, p.path]));
  return FOOD_PHOTOS.flatMap((file) => {
    const path = byFile.get(file) ?? byFile.get(file.replace(".jpg", ".png"));
    if (path === undefined || !existsSync(path)) return [];
    return [
      {
        id: file,
        text: null,
        photo: path,
        type: "food" as const,
        category: null,
        lines: [],
      },
    ];
  });
};

/** Lower-case word sets, for matching an extracted line to a true one. */
const wordsOf = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z']+/)
      .filter(
        (w) =>
          w.length > 1 &&
          !["oz", "ml", "tsp", "tbsp", "of", "the", "fresh", "with"].includes(
            w,
          ),
      ),
  );
const overlap = (a: string, b: string): number => {
  const x = wordsOf(a);
  const y = wordsOf(b);
  if (x.size === 0 || y.size === 0) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.max(x.size, y.size);
};

type Extracted = {
  name: string;
  baseSpirit: string | null;
  role: string | null;
};

const ROLE_HELP: Readonly<Record<string, string>> = {
  base: "the main spirit the drink is built on",
  modifier: "a liqueur, vermouth or fortified wine that shapes the base",
  sweetener: "a syrup, sugar or honey",
  acid: "citrus juice or another sour",
  bitters: "bitters, by the dash",
  mixer: "a lengthener: soda, tonic, juice, wine to top",
  garnish: "a garnish",
  other: "anything else (an egg white, cream, a food ingredient)",
};

export const questionsFor = (
  lines: readonly string[],
): Record<string, Question> => {
  const q: Record<string, Question> = {
    recipe_type: {
      type: "choice",
      instructions:
        "What does this recipe make? cocktail: a drink you mix and pour. " +
        "food: something you cook, bake or eat.",
      criteria: { cocktail: "A drink.", food: "Food." },
    },
    category: {
      type: "choice",
      instructions:
        "If it makes a drink, which kind? other if it is food or none fits.",
      criteria: {
        cocktail: "A mixed drink with alcohol, for one or two.",
        mocktail: "A mixed drink with no alcohol.",
        punch: "A large batch for a crowd, served from a bowl or pitcher.",
        shot: "A small drink served in a shot glass and drunk in one go.",
        other: "Food, or a drink that is none of these.",
      },
    },
  };
  lines.forEach((line, i) => {
    q[`spirit_${i}`] = {
      type: "choice",
      instructions: `Ingredient line ${i + 1}: "${line}". If this line is a spirit, which one? none if it is not a spirit (a liqueur, vermouth, wine, beer, juice, syrup, food).`,
      criteria: {
        ...Object.fromEntries(
          BASE_SPIRIT_KINDS.map((k) => [k, k.replace(/_/g, " ")]),
        ),
        [NONE]: "Not a spirit.",
      },
    };
    q[`role_${i}`] = {
      type: "choice",
      instructions: `Ingredient line ${i + 1}: "${line}". What role does it play in the recipe?`,
      criteria: Object.fromEntries(
        INGREDIENT_ROLES.map((k) => [k, ROLE_HELP[k] ?? k]),
      ),
    };
  });
  return q;
};

type Row = {
  id: string;
  type: string;
  category: string | null;
  baseline?: {
    legible: boolean;
    type: string | null;
    category: string | null;
    lines: Extracted[];
    ms: number;
    usd: number;
  };
  decider?: {
    type: string;
    category: string;
    spirits: string[];
    roles: string[];
    ms: number;
    usd: number;
  };
  /** For each true line, the index of the extracted line matched to it, or -1. */
  match?: number[];
  lines: Line[];
  error?: string;
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.05 });
  const baselineUsd = Number(arg("baseline-usd") ?? "0.8");
  const cases = [
    ...buildCases(args.seed, Number(arg("texts") ?? "40")),
    ...(flag("no-photos") ? [] : photoCases()),
  ].slice(0, args.limit);
  console.error(
    `${cases.length} recipes (${cases.filter((c) => c.photo !== null).length} photos)`,
  );
  if (args.dryRun) {
    const c = cases[0];
    if (c === undefined) return;
    console.log(c.text);
    console.log(
      JSON.stringify(
        decisionBody(
          [{ type: "text", text: c.text ?? "" }],
          questionsFor(c.lines.slice(0, 2).map((l) => l.text)),
        ),
        null,
        2,
      ).slice(0, 2500),
    );
    console.log(
      `estimate: decider ${cases.length} × ~3,000 tokens ≈ ${usd((cases.length * 3000 * 0.1) / 1e6)}; ` +
        `baseline ${cases.length} × ~$0.015 on Vertex ≈ ${usd(cases.length * 0.015)}`,
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const baseBudget = new Budget(baselineUsd);
  const rows: Row[] = [];
  await pool(
    cases,
    args.concurrency,
    async (c) => {
      const row: Row = {
        id: c.id,
        type: c.type,
        category: c.category,
        lines: [...c.lines],
      };
      // 1. Today's single extraction.
      try {
        const out = await generate(
          { model: BASELINE_MODEL },
          c.photo === null
            ? {
                prompt: buildRecipeTextPrompt(c.text ?? "", null),
                schema: RECIPE_PHOTO_SCHEMA,
              }
            : {
                prompt: buildRecipePhotoPrompt(null),
                images: [new Uint8Array(readFileSync(c.photo))],
                schema: RECIPE_PHOTO_SCHEMA,
              },
        );
        const cost = costUsd(BASELINE_MODEL, out.usage);
        baseBudget.add(cost);
        const parsed = JSON.parse(out.text) as {
          recipeIsLegible?: boolean;
          type?: string;
          groupCategory?: string;
          ingredients?: { name?: string; baseSpirit?: string; role?: string }[];
        };
        row.baseline = {
          legible: parsed.recipeIsLegible === true,
          type: parsed.type ?? null,
          category: parsed.groupCategory ?? null,
          lines: (parsed.ingredients ?? []).map((i) => ({
            name: i.name ?? "",
            baseSpirit: i.baseSpirit ?? null,
            role: i.role ?? null,
          })),
          ms: out.ms,
          usd: cost,
        };
      } catch (error) {
        row.error = `baseline: ${String(error).slice(0, 200)}`;
      }
      // 2. The decider, on the lines that extraction transcribed.
      const extracted = row.baseline?.lines.map((l) => l.name) ?? [];
      try {
        const input =
          c.photo === null
            ? [{ type: "text" as const, text: c.text ?? "" }]
            : [imageBlock(c.photo, "medium")];
        const result = await decide(input, questionsFor(extracted));
        budget.add(result.usd);
        const pickOf = (key: string) => {
          const a = result.answers[key];
          return a?.type === "choice" ? a.choice : "";
        };
        row.decider = {
          type: pickOf("recipe_type"),
          category: pickOf("category"),
          spirits: extracted.map((_, i) => pickOf(`spirit_${i}`)),
          roles: extracted.map((_, i) => pickOf(`role_${i}`)),
          ms: result.ms,
          usd: result.usd,
        };
      } catch (error) {
        budget.fail(error);
        row.error = `${row.error ?? ""} decider: ${String(error).slice(0, 200)}`;
      }
      row.match = c.lines.map((line) => {
        let best = -1;
        let bestScore = 0.34;
        extracted.forEach((name, i) => {
          const s = overlap(line.name, name);
          if (s > bestScore) {
            best = i;
            bestScore = s;
          }
        });
        return best;
      });
      rows.push(row);
      appendJsonl(args.out, row);
    },
    () => !budget.open || !baseBudget.open,
  );
  if (budget.stopped !== null)
    console.error(`decider stopped: ${budget.stopped}`);
  if (baseBudget.stopped !== null)
    console.error(`baseline stopped: ${baseBudget.stopped}`);
  report(rows, budget.spent, baseBudget.spent);
};

export const report = (
  rows: readonly Row[],
  spent: number,
  baseSpent: number,
) => {
  const done = rows.filter(
    (r) => r.baseline !== undefined && r.decider !== undefined,
  );
  const tally = { base: 0, dec: 0, n: 0 };
  const field = (label: string, pairs: [boolean, boolean][]) => {
    const b = pairs.filter((p) => p[0]).length;
    const d = pairs.filter((p) => p[1]).length;
    tally.base += b;
    tally.dec += d;
    tally.n += pairs.length;
    console.log(
      `| ${label} | ${pairs.length} | ${pct(b, pairs.length)} | ${pct(d, pairs.length)} |`,
    );
  };
  console.log(`\n${done.length} recipes scored`);
  console.log("| Field | n | Single extraction | Decider |");
  console.log("|---|---|---|---|");
  field(
    "recipe type",
    done.map((r) => [r.baseline?.type === r.type, r.decider?.type === r.type]),
  );
  const drinks = done.filter((r) => r.category !== null);
  field(
    "category (drinks; an omitted groupCategory is wrong)",
    drinks.map((r) => [
      r.baseline?.category === r.category,
      r.decider?.category === r.category,
    ]),
  );
  const linePairs = (key: "spirit" | "role"): [boolean, boolean][] =>
    done.flatMap((r) =>
      r.lines
        .map((line, i) => ({ line, j: r.match?.[i] ?? -1 }))
        .filter(
          ({ line, j }) => j >= 0 && (key === "spirit" || line.role !== null),
        )
        .map(({ line, j }) => {
          const truth = key === "spirit" ? (line.spirit ?? NONE) : line.role;
          const ext = r.baseline?.lines[j];
          const base =
            key === "spirit" ? (ext?.baseSpirit ?? NONE) : (ext?.role ?? null);
          const dec =
            key === "spirit" ? r.decider?.spirits[j] : r.decider?.roles[j];
          return [base === truth, dec === truth] as [boolean, boolean];
        }),
    );
  field("base spirit per line (none when not a spirit)", linePairs("spirit"));
  field("role per line (drinks)", linePairs("role"));
  console.log(
    `| **all closed fields** | ${tally.n} | ${pct(tally.base, tally.n)} | ${pct(tally.dec, tally.n)} |`,
  );
  const matched = done.flatMap((r) => r.match ?? []);
  console.log(
    `\nlines matched to an extracted line: ${pct(matched.filter((j) => j >= 0).length, matched.length)}`,
  );
  const cat = drinks.filter((r) => r.baseline?.category !== null);
  console.log(
    `category where the extraction gave one: extraction ${pct(cat.filter((r) => r.baseline?.category === r.category).length, cat.length)}, decider ${pct(cat.filter((r) => r.decider?.category === r.category).length, cat.length)} (n=${cat.length})`,
  );
  console.log(
    `p50: extraction ${p50(done.map((r) => r.baseline?.ms ?? 0))} ms, decider ${p50(done.map((r) => r.decider?.ms ?? 0))} ms`,
  );
  console.log(
    `spend: decider ${usd(spent)} (AI Studio), extraction ${usd(baseSpent)} (Vertex)`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
