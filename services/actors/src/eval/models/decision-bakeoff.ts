/**
 * Decision bake-off: can `gemini-decision-1` replace or sharpen the label
 * read's three-read vote (`label-vote.ts`)?
 *
 *   GEMINI_API_KEY=… bun src/eval/models/decision-bakeoff.ts \
 *     --reads <label-bakeoff.jsonl> [--variant prod] [--resolution medium] \
 *     [--limit N] [--max-usd 1] [--out decisions.jsonl] [--dry-run]
 *
 * `--reads` is a `label-bakeoff.ts` output for the same photos (ideally
 * `--repeats 3`, so `decision-score.ts` can compare against the shipped vote).
 * For each photo this makes **one** Decisions call over the photo, asking:
 *
 *  - `legible`: can the label be read at all (the read's verdict);
 *  - `c_<field>`: one `choice` per closed-vocabulary field
 *    (`CONSTRAINED_ITEM_ATTRIBUTES`), over the field's whole vocabulary plus
 *    `NOT_DETERMINABLE` — the decision model reading the field on its own;
 *  - `v_<field>`: one `noul` per field the first read filled — "is this value
 *    right?" — the decision model checking the generative read.
 *
 * Scoring is `decision-score.ts`. Every call is appended to `--out` as it
 * returns; `--resume` skips photos the file already holds. `--dry-run` prints
 * the first photo's request (image data elided) and makes no call.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ITEM_ATTRIBUTE_KEY, type ItemType } from "@cellar-assistant/contracts";
import {
  allowedValues,
  CONSTRAINED_ITEM_ATTRIBUTES,
} from "../../lib/ai/vocabulary.ts";
import {
  type ContentBlock,
  type DecisionResult,
  decide,
  decisionBody,
  type Question,
} from "./decisions.ts";
import { photos, vocabulary } from "./label-bakeoff.ts";

/** The provider takes question keys as `[a-z][a-z0-9_]*`: `brandName` → `brand_name`. */
export const questionKey = (prefix: "c" | "v", field: string): string =>
  `${prefix}_${field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;

const ROOT = join(import.meta.dirname, "../../..");
const PHOTOS = join(ROOT, "scripts/fixtures/photos");

export const NOT_DETERMINABLE = "NOT_DETERMINABLE";

type ReadRow = {
  variant: string;
  key: string;
  type: ItemType;
  answer?: Record<string, unknown> | null;
};

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

/** `alcoholContentPercentage` → "alcohol content percentage". */
const human = (field: string): string =>
  field
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^brand name$/, "producer or brand");

const shown = (field: string, value: unknown): string => {
  if (field === "vintage") return String(value).slice(0, 4);
  if (field === "alcoholContentPercentage") return `${String(value)}% ABV`;
  return String(value);
};

const filled = (v: unknown) =>
  v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

/** The fields of one read worth checking: brand, country, and the bag. */
export const readFields = (
  type: ItemType,
  answer: Record<string, unknown>,
): [string, unknown][] => {
  const out: [string, unknown][] = [];
  if (filled(answer.brandName)) out.push(["brandName", answer.brandName]);
  if (filled(answer.country)) out.push(["country", answer.country]);
  const bag = answer[ITEM_ATTRIBUTE_KEY[type]];
  if (bag !== null && typeof bag === "object") {
    for (const [k, v] of Object.entries(bag)) if (filled(v)) out.push([k, v]);
  }
  return out;
};

const OPTION_ID = /^[^\s\p{C}](?:[\x20-\x7e]{0,126}[^\s\p{C}])?$/u;

export const questionsFor = (
  type: ItemType,
  firstRead: Record<string, unknown> | null,
): Record<string, Question> => {
  const noun = type.toLowerCase();
  const vocab = vocabulary();
  const q: Record<string, Question> = {
    legible: {
      type: "noul",
      instructions: `Can this ${noun}'s label be read in the photo?`,
      criteria: {
        true_description:
          "The producer or the product name is printed and legible.",
        false_description:
          "No label is visible, or it is too blurred, small or obscured to read.",
      },
    },
  };
  for (const attribute of CONSTRAINED_ITEM_ATTRIBUTES[type]) {
    const values = allowedValues(attribute, vocab);
    const bad = values.filter((v) => !OPTION_ID.test(v));
    if (bad.length > 0) {
      throw new Error(
        `${attribute.column}: option ids refused: ${bad.join(",")}`,
      );
    }
    q[questionKey("c", attribute.field)] = {
      type: "choice",
      instructions:
        `Which ${human(attribute.field)} is this ${noun}, judging from its ` +
        `label? Choose ${NOT_DETERMINABLE} unless the label shows it or it ` +
        "follows clearly from what the label shows.",
      criteria: {
        ...Object.fromEntries(values.map((v) => [v, ""])),
        [NOT_DETERMINABLE]: "The label neither shows this nor makes it clear.",
      },
    };
  }
  for (const [field, value] of firstRead === null
    ? []
    : readFields(type, firstRead)) {
    q[questionKey("v", field)] = {
      type: "noul",
      instructions:
        `Is "${shown(field, value)}" right for this ${noun}'s ` +
        `${human(field)}, judging from its label?`,
      criteria: {
        true_description:
          "Right: the label shows it (spelling, case and accents aside) or " +
          "it follows clearly from what the label shows.",
        false_description:
          "Wrong, or the label neither shows it nor makes it clear.",
      },
    };
  }
  return q;
};

