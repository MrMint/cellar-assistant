/**
 * Label-read bake-off: the real item-defaults prompt and schema, run over the
 * fixture corpus's photos (`scripts/fixtures/photos`), scored against the
 * labels a person read off each photo (`scripts/fixtures/corpus/labelled.ts`).
 *
 *   bun src/eval/models/label-bakeoff.ts --variants <name,...> [--limit N]
 *     [--max-usd 10] [--out <file.jsonl>] [--repeats N]
 *
 * `--repeats N` reads every photo N times per variant, as rows named
 * `<variant>@1` … `<variant>@N`; `consensus.ts` scores agreement across them.
 *
 * Variants are named in VARIANTS below. Every call is appended to the JSONL
 * output so a run that stops part-way keeps what it paid for; `--resume`
 * skips (variant, photo) pairs the file already holds.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ItemType } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import {
  buildItemDefaultsPrompt,
  itemDefaultsSchema,
} from "../../lib/ai/prompts.ts";
import type { ItemVocabulary } from "../../lib/ai/vocabulary.ts";
import { normaliseUnconstrainedAttributes } from "../../lib/ai/vocabulary.ts";
import { costUsd, generate, type Variant, variantName } from "./vertex.ts";

/**
 * Model and thinking settings to compare. The prompt and schema are always
 * production's, so a variant measures the model, not a prompt fork. To test a
 * prompt change, edit `prompts.ts` on a branch and rerun `prod` and its repeat.
 */
