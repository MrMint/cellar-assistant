/**
 * P8 · the duplicate check (decisions build, part C): shown a label photo and
 * a few catalogue items, can `gemini-decision-1` say which one it is, or that
 * none is?
 *
 *   GEMINI_API_KEY=… bun src/eval/models/p8-duplicate.ts --max-usd 0.1
 *     [--seed n] [--no-baseline] [--out rows.jsonl] [--dry-run]
 *
 * Ground truth by construction: every legible fixture label (`LABELLED`) gets
 * two candidate sets, built from its own record with a seeded RNG:
 *
 * - **present**: the true item plus 1–3 siblings of the same producer, each a
 *   different vintage, expression or variety of it;
 * - **absent**: 1–3 such siblings and not the item.
 *
 * Gate (part C): top-1 ≥ 90% when present; "none" ≥ 90% when absent;
 * precision ≥ 98% at p ≥ 0.9.
 *
 * Baseline: there is no duplicate check today, so the baseline is the nearest
 * seam's shape: production's medium model (`gemini-3.5-flash-lite`) shown the
 * photo with the menu-match rules and an enum of the keys plus "none".
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ItemType } from "@cellar-assistant/contracts";
import {
  LABELLED,
  type Label,
} from "../../../scripts/fixtures/corpus/labelled.ts";
import { type DecisionResult, decide, decisionBody } from "./decisions.ts";
import { photos } from "./label-bakeoff.ts";
import {
  appendJsonl,
  Budget,
  commonArgs,
  floorTable,
  imageBlock,
  LABEL_PHOTOS_DIR,
  p50,
  pct,
  pool,
  printFloors,
  type Rng,
  rng,
  roughTokens,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const BASELINE_MODEL = "gemini-3.5-flash-lite";
const NONE = "none";
const FLOORS = [0.5, 0.7, 0.8, 0.9, 0.95];

/** Expressions a sibling may swap in, per type: a different product of the same house. */
const EXPRESSIONS: Readonly<Record<ItemType, readonly string[]>> = {
  WINE: [
    "Cabernet Sauvignon",
    "Merlot",
    "Chardonnay",
    "Sauvignon Blanc",
    "Pinot Noir",
    "Syrah",
    "Malbec",
    "Riesling",
    "Rosé",
    "Reserva",
    "Gran Reserva",
  ],
  BEER: [
    "IPA",
    "Pale Ale",
    "Stout",
    "Porter",
    "Pilsner",
    "Lager",
    "Hefeweizen",
    "Amber Ale",
    "Double IPA",
    "Dunkel",
  ],
  SPIRIT: [
    "12 Year Old",
    "18 Year Old",
    "Cask Strength",
    "Reserve",
    "Small Batch",
    "Spiced",
    "Sloe Gin",
    "Single Barrel",
  ],
  COFFEE: [
    "Ethiopia Yirgacheffe",
    "Colombia Huila",
    "Decaf",
    "Espresso Blend",
    "Sumatra",
    "Guatemala Antigua",
  ],
  SAKE: ["Junmai", "Junmai Ginjo", "Junmai Daiginjo", "Honjozo", "Nigori"],
  TEA: ["Earl Grey", "English Breakfast", "Green Tea", "Chamomile", "Oolong"],
};

type Candidate = { readonly key: string; readonly name: string };
export type DupCase = {
  readonly id: string;
  readonly photo: string;
  readonly type: ItemType;
  readonly present: boolean;
  /** The key of the true item when present, else `none`. */
  readonly truth: string;
  readonly candidates: readonly Candidate[];
};

const vintageOf = (label: Label): number | null => {
  const v = label.attrs?.vintage;
  return typeof v === "string" ? Number(v.slice(0, 4)) : null;
};

const fullName = (label: Label): string => {
  const year = vintageOf(label);
  return year === null ? label.name : `${label.name} ${year}`;
};

/**
 * What the item itself already is (its style, variety or spirit type, and
 * "ipa" for an India pale ale), so a sibling never appends the item's own
 * description: "X Pale Ale" is not a different product from a pale ale X.
 */
const ownDescriptors = (label: Label): string[] => {
  const own = [label.name.toLowerCase()];
  for (const key of ["style", "variety", "spiritType"]) {
    const v = label.attrs?.[key];
    if (typeof v === "string") own.push(v.toLowerCase().replace(/_/g, " "));
  }
  if (own.some((d) => d.includes("india pale") || d.includes("ipa"))) {
    own.push("ipa double ipa");
  }
  return own;
};

/** One sibling name of the same producer, never equal to the item's own. */
const sibling = (
  label: Label,
  type: ItemType,
  r: Rng,
  taken: ReadonlySet<string>,
): string | null => {
  const year = vintageOf(label);
  for (let attempt = 0; attempt < 20; attempt++) {
    const kind = r.int(year === null ? 2 : 3);
    let name: string;
    if (kind === 2 && year !== null) {
      const delta = r.pick([-3, -2, -1, 1, 2, 3]);
      name = `${label.name} ${year + delta}`;
    } else {
      const own = ownDescriptors(label);
      const expressions = EXPRESSIONS[type].filter(
        (e) => !own.some((d) => d.includes(e.toLowerCase())),
      );
      const inName = EXPRESSIONS[type].find((e) => label.name.includes(e));
      const other = r.pick(expressions.filter((e) => e !== inName));
      const base =
        inName !== undefined
          ? label.name.replace(inName, other)
          : kind === 0
            ? `${label.name} ${other}`
            : `${label.brand !== "" ? label.brand : label.name} ${other}`;
      name = year === null ? base : `${base} ${year}`;
    }
    if (!taken.has(name) && name !== fullName(label)) return name;
  }
  return null;
};

