/**
 * P11 · tea (decisions build, teaprobe): can tea's flavour profile say
 * something? The first backfill left tea at 5.10 of 7 axes blank under the
 * 0.4 null floor (N28). This probe runs the decider on a fixed set of 60 real
 * teas (`fixtures/p11-tea-set.jsonl`, 10 each of green, black, oolong, white,
 * pu-erh and herbal) plus 10 invented ones, under one wording variant, and
 * prints the mean blank axes per tea, the per-axis blank rate and the L12
 * coherence checks adapted to tea:
 *
 * 1. direction: green grassier than black, roasted oolongs and hojicha roastier
 *    than greens, pu-erh earthier than greens, black stronger than white;
 * 2. (bitterness vs IBU has no tea analogue: skipped);
 * 3. repeat agreement ≥ 95% of axes, every real tea called twice;
 * 4. invented teas (name only) blank on ≥ 80% of axes.
 *
 * The floor, the model, the axis ids and the level count never change; only
 * the words the decider reads do. The input text is what the actor sends,
 * `embeddingTextFor` over the row. No photo: none of the catalogue's real
 * teas has one, and P11 measured text only.
 *
 *   bun src/eval/models/p11-tea.ts --variant v1 --dry-run
 *   GEMINI_API_KEY=… bun src/eval/models/p11-tea.ts --variant tea2 --max-usd 0.05 [--out rows.jsonl]
 *   bun src/eval/models/p11-tea.ts --from rows.jsonl [--floor 0.4]
 */
import { readFileSync } from "node:fs";
import {
  FLAVOUR_AXES,
  type FlavourAxis,
  type ItemType,
} from "@cellar-assistant/contracts";
import { embeddingTextFor, type ItemRow } from "../../lib/item-bindings.ts";
import { decide, decisionBody, type Question } from "./decisions.ts";
import { levelOf } from "./p11-flavour-profile.ts";
import {
  appendJsonl,
  arg,
  Budget,
  commonArgs,
  p50,
  pct,
  pool,
  readJsonl,
  usd,
} from "./probe-lib.ts";

const FLOOR = 0.4;
const TYPE: ItemType = "TEA";

type Tea = {
  readonly key: string;
  readonly name: string;
  readonly category: string;
  readonly country: string;
  readonly region: string;
  readonly description: string;
  readonly fictional: boolean;
};

const SET_PATH = new URL("./fixtures/p11-tea-set.jsonl", import.meta.url);

const loadSet = (): Tea[] =>
  readFileSync(SET_PATH, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, i) => ({
      ...(JSON.parse(line) as Omit<Tea, "key" | "fictional">),
      key: `tea_${i}`,
      fictional: false,
    }));

/** Plausible tea names nobody sells: no category, origin or description. */
const FICTIONAL: readonly Tea[] = [
  "Wenlow Estate Lot 9",
  "Ashgrove House Tea No. 2",
  "Marrowind Garden Second Pick",
  "Tessaly Hill Reserve",
  "Brindle Peak Leaf 14",
  "Okumara Hearth Blend",
  "Caldmere Morning Cup",
  "Silverfen Estate Select",
  "Hollin Ridge Spring Harvest",
  "Qing Yuan Lantern No. 3",
].map((name, i) => ({
  key: `fictional_${i}`,
  name,
  category: "",
  country: "",
  region: "",
  description: "",
  fictional: true,
}));

const orNull = (s: string): string | null => (s === "" ? null : s);

/** The text the actor sends: `embeddingTextFor` over the tea's row. */
const describeTea = (t: Tea): string =>
  embeddingTextFor({ type: TYPE, id: t.key }, {
    name: t.name,
    description: orNull(t.description),
    category: orNull(t.category),
    region: orNull(t.region),
    country: orNull(t.country),
  } as unknown as ItemRow);

/** An axis as the decider reads it: same id and five levels as v1. */
type Wording = {
  readonly label: string;
  readonly levels: readonly [string, string, string, string, string];
};

