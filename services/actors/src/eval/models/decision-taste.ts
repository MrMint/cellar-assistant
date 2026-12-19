/**
 * "Will I like this?" — can `gemini-decision-1` predict how a person rates an
 * item from the ratings they have already given?
 *
 *   GEMINI_API_KEY=… bun src/eval/models/decision-taste.ts \
 *     --ratings <ratings.jsonl> [--folds 5] [--no-llm] [--max-usd 0.5]
 *
 * `--ratings` is one JSON object per rated item — `{ id, type, name, country,
 * attrs, brands, score }`, score 0.5–5 in halves — exported read-only from
 * one person's own reviews. No ratings live in this repository.
 *
 * K-fold: each fold's items are hidden and predicted from the rest, in one
 * call per fold, the way a scanned menu would be ranked (the person's
 * history as context, one question per line). Policies:
 *
 *  - `mean`: the training ratings' mean, for every item.
 *  - `style mean`: the mean of training items of the same type and style,
 *    else the type's mean, else the mean.
 *  - `brand mean`: the same producer's mean, else `style mean`.
 *  - `flash-lite`: production's generative model asked for every hidden
 *    item's rating as JSON, one call per fold.
 *  - `decision`: one `score` question (ten levels, 0.5 to 5 stars) per hidden
 *    item, its probability-weighted level as the prediction.
 *
 * Scored on mean absolute error, Spearman's rank correlation, and pairwise
 * order (of two hidden items rated differently, is the higher one predicted
 * higher?), which is what ranking a menu depends on.
 */
import { readFileSync } from "node:fs";
import { decide, type Question } from "./decisions.ts";
import { costUsd, generate } from "./vertex.ts";

type Rated = {
  id: string;
  type: string;
  name: string;
  country: string | null;
  attrs: Record<string, unknown>;
  brands: string[] | null;
  score: number;
};

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const pretty = (v: unknown) =>
  String(v)
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

export const describe = (r: Rated): string => {
  const a = r.attrs;
  const kind = [
    a.style ?? a.spiritType ?? a.roastLevel ?? a.sakeCategory ?? a.teaCategory,
    a.variety,
  ]
    .filter((x) => x !== undefined && x !== null)
    .map(pretty)
    .join(" ");
  const bits = [
    `${r.name}${r.brands?.length ? ` (${r.brands.join(", ")})` : ""}`,
    `${pretty(r.type)}${kind ? `, ${kind}` : ""}`,
    r.country ? pretty(r.country) : null,
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- attrs hold the fixture's attribute values, JSON scalars by the fixture schema; String() never meets an object
    a.region ? String(a.region) : null,
    // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions -- attrs hold the fixture's attribute values, JSON scalars by the fixture schema; String() never meets an object
    a.abv ? `${a.abv}% ABV` : null,
    a.process ? `${pretty(a.process)} process` : null,
  ];
  return bits.filter(Boolean).join("; ");
};

/** Deterministic shuffle, so every policy sees the same folds. */
const shuffled = <T>(xs: readonly T[], seed: number): T[] => {
  const out = [...xs];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

const mean = (xs: number[]) =>
  xs.length === 0 ? Number.NaN : xs.reduce((s, x) => s + x, 0) / xs.length;

const ranks = (xs: number[]): number[] => {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]?.[0] === order[i]?.[0]) j++;
    for (let k = i; k <= j; k++) r[order[k]?.[1] ?? 0] = (i + j) / 2;
    i = j + 1;
  }
  return r;
};

const spearman = (a: number[], b: number[]) => {
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    const x = (ra[i] ?? 0) - ma;
    const y = (rb[i] ?? 0) - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
};

const LEVELS = Array.from({ length: 10 }, (_, i) => (i + 1) / 2);

