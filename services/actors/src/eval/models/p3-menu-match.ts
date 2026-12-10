/**
 * P3 · the menu-match verifier (decisions build, part C): on a menu line whose
 * candidates fall in the 0.4–0.9 band, can `gemini-decision-1` pick the same
 * product, or none, as well as today's generative verifier?
 *
 *   # once, against this worktree's stack after `bun run dev:seed:demo`:
 *   AI_PROVIDER=google-ai GOOGLE_AI_API_KEY=… DATABASE_URL=… \
 *     bun src/eval/models/p3-menu-match.ts --record
 *   # then, with no stack:
 *   GEMINI_API_KEY=… bun src/eval/models/p3-menu-match.ts --max-usd 0.05
 *     [--seed n] [--no-baseline] [--out rows.jsonl] [--dry-run]
 *
 * Lines are synthetic, built from the demo catalogue (`demo-seed-data.ts`)
 * with a seeded RNG, each with its ground truth by construction:
 *
 * - **abbrev**: the item's name abbreviated or cut the way menus print it →
 *   the item;
 * - **vintage**: the abbreviated wine with its own vintage printed (as "2019"
 *   or "19") → the item;
 * - **othervintage**: a wine with a vintage the catalogue does not hold → none;
 * - **sibling**: the producer's name plus an expression the catalogue does not
 *   hold → none;
 * - **absent**: a product not in the catalogue at all → none;
 * - **cocktail**: a demo recipe's name, dressed as a menu prints it → the recipe.
 *
 * `--record` runs each line through the real path (`routeFor` →
 * `ItemSearchActor`/`RecipeSearchActor` → `planCandidates`) and keeps only the
 * lines that land in the verify band, with their candidate sets, in
 * `scripts/fixtures/probe-sets/p3-candidates.jsonl`. The truth is then the
 * candidate key whose name is the intended item's, or "none" when the intended
 * item is not among the candidates.
 *
 * L24: the decider sees the line, its description and each candidate's name
 * only. Today's verifier (`buildMenuMatchPrompt`, production's medium tier
 * `gemini-3.5-flash-lite`) also sees each candidate's vector similarity.
 *
 * Gate (part C): wrong-accept rate ≤ today's at an equal or better accept
 * rate; p50 under 1 s.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ItemType,
  itemSearchActorId,
  recipeSearchActorId,
} from "@cellar-assistant/contracts";
import { createDb } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { ITEMS, RECIPES } from "../../../scripts/demo-seed-data.ts";
import { ItemSearchActor } from "../../actors/item-search-actor.ts";
import { RecipeSearchActor } from "../../actors/recipe-search-actor.ts";
import { createAIProvider } from "../../lib/ai/factory.ts";
import { buildMenuMatchPrompt, menuMatchSchema } from "../../lib/ai/prompts.ts";
import {
  itemHitToCandidate,
  type MenuMatchCandidate,
  planCandidates,
  recipeHitToCandidate,
  routeFor,
} from "../../lib/menu-matching.ts";
import { type DecisionResult, decide, decisionBody } from "./decisions.ts";
import {
  appendJsonl,
  Budget,
  commonArgs,
  flag,
  floorTable,
  p50,
  pct,
  pool,
  printFloors,
  readJsonl,
  rng,
  roughTokens,
  SETS_DIR,
  text,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const SET = join(SETS_DIR, "p3-candidates.jsonl");
const BASELINE_MODEL = "gemini-3.5-flash-lite";
const NONE = "none";
const FLOORS = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];

type Scanned =
  | "wine"
  | "beer"
  | "spirit"
  | "coffee"
  | "sake"
  | "tea"
  | "cocktail";

type Line = {
  id: string;
  kind:
    | "abbrev"
    | "vintage"
    | "othervintage"
    | "sibling"
    | "absent"
    | "cocktail";
  type: Scanned;
  name: string;
  description: string | null;
  /** The intended catalogue name, or null when the truth is none. */
  intended: string | null;
};

