/**
 * P11 · flavour profiles (decisions build, part C): one `score` question per
 * lexicon axis, per item. There is no ground truth, so the gate is coherence
 * (L12), and all four checks must pass:
 *
 * 1. across the seeded catalogue, an axis's mean level differs by style in the
 *    expected direction: stouts roastier than lagers, IPAs more bitter than
 *    wheat beers, Islay whisky smokier than bourbon, dark roasts more roast
 *    than light roasts;
 * 2. beer bitterness correlates with stated IBU where the seed has it
 *    (Spearman ρ ≥ 0.5);
 * 3. repeated calls on the same input agree on the level for ≥ 95% of axes;
 * 4. unknown or fictional items get `null` axes (p < 0.5) on ≥ 80% of axes.
 *
 *   GEMINI_API_KEY=… bun src/eval/models/p11-flavour-profile.ts --max-usd 0.1
 *     [--repeats 2] [--floor 0.5] [--out rows.jsonl] [--dry-run]
 *   bun src/eval/models/p11-flavour-profile.ts --from rows.jsonl [--floors 0,0.3,0.5]
 *
 * The catalogue is the demo seed's (`scripts/demo-seed-data.ts`, 58 items),
 * imported directly: the profile reads what the item page shows (name, brand,
 * country, attributes, description). A level is the most likely one when its
 * probability is at least the floor, else `null`.
 */
import {
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  type FlavourAxis,
  type ItemType,
} from "@cellar-assistant/contracts";
import { type DemoItem, ITEMS } from "../../../scripts/demo-seed-data.ts";
import {
  type Answer,
  decide,
  decisionBody,
  type Question,
} from "./decisions.ts";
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

type Subject = {
  readonly key: string;
  readonly type: ItemType;
  readonly name: string;
  readonly brand: string;
  readonly country: string;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly description?: string;
  readonly fictional: boolean;
};

/** Invented names, no style or description: nothing to know them by. */
const FICTIONAL: readonly Subject[] = (
  [
    ["BEER", "Brennholt Kessel No. 7", "Brennholt"],
    ["BEER", "Quarrel & Quill Thursday", "Quarrel & Quill"],
    ["BEER", "Olvenmark Halvtid", "Olvenmark"],
    ["WINE", "Domaine de Vérolle Cuvée Aster", "Domaine de Vérolle"],
    ["WINE", "Tallow Creek Number Four", "Tallow Creek"],
    ["SPIRIT", "Quillmoor Edition 3", "Quillmoor"],
    ["SPIRIT", "Harrowgate Spirit Works Blue Label", "Harrowgate"],
    ["COFFEE", "Mossback Roasters House Lot 12", "Mossback Roasters"],
    ["COFFEE", "Ferrow Coffee Project B", "Ferrow"],
    ["SAKE", "Kirinoha Tsuki", "Kirinoha Shuzo"],
    ["TEA", "Wenlow Estate Lot 9", "Wenlow"],
    ["TEA", "Ashgrove House Tea No. 2", "Ashgrove"],
  ] as const
).map(([type, name, brand], i) => ({
  key: `fictional_${i}`,
  type,
  name,
  brand,
  country: "",
  attrs: {},
  fictional: true,
}));

const fromDemo = (item: DemoItem): Subject => ({
  key: item.key,
  type: item.type,
  name: item.name,
  brand: item.brand,
  country: item.country,
  attrs: item.attrs,
  ...(item.description === undefined ? {} : { description: item.description }),
  fictional: false,
});