/** Tea-native axis and level words (ids and level count unchanged). */
export const TEA_WORDS: Readonly<Record<string, Wording>> = {
  strength: {
    label: "Strength and body of the brewed cup",
    levels: [
      "Very light and delicate",
      "Light",
      "Medium-bodied",
      "Full and brisk",
      "Very strong and malty",
    ],
  },
  bitterness: {
    label: "Bitterness and astringency (the drying grip on the tongue)",
    levels: [
      "Smooth, no bitterness or astringency",
      "Slightly brisk",
      "Noticeably brisk or astringent",
      "Bitter and astringent",
      "Very bitter and mouth-drying",
    ],
  },
  sweetness: {
    label: "Natural sweetness in the cup (honey, fruit, sweet aftertaste)",
    levels: [
      "Not sweet",
      "A faint sweetness",
      "Gently sweet",
      "Sweet",
      "Very sweet",
    ],
  },
  floral: {
    label: "Floral or fragrant aroma (orchid, jasmine, muscatel, blossom)",
    levels: [
      "No floral aroma",
      "A faint floral note",
      "Some floral fragrance",
      "Clearly floral",
      "Intensely perfumed",
    ],
  },
  grassy: {
    label:
      "Fresh green, vegetal taste (cut grass, spinach, seaweed, steamed greens)",
    levels: [
      "Not vegetal at all",
      "A hint of fresh green",
      "Somewhat vegetal",
      "Clearly grassy and vegetal",
      "Intensely grassy, like seaweed or spinach",
    ],
  },
  earthy: {
    label:
      "Earthy, woody or aged character (forest floor, damp wood, leather, mushroom)",
    levels: [
      "Not earthy",
      "A hint of wood or earth",
      "Somewhat earthy or woody",
      "Clearly earthy",
      "Deeply earthy, like forest floor",
    ],
  },
  roast: {
    label:
      "Roasted, toasty or smoky character from firing (charcoal, toasted grain, smoke)",
    levels: [
      "Fresh, not roasted",
      "A light toastiness",
      "Toasty",
      "Clearly roasted",
      "Heavily roasted or smoky",
    ],
  },
};

/** The actor's question frame today (`flavourQuestions`). */
const V1_FRAME = (label: string): string =>
  `${label} of this tea, as it usually tastes. ` +
  "Answer from what is known about this product or its style; if you " +
  "do not know this product and nothing here tells you, spread your answer.";

const origin = (t: Tea): string =>
  [t.region, t.country.toLowerCase().replace(/_/g, " ")]
    .filter((x) => x !== "")
    .join(", ");

/** The kind of tea and its origin, stated in the question. */
const KIND_FRAME = (label: string, t: Tea): string => {
  const kind = t.category === "" ? "" : `${t.category.replace(/_/g, "-")} tea`;
  const from = origin(t);
  const context =
    kind === "" && from === ""
      ? ""
      : ` This one is ${kind === "" ? "a tea" : `a ${kind}`}${from === "" ? "" : ` from ${from}`}.`;
  return (
    `${label} of a typical cup of this tea.${context} ` +
    "A tea of a known kind (a named style such as sencha, Darjeeling, Da Hong Pao, " +
    "shou pu-erh or chamomile, or a stated category and origin) tastes like that " +
    "kind usually does: answer for the typical cup of that kind. Only if neither " +
    "the name nor the details say what kind of tea this is, spread your answer."
  );
};

type Variant = (t: Tea) => Record<string, Question>;

const build =
  (
    words: (axis: FlavourAxis) => Wording,
    frame: (label: string, t: Tea) => string,
  ): Variant =>
  (t) =>
    Object.fromEntries(
      FLAVOUR_AXES[TYPE].map((axis) => {
        const w = words(axis);
        return [
          axis.id,
          {
            type: "score" as const,
            instructions: frame(w.label, t),
            criteria: [...w.levels],
          },
        ];
      }),
    );

const v1Words = (axis: FlavourAxis): Wording => ({
  label: axis.label,
  levels: axis.levels,
});
const teaWords = (axis: FlavourAxis): Wording =>
  TEA_WORDS[axis.id] ?? v1Words(axis);

export const VARIANTS: Readonly<Record<string, Variant>> = {
  /** Lexicon v1, as the actor asks it. */
  v1: build(v1Words, (label) => V1_FRAME(label)),
  /** 1. Tea-native axis and level words, v1's question frame. */
  tea1: build(teaWords, (label) => V1_FRAME(label)),
  /** 2. Tea words plus the kind-and-origin frame. */
  tea2: build(teaWords, KIND_FRAME),
  /** Control for 2: v1 words with the kind-and-origin frame. */
  frame: build(v1Words, KIND_FRAME),
};