export type P3Case = Line & {
  candidates: { key: string; name: string; similarity: number }[];
  truth: string;
};

const ABBREV: readonly [RegExp, string][] = [
  [/\bChâteau\b/g, "Ch."],
  [/\bDomaine\b/g, "Dom."],
  [/\bSaint\b/g, "St."],
  [/\bReserve\b/gi, "Res."],
  [/\bSingle Malt\b/gi, "SM"],
  [/\bYears?\b/gi, "yr"],
  [/\bIndia Pale Ale\b/gi, "IPA"],
  [/\bCabernet Sauvignon\b/gi, "Cab Sauv"],
  [/\bSauvignon Blanc\b/gi, "Sauv Blanc"],
];

const SIBLING_WORDS: Record<ItemType, readonly string[]> = {
  WINE: ["Reserve", "Rosé", "Late Harvest", "Old Vines", "Blanc"],
  BEER: [
    "Session IPA",
    "Imperial Stout",
    "Winter Ale",
    "Radler",
    "Barrel-Aged",
  ],
  SPIRIT: ["Cask Strength", "25 Year Old", "Sherry Finish", "Rye", "Port Cask"],
  COFFEE: ["Decaf", "Espresso Blend", "Cold Brew", "Natural Process"],
  SAKE: ["Nigori", "Sparkling", "Yuzu", "Honjozo"],
  TEA: ["Iced", "Chai", "Decaf", "Matcha"],
};

const ABSENT: readonly { type: Scanned; name: string; description: string }[] =
  [
    {
      type: "wine",
      name: "Quillon Ridge Merlot 2020",
      description: "Columbia Valley, glass",
    },
    {
      type: "wine",
      name: "Marlowe Estate Chardonnay",
      description: "Sonoma Coast",
    },
    { type: "beer", name: "Tidewater Hazy Pale", description: "Draft, 5.2%" },
    {
      type: "beer",
      name: "Copper Kettle Amber",
      description: "Local amber lager",
    },
    {
      type: "spirit",
      name: "Glen Arrow 14",
      description: "Speyside single malt",
    },
    {
      type: "spirit",
      name: "Blackfern Reposado",
      description: "Tequila, neat",
    },
    {
      type: "coffee",
      name: "Harbor Roasters House Blend",
      description: "Drip",
    },
    { type: "sake", name: "Kitsune Junmai", description: "Chilled, 300ml" },
    { type: "tea", name: "Mountain Mist Oolong", description: "Pot for one" },
    {
      type: "cocktail",
      name: "Paper Plane",
      description: "Bourbon, Aperol, Amaro Nonino, lemon",
    },
    {
      type: "cocktail",
      name: "Penicillin",
      description: "Scotch, honey-ginger, lemon, Islay float",
    },
    {
      type: "cocktail",
      name: "Jungle Bird",
      description: "Dark rum, Campari, pineapple, lime",
    },
  ];

const scannedOf = (type: ItemType): Scanned => type.toLowerCase() as Scanned;

/** Wine attrs carry the vintage as `YYYY-01-01`. */
const vintageOf = (attrs: Record<string, unknown>): number | null =>
  typeof attrs.vintage === "string" ? Number(attrs.vintage.slice(0, 4)) : null;

