/**
 * P5 · flavour tags from a tasting note (decisions build, part C): does
 * `gemini-decision-1`, asked one yes/no per lexicon tag, tag a note more
 * precisely than today's grounded seam at about the same recall?
 *
 *   bun src/eval/models/p5-flavour-tags.ts --generate [--seed n] [--max-usd 0.3]
 *       # writes scripts/fixtures/probe-sets/p5-notes.jsonl (Vertex, Flash)
 *   GEMINI_API_KEY=… bun src/eval/models/p5-flavour-tags.ts --max-usd 0.1
 *     [--no-baseline] [--out rows.jsonl] [--dry-run]
 *
 * Ground truth by construction (L9): for each note the script draws a hidden
 * set of 2–4 lexicon tags masked to the note's item type (seeded), and
 * `gemini-3.5-flash` writes a casual note naming exactly those, with a
 * misspelling or two. A few notes say nothing about taste (hidden set
 * empty). The set is committed, so every run scores the same notes.
 *
 * Baseline: today's seam, `buildFlavourTagsPrompt` + `FLAVOUR_TAGS_SCHEMA` on
 * the `low` model (`gemini-3.1-flash-lite`), then `groundFlavourTags`. Its
 * free-text tags are mapped onto the lexicon by label (a shared four-letter
 * stem, as the grounding does); that mapping is also the coverage measure.
 *
 * Gate (part C): precision ≥ today's at recall within 5 points; the lexicon
 * covers ≥ 90% of today's suggested tags on the same notes.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FLAVOUR_LEXICON_VERSION,
  FLAVOUR_TAGS,
  type FlavourTag,
  ITEM_TYPES,
  type ItemType,
} from "@cellar-assistant/contracts";
import {
  flavourQuestionKey,
  flavourTagQuestion,
} from "../../lib/ai/decision/flavour-tags.ts";
import {
  buildFlavourTagsPrompt,
  FLAVOUR_TAGS_SCHEMA,
} from "../../lib/ai/prompts.ts";
import { groundFlavourTags } from "../../lib/flavour-tags.ts";
import { decide, decisionBody, type Question } from "./decisions.ts";
import {
  appendJsonl,
  arg,
  Budget,
  commonArgs,
  flag,
  p50,
  pct,
  pool,
  readJsonl,
  rng,
  SETS_DIR,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const SET = join(SETS_DIR, "p5-notes.jsonl");
const WRITER = "gemini-3.5-flash";
const BASELINE_MODEL = "gemini-3.1-flash-lite";
const FLOORS = [0.3, 0.5, 0.7, 0.8, 0.9];
const PER_TYPE = 10;
const NO_TASTE = 6;

export type Note = {
  readonly id: string;
  readonly type: ItemType;
  readonly tags: readonly string[];
  readonly note: string;
  readonly lexiconVersion: number;
};

export const tagsFor = (type: ItemType): readonly FlavourTag[] =>
  FLAVOUR_TAGS.filter((t) => t.types.includes(type));

const PRODUCTS: Readonly<Record<ItemType, readonly string[]>> = {
  WINE: ["a red wine", "a white wine", "a rosé", "a sparkling wine"],
  BEER: ["an IPA", "a stout", "a lager", "a sour beer", "a wheat beer"],
  SPIRIT: ["a bourbon", "a scotch", "a gin", "a rum", "a mezcal"],
  COFFEE: ["a pour-over", "an espresso", "a cold brew", "a flat white"],
  SAKE: ["a junmai sake", "a ginjo sake", "a nigori sake"],
  TEA: ["a green tea", "an oolong", "a black tea", "a pu-erh"],
};

const writerPrompt = (product: string, tags: readonly string[]): string =>
  tags.length === 0
    ? `Write a short note (1–2 sentences) a person might type into a drinks app after having ${product}. Write only about the occasion, the company, the price or the mood — say nothing at all about how it tasted, smelled or felt. Casual register, lower case is fine, one small typo. Return only the note.`
    : `Write a short tasting note (1–3 sentences) a person might type into a drinks app after having ${product}. Casual register, like a text to a friend; lower case is fine.

It must name exactly these flavours, each plainly (the word itself or an obvious form of it, like "cherries" for cherry or "smokey" for smoky), and no other flavour, aroma or texture words: ${tags.join(", ")}.

Include one or two small spelling mistakes somewhere (not necessarily in the flavour words). You may mention the occasion or whether they liked it. Return only the note.`;

const generateSet = async (seed: number, maxUsd: number, dryRun: boolean) => {
  const r = rng(seed);
  const plan: {
    id: string;
    type: ItemType;
    tags: string[];
    product: string;
  }[] = [];
  for (const type of ITEM_TYPES) {
    const pool = tagsFor(type);
    for (let i = 0; i < PER_TYPE; i++) {
      const n = 2 + r.int(3);
      plan.push({
        id: `${type.toLowerCase()}_${String(i).padStart(2, "0")}`,
        type,
        tags: r.sample(pool, n).map((t) => t.label.toLowerCase()),
        product: r.pick(PRODUCTS[type]),
      });
    }
  }
  for (let i = 0; i < NO_TASTE; i++) {
    const type = r.pick(ITEM_TYPES);
    plan.push({
      id: `notaste_${String(i).padStart(2, "0")}`,
      type,
      tags: [],
      product: r.pick(PRODUCTS[type]),
    });
  }
  if (dryRun) {
    console.log(writerPrompt(plan[0]?.product ?? "", plan[0]?.tags ?? []));
    console.log(
      `estimate: ${plan.length} notes on ${WRITER} ≈ $${(plan.length * 0.008).toFixed(2)} (Vertex)`,
    );
    return;
  }
  // Resumable: notes already in the set are kept and not rewritten (the plan
  // is seeded, so an id always means the same product and tags).
  const out: Note[] = existsSync(SET) ? readJsonl<Note>(SET) : [];
  const have = new Set(out.map((n) => n.id));
  const todo = plan.filter((p) => !have.has(p.id));
  console.log(`${out.length} notes kept, ${todo.length} to write`);
  const budget = new Budget(maxUsd);
  await pool(
    todo,
    4,
    async (p) => {
      const res = await generate(
        { model: WRITER, thinkingLevel: "LOW" },
        { prompt: writerPrompt(p.product, p.tags) },
      );
      budget.add(costUsd(WRITER, res.usage));
      out.push({
        id: p.id,
        type: p.type,
        tags: p.tags,
        note: res.text.trim().replace(/^"|"$/g, ""),
        lexiconVersion: FLAVOUR_LEXICON_VERSION,
      });
    },
    () => !budget.open,
  );
  out.sort((a, b) => a.id.localeCompare(b.id));
  mkdirSync(SETS_DIR, { recursive: true });
  writeFileSync(SET, `${out.map((n) => JSON.stringify(n)).join("\n")}\n`);
  console.log(`${out.length} notes → ${SET} (${usd(budget.spent)} on Vertex)`);
};

/** One yes/no per tag the type allows, production's own question; keys are `t_<id>`. */
export const questionsFor = (type: ItemType): Record<string, Question> =>
  Object.fromEntries(
    tagsFor(type).map((t) => {
      const q = flavourTagQuestion(t);
      if (q.type !== "noul")
        throw new Error("flavour tag question is not noul");
      return [
        flavourQuestionKey(t),
        {
          type: "noul" as const,
          instructions: q.instructions,
          criteria: {
            true_description: q.whenTrue,
            false_description: q.whenFalse,
          },
        },
      ];
    }),
  );