export const VARIANTS: Readonly<Record<string, Variant>> = {
  /** What `providerItemDefaults` sends today ("medium", thinking LOW). */
  prod: { model: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
  /** The same again: the run-to-run noise floor, about ±4 points. */
  "prod-repeat": { model: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
  /** `prod` with `--hints`: the decision model's choices in the prompt. */
  "prod-hinted": { model: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
  "lite35-default": { model: "gemini-3.5-flash-lite" },
  "flash35-low": { model: "gemini-3.5-flash", thinkingLevel: "LOW" },
  "flash38-low": { model: "gemini-3.8-flash", thinkingLevel: "LOW" },
  "lite35-low-medres": {
    model: "gemini-3.5-flash-lite",
    thinkingLevel: "LOW",
    mediaResolution: "MEDIA_RESOLUTION_MEDIUM",
  },
};

const ROOT = join(import.meta.dirname, "../../..");
const PHOTOS = join(ROOT, "scripts/fixtures/photos");

const TYPE_BY_PREFIX: Readonly<Record<string, ItemType>> = {
  w: "WINE",
  b: "BEER",
  s: "SPIRIT",
  c: "COFFEE",
  k: "SAKE",
  t: "TEA",
};

export const vocabulary = (): ItemVocabulary => {
  const raw = JSON.parse(
    readFileSync(join(ROOT, "scripts/reference-data.json"), "utf8"),
  ) as Record<string, { value: string }[]>;
  const values = (k: string) => (raw[k] ?? []).map((r) => r.value);
  return {
    beer_style: values("beer_style"),
    coffee_cultivar: values("coffee_cultivar"),
    country: values("country"),
    sake_category: values("sake_category"),
    sake_rice_variety: values("sake_rice_variety"),
    sake_type: values("sake_type"),
    spirit_type: values("spirit_type"),
    tea_category: values("tea_category"),
    wine_style: values("wine_style"),
    wine_variety: values("wine_variety"),
  };
};

/** One photo per labelled item (the first file for it), in key order. */
export const photos = (): { key: string; file: string; type: ItemType }[] => {
  const attribution = JSON.parse(
    readFileSync(join(PHOTOS, "ATTRIBUTION.json"), "utf8"),
  ) as { file: string; item: string }[];
  const seen = new Set<string>();
  const out: { key: string; file: string; type: ItemType }[] = [];
  for (const { file, item } of attribution) {
    if (seen.has(item) || LABELLED[item] === undefined) continue;
    const type = TYPE_BY_PREFIX[item.slice(2, 3)];
    if (type === undefined) continue;
    seen.add(item);
    out.push({ key: item, file, type });
  }
  return out;
};

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

/**
 * `--hints <decisions.jsonl>`: a `decision-bakeoff.ts` output whose `c_`
 * choices are added to the prompt, so the read starts from the decision
 * model's closed-vocabulary answers (two-stage: choose, then write). Only
 * choices at `--hint-floor` confidence or above, and never NOT_DETERMINABLE.
 */
const hintsFrom = (file: string | undefined, floor: number) => {
  const out = new Map<string, string>();
  if (file === undefined) return out;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line === "") continue;
    const row = JSON.parse(line) as {
      key: string;
      answers?: Record<
        string,
        { type: string; choice?: string; confidence: number }
      >;
    };
    const lines = Object.entries(row.answers ?? {})
      .filter(
        ([q, a]) =>
          q.startsWith("c_") &&
          a.type === "choice" &&
          a.choice !== undefined &&
          a.choice !== "NOT_DETERMINABLE" &&
          a.confidence >= floor,
      )
      .map(
        ([q, a]) =>
          `- ${q.slice(2)}: ${a.choice} (confidence ${a.confidence.toFixed(2)})`,
      );
    if (lines.length === 0) continue;
    out.set(
      row.key,
      "\n\nA separate classifier that can only pick from the fixed lists has " +
        "already read these fields from the same photo:\n" +
        `${lines.join("\n")}\n` +
        "Use each one unless the label clearly shows something else; then " +
        "follow the label.",
    );
  }
  return out;
};

const main = async () => {
  const names = (arg("variants") ?? "prod").split(",");
  const limit = Number(arg("limit") ?? "1000");
  const maxUsd = Number(arg("max-usd") ?? "10");
  const out = arg("out") ?? "label-bakeoff.jsonl";
  const concurrency = Number(arg("concurrency") ?? "4");
  const vocab = vocabulary();
  const hints = hintsFrom(arg("hints"), Number(arg("hint-floor") ?? "0.5"));
  const done = new Set<string>();
  let spent = 0;
  if (process.argv.includes("--resume") && existsSync(out)) {
    for (const line of readFileSync(out, "utf8").split("\n")) {
      if (line === "") continue;
      const row = JSON.parse(line) as {
        variant: string;
        key: string;
        usd?: number;
      };
      done.add(`${row.variant}|${row.key}`);
      spent += row.usd ?? 0;
    }
  }
  const jobs: {
    name: string;
    variant: Variant;
    key: string;
    file: string;
    type: ItemType;
  }[] = [];
  const repeats = Number(arg("repeats") ?? "1");
  for (const base of names) {
    const variant = VARIANTS[base];
    if (variant === undefined) throw new Error(`unknown variant ${base}`);
    for (let n = 1; n <= repeats; n++) {
      const name = repeats === 1 ? base : `${base}@${n}`;
      for (const p of photos().slice(0, limit)) {
        if (!done.has(`${name}|${p.key}`)) jobs.push({ name, variant, ...p });
      }
    }
  }
  console.error(
    `${jobs.length} calls, already spent $${spent.toFixed(3)}, cap $${maxUsd}`,
  );
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      if (spent >= maxUsd) return;
      const job = jobs[next++];
      if (job === undefined) return;
      const image = new Uint8Array(readFileSync(join(PHOTOS, job.file)));
      const prompt =
        buildItemDefaultsPrompt({
          itemType: job.type,
          hasFront: true,
          hasBack: false,
          barcode: null,
          barcodeType: null,
        }) + (hints.get(job.key) ?? "");
      let row: Record<string, unknown>;
      try {
        const r = await generate(job.variant, {
          prompt,
          images: [image],
          schema: itemDefaultsSchema(job.type, vocab),
        });
        const usd = costUsd(job.variant.model, r.usage);
        spent += usd;
        let answer: unknown = null;
        try {
          const parsed = JSON.parse(r.text) as Record<string, unknown>;
          answer = normaliseUnconstrainedAttributes(job.type, parsed, vocab);
        } catch {
          answer = null;
        }
        row = {
          variant: job.name,
          label: variantName(job.variant),
          key: job.key,
          type: job.type,
          ms: r.ms,
          usage: r.usage,
          usd,
          answer,
          raw: answer === null ? r.text : undefined,
        };
      } catch (error) {
        row = {
          variant: job.name,
          key: job.key,
          type: job.type,
          error: String(error),
        };
      }
      appendFileSync(out, `${JSON.stringify(row)}\n`);
      process.stderr.write(".");
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.error(`\nspent $${spent.toFixed(3)}`);
};

if (import.meta.main) await main();