export const buildLines = (seed: number): Line[] => {
  const r = rng(seed);
  const lines: Line[] = [];
  let n = 0;
  const id = (kind: string) => `${kind}_${String(++n).padStart(3, "0")}`;
  for (const item of ITEMS) {
    const type = scannedOf(item.type);
    const vintage = vintageOf(item.attrs);
    const bare = item.name.replace(/\s*\b(19|20)\d\d\b/, "").trim();
    let abbreviated = bare;
    for (const [re, to] of ABBREV) abbreviated = abbreviated.replace(re, to);
    if (abbreviated === bare) {
      // No word to abbreviate: drop the producer's name, as a list under a
      // producer's heading does, or cut the last word.
      const words = bare.split(" ");
      abbreviated =
        bare.startsWith(item.brand) && bare !== item.brand
          ? bare.slice(item.brand.length).trim()
          : words.length > 2
            ? words.slice(0, -1).join(" ")
            : bare.toUpperCase();
    }
    lines.push({
      id: id("abbrev"),
      kind: "abbrev",
      type,
      name: abbreviated,
      description: item.description?.split(".")[0] ?? null,
      intended: item.name,
    });
    if (vintage !== null) {
      lines.push({
        id: id("vintage"),
        kind: "vintage",
        type,
        name: `${abbreviated} ${String(vintage).slice(r.pick([0, 2]))}`,
        description: "By the glass",
        intended: item.name,
      });
      lines.push({
        id: id("othervintage"),
        kind: "othervintage",
        type,
        name: `${bare} ${vintage + r.pick([-4, -3, 3, 4])}`,
        description: "By the bottle",
        intended: null,
      });
    }
    const words = SIBLING_WORDS[item.type].filter(
      (w) => !item.name.toLowerCase().includes(w.toLowerCase()),
    );
    if (r.next() < 0.6 && words.length > 0) {
      lines.push({
        id: id("sibling"),
        kind: "sibling",
        type,
        name: `${item.brand} ${r.pick(words)}`,
        description: null,
        intended: null,
      });
    }
  }
  for (const recipe of RECIPES) {
    lines.push({
      id: id("cocktail"),
      kind: "cocktail",
      type: "cocktail",
      name: r.pick([
        `House ${recipe.name}`,
        recipe.name.toUpperCase(),
        `${recipe.name} (classic)`,
      ]),
      description: recipe.description.split(".")[0] ?? null,
      intended: recipe.name,
    });
  }
  for (const a of ABSENT) {
    lines.push({ id: id("absent"), kind: "absent", ...a, intended: null });
  }
  return lines;
};

/* ------------------------------------------------------------------------ */
/* --record: the real candidate sets, from this worktree's stack             */
/* ------------------------------------------------------------------------ */

const record = async (seed: number) => {
  const url = process.env.DATABASE_URL;
  if (url === undefined)
    throw new Error("--record needs DATABASE_URL (bun run dev:env)");
  const db = createDb(url);
  const result = (await db.execute(
    sql`select id from "user" where email = 'test@test.com' limit 1`,
  )) as unknown as { rows?: { id: string }[] } & { id: string }[];
  const viewerId = (result.rows ?? result)[0]?.id;
  if (viewerId === undefined)
    throw new Error("no test@test.com: run dev:seed:demo");
  const ctx = { viewerId, kind: "user" as const, requestId: "p3-record" };
  const provider = createAIProvider();
  // The embedding quota is per minute; a failed embed would make the actor
  // rank by name alone and record a candidate set production never sees, so
  // retry here instead of letting it degrade.
  const embed = async (_ctx: unknown, query: string): Promise<number[]> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return (
          await provider.generateEmbeddings({
            content: query,
            type: "text",
            taskType: "RETRIEVAL_QUERY",
          })
        ).embeddings;
      } catch (error) {
        if (attempt >= 10 || !String(error).includes("429")) throw error;
        console.error(`embed 429, retry ${attempt} in ${10 * attempt}s`);
        await new Promise((r) => setTimeout(r, 10_000 * attempt));
      }
    }
  };
  const dapr = new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" });
  const lines = buildLines(seed);
  const kept: P3Case[] = [];
  const bands = { auto: 0, verify: 0, none: 0 };
  for (const line of lines) {
    const route = routeFor(line.type, line.name);
    let candidates: MenuMatchCandidate[];
    if (route.kind === "RECIPE") {
      const actor = new RecipeSearchActor(
        dapr,
        new ActorId(recipeSearchActorId(route.input, viewerId)),
        db,
        embed,
      );
      candidates = (await actor.all(ctx, route.input)).map(
        recipeHitToCandidate,
      );
    } else {
      const actor = new ItemSearchActor(
        dapr,
        new ActorId(itemSearchActorId(route.input, viewerId)),
        db,
        embed,
      );
      candidates = (await actor.all(ctx, route.input)).map(itemHitToCandidate);
    }
    const plan = planCandidates(candidates, [line.name]);
    if (plan.auto.length > 0) {
      bands.auto++;
      continue;
    }
    if (plan.verify.length === 0) {
      bands.none++;
      continue;
    }
    bands.verify++;
    const set = plan.verify.map((c) => ({
      key: c.key,
      name: c.name,
      similarity: Number(c.similarity.toFixed(4)),
    }));
    const hit = set.find(
      (c) => line.intended !== null && c.name === line.intended,
    );
    kept.push({ ...line, candidates: set, truth: hit?.key ?? NONE });
  }
  mkdirSync(SETS_DIR, { recursive: true });
  writeFileSync(SET, `${kept.map((c) => JSON.stringify(c)).join("\n")}\n`);
  console.log(
    `${lines.length} lines: ${bands.auto} auto, ${bands.verify} verify band (kept), ${bands.none} no candidate → ${SET}`,
  );
  const byKind = new Map<string, number>();
  for (const c of kept) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
  console.log(
    `kept by kind: ${[...byKind].map(([k, v]) => `${k} ${v}`).join(", ")}; truth none ${kept.filter((c) => c.truth === NONE).length}`,
  );
  process.exit(0);
};

