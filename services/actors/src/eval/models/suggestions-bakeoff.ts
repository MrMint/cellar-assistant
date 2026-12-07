/**
 * The "medium" text seam (item suggestions: fill missing details from a name
 * and brand, no photo), run over the fixture corpus's legible labels, so the
 * hand-read country and attributes are the ground truth.
 *
 *   bun src/eval/models/suggestions-bakeoff.ts --variants <name,...>
 *     [--max-usd 2] [--out <file.jsonl>]
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import {
  buildItemSuggestionsPrompt,
  itemSuggestionsSchema,
} from "../../lib/ai/prompts.ts";
import {
  CONSTRAINED_ITEM_ATTRIBUTES,
  normaliseUnconstrainedAttributes,
} from "../../lib/ai/vocabulary.ts";
import { photos } from "./label-bakeoff.ts";
import { costUsd, generate, type Variant, variantName } from "./vertex.ts";

const VARIANTS: Readonly<Record<string, Variant>> = {
  /** What `providerItemSuggestions` sends today ("medium", thinking LOW). */
  prod: { model: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
  "prod-repeat": { model: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
  "lite35-default": { model: "gemini-3.5-flash-lite" },
  "lite31-low": { model: "gemini-3.1-flash-lite", thinkingLevel: "LOW" },
};

const ROOT = join(import.meta.dirname, "../../..");
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const main = async () => {
  const raw = JSON.parse(
    readFileSync(join(ROOT, "scripts/reference-data.json"), "utf8"),
  ) as Record<string, { value: string }[]>;
  const v = (k: string) => (raw[k] ?? []).map((r) => r.value);
  const vocab = {
    beer_style: v("beer_style"),
    coffee_cultivar: v("coffee_cultivar"),
    country: v("country"),
    sake_category: v("sake_category"),
    sake_rice_variety: v("sake_rice_variety"),
    sake_type: v("sake_type"),
    spirit_type: v("spirit_type"),
    tea_category: v("tea_category"),
    wine_style: v("wine_style"),
    wine_variety: v("wine_variety"),
  };
  const names = (arg("variants") ?? "prod").split(",");
  const maxUsd = Number(arg("max-usd") ?? "2");
  const out = arg("out") ?? "suggestions-bakeoff.jsonl";
  const items = photos().filter((p) => LABELLED[p.key]?.legible === true);
  let spent = 0;
  const jobs = names.flatMap((name) => {
    const variant = VARIANTS[name];
    if (variant === undefined) throw new Error(`unknown variant ${name}`);
    return items.map((p) => ({ name, variant, ...p }));
  });
  console.error(`${jobs.length} calls, cap $${maxUsd}`);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && spent < maxUsd) {
      const job = jobs[next++];
      if (job === undefined) return;
      const label = LABELLED[job.key];
      if (label === undefined) continue;
      const wanted = CONSTRAINED_ITEM_ATTRIBUTES[job.type].map((c) => ({
        field: c.field,
        on: c.on,
      }));
      let row: Record<string, unknown>;
      try {
        const r = await generate(job.variant, {
          prompt: buildItemSuggestionsPrompt({
            itemType: job.type,
            name: label.name,
            brandName: label.brand === "" ? null : label.brand,
            known: [],
          }),
          schema: itemSuggestionsSchema(job.type, vocab, wanted),
        });
        const usd = costUsd(job.variant.model, r.usage);
        spent += usd;
        let answer: unknown = null;
        try {
          answer = normaliseUnconstrainedAttributes(
            job.type,
            JSON.parse(r.text) as Record<string, unknown>,
            vocab,
          );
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
        };
      } catch (error) {
        row = { variant: job.name, key: job.key, error: String(error) };
      }
      appendFileSync(out, `${JSON.stringify(row)}\n`);
      process.stderr.write(".");
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.error(`\nspent $${spent.toFixed(3)}`);
};

if (import.meta.main) await main();