export const buildCases = (seed: number): DupCase[] => {
  const r = rng(seed);
  const cases: DupCase[] = [];
  for (const photo of photos()) {
    const label = LABELLED[photo.key];
    if (label === undefined || !label.legible) continue;
    for (const present of [true, false]) {
      const taken = new Set<string>([fullName(label)]);
      const names: string[] = [];
      const n = 1 + r.int(3);
      for (let i = 0; i < n; i++) {
        const s = sibling(label, photo.type, r, taken);
        if (s === null) continue;
        taken.add(s);
        names.push(s);
      }
      if (present) names.push(fullName(label));
      const shuffled = r.shuffle(names);
      const candidates = shuffled.map((name, i) => ({ key: `c${i}`, name }));
      const truth = present
        ? (candidates.find((c) => c.name === fullName(label))?.key ?? NONE)
        : NONE;
      cases.push({
        id: `${photo.key}:${present ? "present" : "absent"}`,
        photo: photo.file,
        type: photo.type,
        present,
        truth,
        candidates,
      });
    }
  }
  return cases;
};

const INSTRUCTIONS =
  "The photo is of a product someone is adding to their catalogue. Which of " +
  "these existing catalogue items is exactly the product in the photo? The " +
  "same producer and the same product; when the label shows a vintage or age, " +
  "the same one. A different vintage, expression or variety of the same " +
  "producer is not the same product. Answer none when no item is.";

export const questions = (c: DupCase) => ({
  same: {
    type: "choice" as const,
    instructions: INSTRUCTIONS,
    criteria: {
      ...Object.fromEntries(c.candidates.map((x) => [x.key, x.name])),
      [NONE]: "None of these items is the product in the photo.",
    },
  },
});

const baselinePrompt = (c: DupCase): string =>
  `A product photo was matched against a catalogue and the result is ambiguous. Decide whether any candidate is genuinely the same product.

## Candidates
${c.candidates.map((x) => `- key: ${x.key}\n  name: ${x.name}`).join("\n")}

## Rules
- Same producer and same product is a match. A different vintage, expression, or size of the same producer's product is **not** a match.
- If none of the candidates is the same product, set \`acceptedKey\` to the exact string "none". That is a real answer, not a failure.
- \`confidence\` is your confidence in the decision you made, including a decision of "none".`;

type Row = {
  id: string;
  present: boolean;
  truth: string;
  decider?: { choice: string; p: number; ms: number; usd: number };
  baseline?: { choice: string; p: number; ms: number; usd: number };
  error?: string;
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.1 });
  const cases = buildCases(args.seed).slice(0, args.limit);
  console.error(
    `${cases.length} cases (${cases.filter((c) => c.present).length} present)`,
  );
  const first = cases[0];
  if (first === undefined) throw new Error("no cases");
  if (args.dryRun) {
    const body = decisionBody(
      [imageBlock(join(LABEL_PHOTOS_DIR, first.photo), "medium")],
      questions(first),
    );
    console.log(
      JSON.stringify(
        {
          ...body,
          input: [{ type: "image", note: `${first.photo} (base64 omitted)` }],
        },
        null,
        2,
      ),
    );
    const tokens = 2900 + roughTokens(questions(first));
    console.log(
      `estimate: ${cases.length} decider calls × ~${tokens} tokens ≈ ${usd((cases.length * tokens * 0.1) / 1e6)}` +
        (args.withBaseline
          ? `; baseline ~${usd(cases.length * 0.0012)} on Vertex`
          : ""),
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const baseBudget = new Budget(args.maxUsd * 3);
  const rows: Row[] = [];
  await pool(
    cases,
    args.concurrency,
    async (c) => {
      const row: Row = { id: c.id, present: c.present, truth: c.truth };
      const image = imageBlock(join(LABEL_PHOTOS_DIR, c.photo), "medium");
      try {
        const result: DecisionResult = await decide([image], questions(c));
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
              prompt: baselinePrompt(c),
              images: [
                new Uint8Array(readFileSync(join(LABEL_PHOTOS_DIR, c.photo))),
              ],
              schema: {
                type: "object",
                properties: {
                  acceptedKey: {
                    type: "string",
                    enum: [...c.candidates.map((x) => x.key), NONE],
                  },
                  confidence: { type: "number" },
                },
                required: ["acceptedKey", "confidence"],
              },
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

const report = (rows: readonly Row[], spent: number, baseSpent: number) => {
  for (const who of ["decider", "baseline"] as const) {
    const scored = rows.filter((r) => r[who] !== undefined);
    if (scored.length === 0) continue;
    const present = scored.filter((r) => r.present);
    const absent = scored.filter((r) => !r.present);
    const right = (r: Row) => r[who]?.choice === r.truth;
    console.log(`\n## ${who} (${scored.length} cases)`);
    console.log(
      `top-1 when present: ${pct(present.filter(right).length, present.length)} (${present.filter(right).length}/${present.length})`,
    );
    console.log(
      `none when absent: ${pct(absent.filter(right).length, absent.length)} (${absent.filter(right).length}/${absent.length})`,
    );
    const table = floorTable(
      scored.map((r) => ({ right: right(r), p: r[who]?.p ?? 0 })),
      FLOORS,
    );
    printFloors(`${who}: every answer, by floor`, table);
    const matches = scored.filter((r) => r[who]?.choice !== NONE);
    printFloors(
      `${who}: answers naming an item, by floor`,
      floorTable(
        matches.map((r) => ({ right: right(r), p: r[who]?.p ?? 0 })),
        FLOORS,
      ),
    );
    console.log(
      `p50 ${p50(scored.map((r) => r[who]?.ms ?? 0))} ms · ${usd(scored.reduce((s, r) => s + (r[who]?.usd ?? 0), 0))}`,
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