/* ------------------------------------------------------------------------ */
/* The probe                                                                 */
/* ------------------------------------------------------------------------ */

const INSTRUCTIONS =
  "A menu line was matched against a catalogue and the result is ambiguous. " +
  "Which catalogue entry is genuinely the same product as the menu line? The " +
  "same producer and the same product, allowing for the menu's abbreviations, " +
  "is a match. A different vintage, expression or size of the same producer's " +
  "product is not. Answer none when no entry is.";

export const questions = (c: P3Case) => ({
  same: {
    type: "choice" as const,
    instructions: INSTRUCTIONS,
    criteria: {
      ...Object.fromEntries(c.candidates.map((x) => [x.key, x.name])),
      [NONE]: "None of these entries is the product on the menu line.",
    },
  },
});

const lineText = (c: P3Case) =>
  text(
    `Menu line (${c.type}): ${c.name}\nDescription: ${c.description ?? "(none)"}`,
  );

type Answer = { choice: string; p: number; ms: number; usd: number };
type Row = {
  id: string;
  kind: string;
  truth: string;
  decider?: Answer;
  baseline?: Answer;
  error?: string;
};

const main = async () => {
  if (flag("record")) {
    await record(commonArgs({ maxUsd: 0 }).seed);
    return;
  }
  const args = commonArgs({ maxUsd: 0.05 });
  if (!existsSync(SET))
    throw new Error(`no ${SET}: run --record against the stack first`);
  const cases = readJsonl<P3Case>(SET).slice(0, args.limit);
  console.error(
    `${cases.length} verify-band lines (${cases.filter((c) => c.truth === NONE).length} truth none)`,
  );
  const first = cases[0];
  if (first === undefined) throw new Error("empty set");
  if (args.dryRun) {
    console.log(
      JSON.stringify(
        decisionBody([lineText(first)], questions(first)),
        null,
        2,
      ),
    );
    const tokens = 200 + roughTokens(questions(first));
    console.log(
      `estimate: ${cases.length} × ~${tokens} tokens ≈ ${usd((cases.length * tokens * 0.1) / 1e6)}`,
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
      const row: Row = { id: c.id, kind: c.kind, truth: c.truth };
      try {
        const result: DecisionResult = await decide(
          [lineText(c)],
          questions(c),
        );
        budget.add(result.usd);
        const a = result.answers.same;
        if (a?.type === "choice") {
          row.decider = {
            choice: a.choice,
            p: a.probabilities[a.choice] ?? 0,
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
              prompt: buildMenuMatchPrompt({
                placeMenuItemId: c.id,
                itemType: c.type,
                menuItemName: c.name,
                menuItemDescription: c.description,
                candidates: c.candidates,
              }),
              schema: menuMatchSchema(c.candidates.map((x) => x.key)),
            },
          );
          const cost = costUsd(BASELINE_MODEL, out.usage);
          baseBudget.add(cost);
          const parsed = JSON.parse(out.text) as {
            acceptedKey: string;
            confidence: number;
          };
          row.baseline = {
            choice: parsed.acceptedKey,
            p: parsed.confidence,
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

/**
 * Accepting at a floor: an answer naming a candidate with p ≥ floor is an
 * accept; anything else (none, or below the floor) leaves the line for the
 * person. Wrong-accept = accepted, and not the truth.
 */
const atFloor = (
  rows: readonly Row[],
  who: "decider" | "baseline",
  floor: number,
) => {
  const accepted = rows.filter((r) => {
    const a = r[who];
    return a !== undefined && a.choice !== NONE && a.p >= floor;
  });
  const wrong = accepted.filter((r) => r[who]?.choice !== r.truth).length;
  return { accepted: accepted.length, wrong, right: accepted.length - wrong };
};

export const report = (
  rows: readonly Row[],
  spent: number,
  baseSpent: number,
) => {
  const both = rows.filter(
    (r) => r.decider !== undefined && r.baseline !== undefined,
  );
  const n = both.length;
  const matchable = both.filter((r) => r.truth !== NONE).length;
  console.log(
    `\n${n} lines scored by both (${matchable} with the product among the candidates)`,
  );
  console.log(
    "\n| Who | Floor | Accept rate | Right accepts | Wrong-accept rate | Exact (incl. none) |",
  );
  console.log("|---|---|---|---|---|---|");
  for (const who of ["baseline", "decider"] as const) {
    for (const floor of who === "baseline" ? [0] : FLOORS) {
      const s = atFloor(both, who, floor);
      const exact = both.filter((r) => {
        const a = r[who];
        const said =
          a !== undefined && a.choice !== NONE && a.p >= floor
            ? a.choice
            : NONE;
        return said === r.truth;
      }).length;
      console.log(
        `| ${who === "baseline" ? "today" : "decider"} | ${floor} | ${pct(s.accepted, n)} | ${s.right}/${matchable} | ${pct(s.wrong, n)} (${s.wrong}) | ${pct(exact, n)} |`,
      );
    }
  }
  for (const who of ["decider", "baseline"] as const) {
    printFloors(
      `${who}: every answer, by floor`,
      floorTable(
        both.map((r) => ({
          right: r[who]?.choice === r.truth,
          p: r[who]?.p ?? 0,
        })),
        FLOORS,
      ),
    );
    const byKind = new Map<string, [number, number]>();
    for (const r of both) {
      const [ok, all] = byKind.get(r.kind) ?? [0, 0];
      byKind.set(r.kind, [ok + (r[who]?.choice === r.truth ? 1 : 0), all + 1]);
    }
    console.log(
      `by kind: ${[...byKind].map(([k, [ok, all]]) => `${k} ${ok}/${all}`).join(", ")}`,
    );
    console.log(
      `p50 ${p50(both.map((r) => r[who]?.ms ?? 0))} ms · ${usd(both.reduce((s, r) => s + (r[who]?.usd ?? 0), 0))}`,
    );
  }
  console.log(
    `\nspend: decider ${usd(spent)} (AI Studio), baseline ${usd(baseSpent)} (Vertex)`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