const MIME: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const main = async () => {
  const readsFile = arg("reads");
  if (readsFile === undefined) throw new Error("--reads <file.jsonl> needed");
  const base = arg("variant") ?? "prod";
  const limit = Number(arg("limit") ?? "1000");
  const maxUsd = Number(arg("max-usd") ?? "1");
  const out = arg("out") ?? "decisions.jsonl";
  const concurrency = Number(arg("concurrency") ?? "4");
  const resolution = (arg("resolution") ?? "medium") as
    | "low"
    | "medium"
    | "high";
  const dryRun = process.argv.includes("--dry-run");

  // The first read of each photo is the one the `v_` questions check.
  const firstRead = new Map<string, Record<string, unknown>>();
  for (const line of readFileSync(readsFile, "utf8").split("\n")) {
    if (line === "") continue;
    const row = JSON.parse(line) as ReadRow;
    const [name, n] = row.variant.split("@");
    if (name !== base || (n !== undefined && n !== "1")) continue;
    if (row.answer) firstRead.set(row.key, row.answer);
  }

  const done = new Set<string>();
  let spent = 0;
  if (process.argv.includes("--resume") && existsSync(out)) {
    for (const line of readFileSync(out, "utf8").split("\n")) {
      if (line === "") continue;
      const row = JSON.parse(line) as { key: string; usd?: number };
      done.add(row.key);
      spent += row.usd ?? 0;
    }
  }
  const jobs = photos()
    .slice(0, limit)
    .filter((p) => !done.has(p.key));
  console.error(
    `${jobs.length} calls (${firstRead.size} first reads), ` +
      `already spent $${spent.toFixed(4)}, cap $${maxUsd}`,
  );

  const request = (job: (typeof jobs)[number]) => {
    const ext = job.file.split(".").pop()?.toLowerCase() ?? "jpg";
    const input: ContentBlock[] = [
      { type: "text", text: `A photo of a ${job.type.toLowerCase()}.\n` },
      {
        type: "image",
        data: readFileSync(join(PHOTOS, job.file)).toString("base64"),
        mime_type: MIME[ext] ?? "image/jpeg",
        resolution,
      },
    ];
    return {
      input,
      questions: questionsFor(job.type, firstRead.get(job.key) ?? null),
    };
  };

  if (dryRun) {
    // Building every request validates every vocabulary's option ids.
    for (const job of jobs) request(job);
    const first = jobs[0];
    if (first === undefined) return;
    const { input, questions } = request(first);
    const shown = decisionBody(
      input.map((b) => (b.type === "image" ? { ...b, data: "<elided>" } : b)),
      questions,
    );
    console.log(JSON.stringify(shown, null, 2).slice(0, 6000));
    console.error(
      `dry run: ${jobs.length} requests built, ` +
        `${Object.keys(questions).length} questions on ${first.key}`,
    );
    return;
  }

  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      if (spent >= maxUsd) return;
      const job = jobs[next++];
      if (job === undefined) return;
      const { input, questions } = request(job);
      let row: Record<string, unknown>;
      try {
        const r: DecisionResult = await decide(input, questions);
        spent += r.usd;
        row = {
          key: job.key,
          type: job.type,
          resolution,
          ms: r.ms,
          inputTokens: r.inputTokens,
          usd: r.usd,
          blocked: r.blocked,
          checked: Object.fromEntries(
            readFields(job.type, firstRead.get(job.key) ?? {}),
          ),
          answers: r.answers,
        };
      } catch (error) {
        row = { key: job.key, type: job.type, error: String(error) };
      }
      appendFileSync(out, `${JSON.stringify(row)}\n`);
      process.stderr.write(".");
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.error(`\nspent $${spent.toFixed(4)}`);
};

if (import.meta.main) await main();