const main = async () => {
  const file = arg("ratings");
  if (file === undefined) throw new Error("--ratings <file.jsonl> needed");
  const folds = Number(arg("folds") ?? "5");
  const maxUsd = Number(arg("max-usd") ?? "0.5");
  const withLlm = !process.argv.includes("--no-llm");
  const all = shuffled(
    readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Rated),
    20261207,
  );
  const policies = [
    "mean",
    "style mean",
    "brand mean",
    "flash-lite",
    "decision",
  ];
  const pred = new Map<string, Map<string, number>>(
    policies.map((p) => [p, new Map()]),
  );
  const foldOf = new Map<string, number>();
  let spent = 0;
  let decisionMs = 0;

  for (let f = 0; f < folds; f++) {
    const test = all.filter((_, i) => i % folds === f);
    const train = all.filter((_, i) => i % folds !== f);
    for (const t of test) foldOf.set(t.id, f);
    const m = mean(train.map((r) => r.score));
    const styleKey = (r: Rated) =>
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- attrs hold the fixture's attribute values, JSON scalars by the fixture schema; String() never meets an object
      `${r.type}|${String(r.attrs.style ?? r.attrs.spiritType ?? r.attrs.roastLevel ?? "")}`;
    const by = (key: (r: Rated) => string) => {
      const g = new Map<string, number[]>();
      for (const r of train) g.set(key(r), [...(g.get(key(r)) ?? []), r.score]);
      return g;
    };
    const styles = by(styleKey);
    const types = by((r) => r.type);
    const brands = by((r) => r.brands?.[0] ?? "");
    for (const t of test) {
      const typeMean = mean(types.get(t.type) ?? []);
      const styleMean = mean(styles.get(styleKey(t)) ?? []);
      const sm = Number.isNaN(styleMean)
        ? Number.isNaN(typeMean)
          ? m
          : typeMean
        : styleMean;
      const bm = mean(brands.get(t.brands?.[0] ?? "\0") ?? []);
      pred.get("mean")?.set(t.id, m);
      pred.get("style mean")?.set(t.id, sm);
      pred.get("brand mean")?.set(t.id, Number.isNaN(bm) ? sm : bm);
    }

    const history =
      "One person's ratings, 0.5 to 5 stars:\n" +
      train.map((r) => `- ${describe(r)}: ${r.score}`).join("\n");

    if (spent < maxUsd) {
      const questions: Record<string, Question> = {};
      test.forEach((t, i) => {
        questions[`q${i}`] = {
          type: "score",
          instructions:
            `How many stars would this person give: ${describe(t)}? ` +
            "Judge from their ratings above.",
          criteria: LEVELS.map((s) => `${s} stars`),
        };
      });
      const r = await decide([{ type: "text", text: history }], questions);
      spent += r.usd;
      decisionMs += r.ms;
      test.forEach((t, i) => {
        const a = r.answers[`q${i}`];
        if (a?.type === "score") {
          pred.get("decision")?.set(t.id, (a.score + 1) / 2);
        }
      });
      console.error(
        `fold ${f}: decision ${r.inputTokens} tokens, ${r.ms} ms, $${r.usd.toFixed(4)}`,
      );
    }

    if (withLlm && spent < maxUsd) {
      const variant = {
        model: "gemini-3.5-flash-lite",
        thinkingLevel: "LOW",
      } as const;
      const r = await generate(variant, {
        prompt:
          `${history}\n\nPredict how many stars (0.5 to 5, in halves) this ` +
          "person would give each item below, judging from their ratings.\n" +
          test.map((t, i) => `q${i}: ${describe(t)}`).join("\n"),
        schema: {
          type: "object",
          properties: {
            predictions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  key: { type: "string" },
                  stars: { type: "number" },
                },
                required: ["key", "stars"],
              },
            },
          },
          required: ["predictions"],
        },
      });
      const usd = costUsd(variant.model, r.usage);
      spent += usd;
      const parsed = JSON.parse(r.text) as {
        predictions: { key: string; stars: number }[];
      };
      for (const p of parsed.predictions) {
        const t = test[Number(p.key.replace(/^q/, ""))];
        if (t !== undefined) pred.get("flash-lite")?.set(t.id, p.stars);
      }
      console.error(`fold ${f}: flash-lite ${r.ms} ms, $${usd.toFixed(4)}`);
    }
  }

  const table = policies.flatMap((p) => {
    const got = pred.get(p) ?? new Map<string, number>();
    const rows = all.filter((r) => got.has(r.id));
    if (rows.length === 0) return [];
    const yhat = rows.map((r) => got.get(r.id) ?? 0);
    const y = rows.map((r) => r.score);
    let agree = 0;
    let pairs = 0;
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        if (a === undefined || b === undefined) continue;
        if (foldOf.get(a.id) !== foldOf.get(b.id) || a.score === b.score)
          continue;
        pairs++;
        const d = ((yhat[i] ?? 0) - (yhat[j] ?? 0)) * (a.score - b.score);
        agree += d > 0 ? 1 : d === 0 ? 0.5 : 0;
      }
    }
    return [
      {
        policy: p,
        items: rows.length,
        "mean abs error": mean(
          y.map((s, i) => Math.abs(s - (yhat[i] ?? 0))),
        ).toFixed(2),
        spearman: spearman(yhat, y).toFixed(2),
        "pairs in order": `${((100 * agree) / Math.max(1, pairs)).toFixed(1)}%`,
      },
    ];
  });
  console.table(table);
  console.log(
    `spent $${spent.toFixed(4)}; decision ${(decisionMs / folds).toFixed(0)} ms per fold`,
  );
};

if (import.meta.main) await main();