type Row = {
  variant: string;
  key: string;
  category: string;
  fictional: boolean;
  repeat: number;
  axes: Record<string, { level: number; p: number } | null>;
  ms: number;
  usd: number;
  error?: string;
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.05 });
  const from = arg("from");
  const floor = Number(arg("floor") ?? String(FLOOR));
  if (from !== undefined) {
    const stored = readJsonl<Row>(from);
    for (const v of [...new Set(stored.map((r) => r.variant))]) {
      const rows = stored.filter((r) => r.variant === v);
      report(
        v,
        rows,
        floor,
        rows.reduce((s, r) => s + r.usd, 0),
      );
    }
    return;
  }
  const variantName = arg("variant") ?? "v1";
  const variant = VARIANTS[variantName];
  if (variant === undefined)
    throw new Error(
      `unknown --variant ${variantName}; one of ${Object.keys(VARIANTS).join(", ")}`,
    );
  const repeats = Number(arg("repeats") ?? "2");
  const teas = [...loadSet(), ...FICTIONAL].slice(0, args.limit);
  const jobs = teas.flatMap((t) =>
    Array.from({ length: t.fictional ? 1 : repeats }, (_, repeat) => ({
      t,
      repeat,
    })),
  );
  console.error(
    `variant ${variantName} · ${teas.length} teas (${FICTIONAL.length} invented) · ${jobs.length} calls`,
  );
  if (args.dryRun) {
    const t = teas[0];
    if (t === undefined) return;
    const body = decisionBody(
      [{ type: "text", text: describeTea(t) }],
      variant(t),
    );
    console.log(JSON.stringify(body, null, 2).slice(0, 3000));
    const chars = JSON.stringify(body).length;
    console.log(
      `estimate: ${jobs.length} calls × ~${Math.round(chars / 4)} tokens ≈ ${usd((jobs.length * chars * 0.1) / 4e6)}`,
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const rows: Row[] = [];
  await pool(
    jobs,
    args.concurrency,
    async ({ t, repeat }) => {
      const base = {
        variant: variantName,
        key: t.key,
        category: t.category,
        fictional: t.fictional,
        repeat,
      };
      try {
        const result = await decide(
          [{ type: "text", text: describeTea(t) }],
          variant(t),
        );
        budget.add(result.usd);
        const axes: Row["axes"] = {};
        // Score answers come back keyed by level index, so any wording maps.
        for (const axis of FLAVOUR_AXES[TYPE])
          axes[axis.id] = levelOf(result.answers[axis.id], axis);
        const row: Row = { ...base, axes, ms: result.ms, usd: result.usd };
        rows.push(row);
        appendJsonl(args.out, row);
      } catch (error) {
        budget.fail(error);
        rows.push({
          ...base,
          axes: {},
          ms: 0,
          usd: 0,
          error: String(error).slice(0, 200),
        });
      }
    },
    () => !budget.open,
  );
  if (budget.stopped !== null) console.error(`stopped: ${budget.stopped}`);
  report(variantName, rows, floor, budget.spent);
};

export const report = (
  variant: string,
  rows: readonly Row[],
  floor: number,
  spent: number,
) => {
  const set = loadSet();
  const ok = rows.filter((r) => r.error === undefined);
  const first = ok.filter((r) => r.repeat === 0);
  const blank = (a: { p: number } | null | undefined): boolean =>
    a === null || a === undefined || a.p < floor;
  const levelAt = (key: string, axis: string): number | null => {
    const a = first.find((r) => r.key === key)?.axes[axis];
    return a === null || a === undefined || a.p < floor ? null : a.level;
  };
  const meanOf = (keys: readonly string[], axis: string) => {
    const v = keys
      .map((k) => levelAt(k, axis))
      .filter((x): x is number => x !== null);
    return {
      mean:
        v.length === 0 ? Number.NaN : v.reduce((s, x) => s + x, 0) / v.length,
      n: v.length,
    };
  };
  const axisIds = FLAVOUR_AXES[TYPE].map((a) => a.id);
  const blanksOf = (r: Row) => axisIds.filter((id) => blank(r.axes[id])).length;
  const mean = (xs: readonly number[]) =>
    xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
  const real = first.filter((r) => !r.fictional);
  const meanBlank = mean(real.map(blanksOf));
  console.log(
    `\n## ${variant} · floor ${floor} · ${real.length} real teas scored`,
  );
  console.log(
    `\nMean blank axes per tea: **${meanBlank.toFixed(2)} of 7** → ${meanBlank < 3 ? "meets the goal (< 3)" : "misses the goal (< 3)"}`,
  );
  console.log("\n| Axis | Blank | Mean top p |");
  console.log("|---|---|---|");
  for (const id of axisIds) {
    const as = real.map((r) => r.axes[id]);
    console.log(
      `| ${id} | ${pct(as.filter(blank).length, as.length)} | ${mean(as.map((a) => a?.p ?? 0)).toFixed(3)} |`,
    );
  }
  console.log("\n| Category | Mean blank of 7 |");
  console.log("|---|---|");
  for (const cat of [...new Set(set.map((t) => t.category))]) {
    const rs = real.filter((r) => r.category === cat);
    console.log(`| ${cat} | ${mean(rs.map(blanksOf)).toFixed(2)} |`);
  }
  const keys = (pred: (t: Tea) => boolean) =>
    set.filter(pred).map((t) => t.key);
  const isGreen = (t: Tea) =>
    t.category === "green" && !["Hojicha", "Genmaicha"].includes(t.name);
  const roasted = [
    "Da Hong Pao",
    "Shui Xian Wuyi Rock Tea",
    "Charcoal Roasted Tieguanyin",
    "Hojicha",
  ];
  const checks: [string, string[], string[], string][] = [
    [
      "green grassier than black",
      keys(isGreen),
      keys((t) => t.category === "black"),
      "grassy",
    ],
    [
      "roasted oolongs and hojicha roastier than greens",
      keys((t) => roasted.includes(t.name)),
      keys(isGreen),
      "roast",
    ],
    [
      "pu-erh earthier than green",
      keys((t) => t.category === "pu_erh"),
      keys(isGreen),
      "earthy",
    ],
    [
      "black stronger than white",
      keys((t) => t.category === "black"),
      keys((t) => t.category === "white"),
      "strength",
    ],
  ];
  console.log("\n1. Style direction (means over answered axes)");
  console.log("| Check | Axis | Higher group | Lower group | Holds |");
  console.log("|---|---|---|---|---|");
  let all1 = true;
  for (const [label, hi, lo, axis] of checks) {
    const h = meanOf(hi, axis);
    const l = meanOf(lo, axis);
    const holds = h.mean > l.mean;
    all1 &&= holds;
    console.log(
      `| ${label} | ${axis} | ${h.mean.toFixed(2)} (${h.n}/${hi.length} answered) | ${l.mean.toFixed(2)} (${l.n}/${lo.length} answered) | ${holds ? "yes" : "NO"} |`,
    );
  }
  console.log("\n2. Bitterness vs IBU: no tea analogue, skipped.");
  let agree = 0;
  let compared = 0;
  const repeated = new Set<string>();
  for (const r of ok.filter((x) => x.repeat > 0 && !x.fictional)) {
    const base = first.find((x) => x.key === r.key);
    if (base === undefined) continue;
    repeated.add(r.key);
    for (const id of axisIds) {
      const a = r.axes[id];
      const b = base.axes[id];
      const la = blank(a) ? null : (a?.level ?? null);
      const lb = blank(b) ? null : (b?.level ?? null);
      compared++;
      if (la === lb) agree++;
    }
  }
  const agreeOk = compared > 0 && agree / compared >= 0.95;
  console.log(
    `\n3. Repeat agreement: ${pct(agree, compared)} of ${compared} axis answers on ${repeated.size} teas → ${agreeOk ? "passes" : "FAILS"}`,
  );
  const fAxes = first
    .filter((r) => r.fictional)
    .flatMap((r) => axisIds.map((id) => r.axes[id]));
  const nulls = fAxes.filter(blank).length;
  const fOk = fAxes.length > 0 && nulls / fAxes.length >= 0.8;
  console.log(
    `\n4. Invented teas blank: ${pct(nulls, fAxes.length)} of ${fAxes.length} axes → ${fOk ? "passes" : "FAILS"}`,
  );
  console.log(
    `\ncheck 1 ${all1 ? "passes" : "FAILS"} · p50 ${p50(ok.map((r) => r.ms))} ms · ${usd(spent)}`,
  );
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
