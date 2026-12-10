/**
 * P7b · photo routing (decisions build, part C): one photo from the capture
 * button, and the question is which flow it belongs to: a label, a menu, a
 * recipe, or none of those.
 *
 *   GEMINI_API_KEY=… bun src/eval/models/p7b-routing.ts --max-usd 0.05
 *     [--resolution low|medium] [--no-baseline] [--out rows.jsonl] [--dry-run]
 *
 * Ground truth by construction: the 64 fixture label photos are LABEL (their
 * item type from the key), and the Commons photos in `probe-images.json`
 * carry the kind they were curated as (MENU, RECIPE, OTHER; L10). Run
 * `fetch-probe-images.ts` first.
 *
 * Gate (part C): ≥ 97% right at a 0.9 floor, and every miss below the floor.
 *
 * Baseline: there is no router today. The reference is production's medium
 * model (`gemini-3.5-flash-lite`) asked the same two questions with an enum
 * schema, as `decision-type.ts` did for item type.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ITEM_TYPES } from "@cellar-assistant/contracts";
import { decide, decisionBody } from "./decisions.ts";
import { probeImages } from "./fetch-probe-images.ts";
import { photos } from "./label-bakeoff.ts";
import {
  appendJsonl,
  arg,
  Budget,
  commonArgs,
  floorTable,
  imageBlock,
  LABEL_PHOTOS_DIR,
  p50,
  pct,
  pool,
  printFloors,
  usd,
} from "./probe-lib.ts";
import { costUsd, generate } from "./vertex.ts";

const BASELINE_MODEL = "gemini-3.5-flash-lite";
const FLOORS = [0.5, 0.7, 0.8, 0.9, 0.95];
const KINDS = ["LABEL", "MENU", "RECIPE", "OTHER"] as const;
type Kind = (typeof KINDS)[number];
const NONE = "NONE";

type Case = {
  readonly id: string;
  readonly path: string;
  readonly kind: Kind;
  readonly itemType: string | null;
};

export const buildCases = (): Case[] => [
  ...photos().map((p) => ({
    id: p.key,
    path: join(LABEL_PHOTOS_DIR, p.file),
    kind: "LABEL" as const,
    itemType: p.type,
  })),
  ...probeImages().map((p) => ({
    id: p.file,
    path: p.path,
    kind: p.kind,
    itemType: null,
  })),
];

export const QUESTIONS = {
  kind: {
    type: "choice" as const,
    instructions:
      "Someone pressed the capture button in a drinks app and took this " +
      "photo. What is it a photo of?",
    criteria: {
      LABEL:
        "A bottle, can, bag, box or tin of one drink product (wine, beer, " +
        "spirit, coffee, sake or tea), or its label.",
      MENU:
        "A menu, drinks list, wine list or menu board from a restaurant, bar " +
        "or café: several dishes or drinks with prices or descriptions.",
      RECIPE:
        "A written recipe: a card, a cookbook or notebook page, a screenshot " +
        "or a handwritten note with ingredients or steps.",
      OTHER:
        "Anything else: a scene, a glass or cup with no label, food, a place, " +
        "a person, an object, a document that is not a recipe or menu.",
    },
  },
  item_type: {
    type: "choice" as const,
    instructions:
      "If the photo shows a drink product's bottle, can, bag, box or label, " +
      "what kind of drink is it? NONE if it does not.",
    criteria: {
      ...Object.fromEntries(ITEM_TYPES.map((t) => [t, t.toLowerCase()])),
      [NONE]: "No single drink product is shown.",
    },
  },
};

type Answered = {
  kind: string;
  pKind: number;
  itemType: string;
  pType: number;
  ms: number;
  usd: number;
};
type Row = {
  id: string;
  kind: Kind;
  itemType: string | null;
  decider?: Answered;
  baseline?: Omit<Answered, "pKind" | "pType"> & {
    pKind: number;
    pType: number;
  };
  error?: string;
};

const baselinePrompt = `Someone pressed the capture button in a drinks app and took this photo. Classify it.

- kind: LABEL (a bottle, can, bag, box or tin of one drink product, or its label), MENU (a menu, drinks list or menu board), RECIPE (a written recipe: card, book page, screenshot or handwritten note), OTHER (anything else).
- itemType: the kind of drink when kind is LABEL (WINE, BEER, SPIRIT, COFFEE, SAKE, TEA), else NONE.
- confidence: 0 to 1, how sure you are of kind.`;

const main = async () => {
  const args = commonArgs({ maxUsd: 0.05 });
  const resolution = (arg("resolution") ?? "low") as "low" | "medium";
  const cases = buildCases()
    .filter((c) => existsSync(c.path))
    .slice(0, args.limit);
  const counts = Object.fromEntries(
    KINDS.map((k) => [k, cases.filter((c) => c.kind === k).length]),
  );
  console.error(`${cases.length} photos ${JSON.stringify(counts)}`);
  if (args.dryRun) {
    const body = decisionBody([{ type: "text", text: "(image)" }], QUESTIONS);
    console.log(JSON.stringify(body, null, 2));
    console.log(
      `estimate: ${cases.length} decider calls × ~400 tokens at ${resolution} ≈ ${usd((cases.length * 400 * 0.1) / 1e6)}`,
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
      const row: Row = { id: c.id, kind: c.kind, itemType: c.itemType };
      try {
        const result = await decide(
          [imageBlock(c.path, resolution)],
          QUESTIONS,
        );
        budget.add(result.usd);
        const k = result.answers.kind;
        const t = result.answers.item_type;
        if (k?.type === "choice" && t?.type === "choice") {
          row.decider = {
            kind: k.choice,
            pKind: k.probabilities[k.choice] ?? 0,
            itemType: t.choice,
            pType: t.probabilities[t.choice] ?? 0,
            ms: result.ms,
            usd: result.usd,
          };
        } else if (result.blocked !== undefined) {
          row.error = `blocked: ${result.blocked}`;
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
              prompt: baselinePrompt,
              images: [new Uint8Array(readFileSync(c.path))],
              schema: {
                type: "object",
                properties: {
                  kind: { type: "string", enum: [...KINDS] },
                  itemType: { type: "string", enum: [...ITEM_TYPES, NONE] },
                  confidence: { type: "number" },
                },
                required: ["kind", "itemType", "confidence"],
              },
            },
          );
          const cost = costUsd(BASELINE_MODEL, out.usage);
          baseBudget.add(cost);
          const parsed = JSON.parse(out.text) as {
            kind: string;
            itemType: string;
            confidence: number;
          };
          row.baseline = {
            kind: parsed.kind,
            pKind: parsed.confidence,
            itemType: parsed.itemType,
            pType: parsed.confidence,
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
  for (const who of ["decider", "baseline"] as const) {
    const scored = rows.filter((r) => r[who] !== undefined);
    if (scored.length === 0) continue;
    const right = (r: Row) => r[who]?.kind === r.kind;
    console.log(`\n## ${who}: kind (${scored.length} photos)`);
    console.log(
      `argmax right: ${pct(scored.filter(right).length, scored.length)}`,
    );
    for (const k of KINDS) {
      const of = scored.filter((r) => r.kind === k);
      console.log(
        `  ${k}: ${of.filter(right).length}/${of.length}` +
          ` (wrong → ${of
            .filter((r) => !right(r))
            .map((r) => `${r.id}:${r[who]?.kind}@${r[who]?.pKind.toFixed(2)}`)
            .join(", ")})`,
      );
    }
    printFloors(
      `${who}: kind by floor`,
      floorTable(
        scored.map((r) => ({ right: right(r), p: r[who]?.pKind ?? 0 })),
        FLOORS,
      ),
    );
    const labels = scored.filter((r) => r.kind === "LABEL");
    console.log(
      `item type on labels: ${pct(labels.filter((r) => r[who]?.itemType === r.itemType).length, labels.length)}`,
    );
    console.log(
      `p50 ${p50(scored.map((r) => r[who]?.ms ?? 0))} ms · ${usd(scored.reduce((s, r) => s + (r[who]?.usd ?? 0), 0))}`,
    );
  }
  console.log(
    `\nspend: decider ${usd(budget.spent)} (AI Studio), baseline ${usd(baseBudget.spent)} (Vertex)`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