const stem = (w: string) => w.toLowerCase().slice(0, 4);
/** A free-text tag onto the lexicon: the label whose words it shares a stem with. */
export const toLexicon = (
  tag: string,
  type: ItemType | null,
): string | null => {
  const words = tag.toLowerCase().split(/\s+/);
  const pool = type === null ? FLAVOUR_TAGS : tagsFor(type);
  const exact = pool.find((t) => t.label.toLowerCase() === tag.toLowerCase());
  if (exact !== undefined) return exact.label.toLowerCase();
  const hit = pool.find((t) => {
    const labelWords = t.label.toLowerCase().split(/\s+/);
    return (
      labelWords.length === words.length &&
      labelWords.every((w, i) => stem(w) === stem(words[i] ?? ""))
    );
  });
  return hit?.label.toLowerCase() ?? null;
};

type Row = {
  id: string;
  type: ItemType;
  truth: readonly string[];
  decider?: { p: Record<string, number>; ms: number; usd: number };
  baseline?: {
    raw: string[];
    mapped: (string | null)[];
    ms: number;
    usd: number;
  };
  error?: string;
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.1 });
  if (flag("generate")) {
    await generateSet(args.seed, args.maxUsd, args.dryRun);
    return;
  }
  const from = arg("from");
  if (from !== undefined) {
    // Rescore a stored run, with no calls.
    const stored = readJsonl<Row>(from);
    report(stored, 0, 0);
    return;
  }
  if (!existsSync(SET))
    throw new Error(`no set at ${SET}; run with --generate first`);
  const notes = readJsonl<Note>(SET).slice(0, args.limit);
  const versions = new Set(notes.map((n) => n.lexiconVersion));
  console.error(
    `${notes.length} notes, lexicon v${[...versions].join(",")} (current v${FLAVOUR_LEXICON_VERSION})`,
  );
  if (args.dryRun) {
    const n = notes[0];
    if (n === undefined) return;
    const body = decisionBody(
      [{ type: "text", text: n.note }],
      questionsFor(n.type),
    );
    console.log(JSON.stringify(body, null, 2).slice(0, 2000));
    console.log(
      `estimate: ${notes.length} × ~${Math.round(JSON.stringify(body).length / 4)} tokens ≈ ${usd((notes.length * JSON.stringify(body).length * 0.1) / 4e6)}`,
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const baseBudget = new Budget(args.maxUsd * 4);
  const rows: Row[] = [];
  await pool(
    notes,
    args.concurrency,
    async (n) => {
      const row: Row = { id: n.id, type: n.type, truth: n.tags };
      try {
        const result = await decide(
          [
            {
              type: "text",
              text: `A ${n.type.toLowerCase()} drinker's note:\n"""\n${n.note}\n"""`,
            },
          ],
          questionsFor(n.type),
        );
        budget.add(result.usd);
        const p: Record<string, number> = {};
        for (const t of tagsFor(n.type)) {
          const a = result.answers[`t_${t.id}`];
          if (a?.type === "noul") p[t.label.toLowerCase()] = a.noul;
        }
        row.decider = { p, ms: result.ms, usd: result.usd };
      } catch (error) {
        budget.fail(error);
        row.error = String(error).slice(0, 200);
      }
      if (args.withBaseline && baseBudget.open) {
        try {
          const out = await generate(
            { model: BASELINE_MODEL },
            {
              prompt: buildFlavourTagsPrompt({
                note: n.note,
                itemType: n.type,
              }),
              schema: FLAVOUR_TAGS_SCHEMA,
            },
          );
          const cost = costUsd(BASELINE_MODEL, out.usage);
          baseBudget.add(cost);
          const parsed = JSON.parse(out.text) as {
            noteDescribesTaste?: boolean;
            tags?: { tag?: string; evidence?: string }[];
          };
          const grounded =
            parsed.noteDescribesTaste === false
              ? []
              : groundFlavourTags(
                  n.note,
                  (parsed.tags ?? []).map((t) => ({
                    tag: t.tag ?? null,
                    evidence: t.evidence ?? null,
                  })),
                  [],
                ).tags.map((t) => t.tag);
          row.baseline = {
            raw: grounded,
            mapped: grounded.map((t) => toLexicon(t, null)),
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

const prf = (pairs: { pred: string[]; truth: readonly string[] }[]) => {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const { pred, truth } of pairs) {
    const set = new Set(pred);
    for (const p of set) truth.includes(p) ? tp++ : fp++;
    for (const t of truth) if (!set.has(t)) fn++;
  }
  return { p: tp / (tp + fp), r: tp / (tp + fn), tp, fp, fn };
};

/**
 * "Chocolate" beside "milk chocolate", "apple" beside "green apple": the
 * decider says yes to both, and the note names only the specific one. Keep
 * the specific tag: drop any picked tag whose words all appear in another
 * picked tag.
 */
export const mostSpecific = (tags: readonly string[]): string[] => {
  const words = (t: string) =>
    t
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
  return tags.filter(
    (t) =>
      !tags.some((u) => u !== t && words(t).every((w) => words(u).includes(w))),
  );
};

export const report = (
  rows: readonly Row[],
  spent: number,
  baseSpent: number,
) => {
  const both = rows.filter(
    (r) => r.decider !== undefined && r.baseline !== undefined,
  );
  console.log(
    `\n${both.length} notes scored (${both.filter((r) => r.truth.length === 0).length} with no taste words)`,
  );
  console.log(
    "| Policy | Precision | Recall | Notes with no taste: tags given |",
  );
  console.log("|---|---|---|---|");
  const line = (label: string, pred: (r: Row) => string[]) => {
    const s = prf(both.map((r) => ({ pred: pred(r), truth: r.truth })));
    const noTaste = both.filter((r) => r.truth.length === 0);
    console.log(
      `| ${label} | ${(100 * s.p).toFixed(1)}% (${s.tp}/${s.tp + s.fp}) | ${(100 * s.r).toFixed(1)}% | ${noTaste.filter((r) => pred(r).length > 0).length}/${noTaste.length} |`,
    );
  };
  line("today's seam, grounded, mapped to lexicon (unmapped = wrong)", (r) =>
    (r.baseline?.raw ?? []).map((t, i) => r.baseline?.mapped[i] ?? `?${t}`),
  );
  line("today's seam, mapped tags only", (r) =>
    (r.baseline?.mapped ?? []).filter((t): t is string => t !== null),
  );
  for (const f of FLOORS) {
    line(`decider, yes at p ≥ ${f}`, (r) =>
      Object.entries(r.decider?.p ?? {})
        .filter(([, p]) => p >= f)
        .map(([t]) => t),
    );
  }
  for (const f of [0.5, 0.9]) {
    line(
      `decider, yes at p ≥ ${f}, a tag dropped when a picked tag holds its words`,
      (r) =>
        mostSpecific(
          Object.entries(r.decider?.p ?? {})
            .filter(([, p]) => p >= f)
            .map(([t]) => t),
        ),
    );
  }
  const raw = both.flatMap((r) => r.baseline?.raw ?? []);
  const mappedAny = both.flatMap((r) => r.baseline?.mapped ?? []);
  const mappedTyped = both.flatMap((r) =>
    (r.baseline?.raw ?? []).map((t) => toLexicon(t, r.type)),
  );
  console.log(
    `\ncoverage: the lexicon holds ${pct(mappedAny.filter((m) => m !== null).length, raw.length)} of today's ${raw.length} suggested tags (any type), ${pct(mappedTyped.filter((m) => m !== null).length, raw.length)} within the note's type mask`,
  );
  const missing = new Map<string, number>();
  for (const r of both) {
    for (const [i, t] of (r.baseline?.raw ?? []).entries()) {
      if (r.baseline?.mapped[i] === null)
        missing.set(t, (missing.get(t) ?? 0) + 1);
    }
  }
  console.log(
    `not in the lexicon: ${[...missing.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `${t}${n > 1 ? ` ×${n}` : ""}`)
      .join(", ")}`,
  );
  console.log(
    `p50: today ${p50(both.map((r) => r.baseline?.ms ?? 0))} ms, decider ${p50(both.map((r) => r.decider?.ms ?? 0))} ms`,
  );
  console.log(
    `spend: decider ${usd(spent)} (AI Studio), baseline ${usd(baseSpent)} (Vertex)`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