/** What the item page shows, minus the owner's opinion (`score`). */
export const describeSubject = (s: Subject): string => {
  const attrs = Object.entries(s.attrs)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${String(v)}`);
  return [
    `A ${s.type.toLowerCase()}: ${s.name}`,
    s.brand === "" ? null : `Producer: ${s.brand}`,
    s.country === "" ? null : `Country: ${s.country}`,
    ...attrs,
    s.description === undefined ? null : `Description: ${s.description}`,
  ]
    .filter((x): x is string => x !== null)
    .join("\n");
};

export const questionsFor = (type: ItemType): Record<string, Question> =>
  Object.fromEntries(
    FLAVOUR_AXES[type].map((axis) => [
      axis.id,
      {
        type: "score" as const,
        instructions:
          `${axis.prompt ?? axis.label} of this ${type.toLowerCase()}, as it usually tastes. ` +
          "Answer from what is known about this product or its style; if you " +
          "do not know this product and nothing here tells you, spread your answer.",
        criteria: [...(axis.promptLevels ?? axis.levels)],
      },
    ]),
  );

/** The most likely level and its probability (keys may be indices or level texts). */
export const levelOf = (
  answer: Answer | undefined,
  axis: FlavourAxis,
): { level: number; p: number } | null => {
  if (answer?.type !== "score") return null;
  let best = -1;
  let bestP = -1;
  for (const [key, p] of Object.entries(answer.probabilities)) {
    const index = /^\d+$/.test(key) ? Number(key) : axis.levels.indexOf(key);
    if (index >= 0 && p > bestP) {
      best = index;
      bestP = p;
    }
  }
  return best < 0
    ? { level: Math.round(answer.score), p: answer.confidence }
    : { level: best, p: bestP };
};

type Row = {
  key: string;
  type: ItemType;
  fictional: boolean;
  repeat: number;
  axes: Record<string, { level: number; p: number } | null>;
  ms: number;
  usd: number;
  error?: string;
};

const spearman = (xs: readonly number[], ys: readonly number[]): number => {
  const rank = (v: readonly number[]) => {
    const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(v.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]?.[0] === order[i]?.[0]) j++;
      for (let k = i; k <= j; k++) r[order[k]?.[1] ?? 0] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  const a = rank(xs);
  const b = rank(ys);
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += ((a[i] ?? 0) - ma) * ((b[i] ?? 0) - mb);
    da += ((a[i] ?? 0) - ma) ** 2;
    db += ((b[i] ?? 0) - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
};

const main = async () => {
  const args = commonArgs({ maxUsd: 0.1 });
  const from = arg("from");
  if (from !== undefined) {
    // Rescore a stored run at other floors, with no calls.
    const stored = readJsonl<Row>(from);
    for (const f of (arg("floors") ?? "0,0.3,0.4,0.5").split(",").map(Number)) {
      report(
        stored,
        f,
        stored.reduce((s, r) => s + r.usd, 0),
      );
    }
    return;
  }
  const repeats = Number(arg("repeats") ?? "2");
  const subjects = [...ITEMS.map(fromDemo), ...FICTIONAL].slice(0, args.limit);
  const jobs = subjects.flatMap((s) =>
    Array.from({ length: repeats }, (_, repeat) => ({ s, repeat })),
  );
  console.error(
    `${subjects.length} items (${FICTIONAL.length} fictional) × ${repeats} · lexicon v${FLAVOUR_LEXICON_VERSION}`,
  );
  if (args.dryRun) {
    const s = subjects[0];
    if (s === undefined) return;
    const body = decisionBody(
      [{ type: "text", text: describeSubject(s) }],
      questionsFor(s.type),
    );
    console.log(JSON.stringify(body, null, 2).slice(0, 2500));
    console.log(
      `estimate: ${jobs.length} calls × ~${Math.round(JSON.stringify(body).length / 4)} tokens ≈ ${usd((jobs.length * JSON.stringify(body).length * 0.1) / 4e6)}`,
    );
    return;
  }
  const budget = new Budget(args.maxUsd);
  const rows: Row[] = [];
  await pool(
    jobs,
    args.concurrency,
    async ({ s, repeat }) => {
      try {
        const result = await decide(
          [{ type: "text", text: describeSubject(s) }],
          questionsFor(s.type),
        );
        budget.add(result.usd);
        const axes: Row["axes"] = {};
        for (const axis of FLAVOUR_AXES[s.type])
          axes[axis.id] = levelOf(result.answers[axis.id], axis);
        const row: Row = {
          key: s.key,
          type: s.type,
          fictional: s.fictional,
          repeat,
          axes,
          ms: result.ms,
          usd: result.usd,
        };
        rows.push(row);
        appendJsonl(args.out, row);
      } catch (error) {
        budget.fail(error);
        rows.push({
          key: s.key,
          type: s.type,
          fictional: s.fictional,
          repeat,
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
  report(rows, Number(arg("floor") ?? "0.5"), budget.spent);
};

export const report = (rows: readonly Row[], floor: number, spent: number) => {
  const ok = rows.filter((r) => r.error === undefined);
  const first = ok.filter((r) => r.repeat === 0);
  const levelAt = (key: string, axis: string): number | null => {
    const a = first.find((r) => r.key === key)?.axes[axis];
    return a === null || a === undefined || a.p < floor ? null : a.level;
  };
  const meanOf = (keys: readonly string[], axis: string) => {
    const v = keys
      .map((k) => levelAt(k, axis))
      .filter((x): x is number => x !== null);
    return v.length === 0
      ? Number.NaN
      : v.reduce((s, x) => s + x, 0) / v.length;
  };
  const style = (pred: (i: DemoItem) => boolean) =>
    ITEMS.filter(pred).map((i) => i.key);
  const s = (i: DemoItem, v: string) =>
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- attrs hold the fixture's attribute values, JSON scalars by the fixture schema; String() never meets an object
    String(i.attrs.style ?? i.attrs.spiritType ?? i.attrs.roastLevel ?? "") ===
    v;
  const checks: [string, string[], string[], string][] = [
    [
      "stouts roastier than lagers",
      style((i) => s(i, "STOUT")),
      style((i) =>
        ["PILSENER_PILSNER_PILS", "HELLES"].includes(String(i.attrs.style)),
      ),
      "roast",
    ],
    [
      "IPAs more bitter than wheat beers",
      style((i) => s(i, "INDIA_PALE_ALE")),
      style((i) =>
        ["HEFEWEIZEN", "WITBIER", "WEIZENBOCK"].includes(String(i.attrs.style)),
      ),
      "bitterness",
    ],
    [
      "Islay whisky smokier than bourbon",
      style((i) => i.name.startsWith("Lagavulin")),
      style((i) => s(i, "BOURBON")),
      "smoke",
    ],
    [
      "dark roasts more roast than light",
      style((i) => i.type === "COFFEE" && s(i, "DARK")),
      style((i) => i.type === "COFFEE" && s(i, "LIGHT")),
      "roast",
    ],
  ];
  console.log(`\nfloor ${floor} · ${first.length} items scored`);
  console.log("\n1. Style direction");
  console.log("| Check | Axis | Higher group | Lower group | Holds |");
  console.log("|---|---|---|---|---|");
  let all1 = true;
  for (const [label, hi, lo, axis] of checks) {
    const h = meanOf(hi, axis);
    const l = meanOf(lo, axis);
    const holds = h > l;
    all1 &&= holds;
    console.log(
      `| ${label} | ${axis} | ${h.toFixed(2)} (n=${hi.length}) | ${l.toFixed(2)} (n=${lo.length}) | ${holds ? "yes" : "NO"} |`,
    );
  }
  const beers = ITEMS.filter(
    (i) =>
      i.type === "BEER" &&
      typeof i.attrs.internationalBitternessUnit === "number",
  );
  const pairs = beers
    .map(
      (i) =>
        [
          i.attrs.internationalBitternessUnit as number,
          levelAt(i.key, "bitterness"),
        ] as const,
    )
    .filter((p): p is readonly [number, number] => p[1] !== null);
  const rho = spearman(
    pairs.map((p) => p[0]),
    pairs.map((p) => p[1]),
  );
  console.log(
    `\n2. Bitterness vs IBU: Spearman ρ = ${rho.toFixed(2)} over ${pairs.length} beers (${beers.length - pairs.length} null) → ${rho >= 0.5 ? "passes" : "FAILS"}`,
  );
  let agree = 0;
  let compared = 0;
  for (const r of ok.filter((x) => x.repeat > 0 && !x.fictional)) {
    const base = first.find((x) => x.key === r.key);
    if (base === undefined) continue;
    for (const [axis, a] of Object.entries(r.axes)) {
      const b = base.axes[axis];
      const la = a === null || a.p < floor ? null : a.level;
      const lb = b === null || b === undefined || b.p < floor ? null : b.level;
      compared++;
      if (la === lb) agree++;
    }
  }
  console.log(
    `\n3. Repeat agreement: ${pct(agree, compared)} of ${compared} axis answers → ${agree / compared >= 0.95 ? "passes" : "FAILS"}`,
  );
  const fict = first.filter((r) => r.fictional);
  const fAxes = fict.flatMap((r) => Object.values(r.axes));
  const nulls = fAxes.filter((a) => a === null || a.p < floor).length;
  console.log(
    `\n4. Fictional items null: ${pct(nulls, fAxes.length)} of ${fAxes.length} axes → ${nulls / fAxes.length >= 0.8 ? "passes" : "FAILS"}`,
  );
  const real = first
    .filter((r) => !r.fictional)
    .flatMap((r) => Object.values(r.axes));
  console.log(
    `   (real catalogue items null: ${pct(real.filter((a) => a === null || a.p < floor).length, real.length)})`,
  );
  console.log(`\ncheck 1 ${all1 ? "passes" : "FAILS"}`);
  console.log(`p50 ${p50(ok.map((r) => r.ms))} ms · ${usd(spent)} (AI Studio)`);
  const errors = rows.filter((r) => r.error !== undefined);
  if (errors.length > 0)
    console.log(`${errors.length} errors, first: ${errors[0]?.error}`);
};

if (import.meta.main) await main();
