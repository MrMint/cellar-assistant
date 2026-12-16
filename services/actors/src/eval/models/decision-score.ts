/**
 * Scores `decision-bakeoff.ts` against `labelled.ts`, beside the label read's
 * own policies on the same photos.
 *
 *   bun src/eval/models/decision-score.ts <decisions.jsonl> \
 *     --reads <label-bakeoff.jsonl> [--variant prod]
 *
 * Outcomes per field are `consensus.ts`'s: the costly one is **WRONG,
 * unflagged** — a wrong value the form pre-fills as sure. Policies:
 *
 *  - `single`: the first read, with the model's own fieldConfidence.
 *  - `shipped`: `voteLabelReads` over three reads (needs `--repeats 3`).
 *  - `verify τ`: the first read's values, "check" when the decision model
 *    gives `v_<field>` a probability under τ. One read + one decision call.
 *  - `hybrid τ`: as `verify τ`, but every closed-vocabulary field is the
 *    decision model's own `c_<field>` choice (omitted on NOT_DETERMINABLE,
 *    "check" under τ confidence).
 *
 * Then calibration — does a probability of p mean right p of the time? — for
 * the `v_` checks and the `c_` choices, and how well `legible` separates the
 * readable photos from the rest.
 */
import { readFileSync } from "node:fs";
import type { ItemType } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import { voteLabelReads } from "../../lib/ai/label-vote.ts";
import { CONSTRAINED_ITEM_ATTRIBUTES } from "../../lib/ai/vocabulary.ts";
import { filled, get, same } from "./consensus.ts";
import { NOT_DETERMINABLE, questionKey } from "./decision-bakeoff.ts";
import type { Answer } from "./decisions.ts";

type ReadRow = {
  variant: string;
  key: string;
  type: ItemType;
  usd?: number;
  answer?: Record<string, unknown> | null;
};

type DecisionRow = {
  key: string;
  type: ItemType;
  ms?: number;
  usd?: number;
  inputTokens?: number;
  error?: string;
  blocked?: string;
  answers?: Record<string, Answer>;
};

type Outcome = "right" | "wrong" | "rightFlag" | "wrongFlag" | "omit";
type Verdict = { value: unknown; flagged: boolean } | null;

const jsonl = <T>(file: string): T[] =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const truthChecks = (key: string): [string, unknown][] => {
  const truth = LABELLED[key];
  if (truth?.legible !== true) return [];
  const checks: [string, unknown][] = [];
  if (truth.brand !== "") checks.push(["brandName", truth.brand]);
  if (truth.country !== undefined) checks.push(["country", truth.country]);
  for (const [k, v] of Object.entries(truth.attrs ?? {})) {
    if (v !== undefined && v !== null) checks.push([k, v]);
  }
  return checks;
};

const noul = (a: Answer | undefined): number | undefined =>
  a?.type === "noul" ? a.noul : undefined;

const pct = (x: number, total: number) =>
  `${((100 * x) / Math.max(1, total)).toFixed(1)}%`;

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

const main = () => {
  const file = process.argv[2];
  const readsFile = arg("reads");
  if (file === undefined || readsFile === undefined) {
    throw new Error("usage: decision-score.ts <decisions.jsonl> --reads <f>");
  }
  const base = arg("variant") ?? "prod";
  const decisions = new Map<string, DecisionRow>();
  for (const row of jsonl<DecisionRow>(file)) {
    if (row.answers !== undefined) decisions.set(row.key, row);
  }
  const reads = new Map<string, ReadRow[]>();
  for (const row of jsonl<ReadRow>(readsFile)) {
    if (row.variant.split("@")[0] !== base || !row.answer) continue;
    reads.set(row.key, [...(reads.get(row.key) ?? []), row]);
  }
  for (const list of reads.values()) {
    list.sort((a, b) => a.variant.localeCompare(b.variant));
  }

  const constrained = (type: ItemType) =>
    new Set(CONSTRAINED_ITEM_ATTRIBUTES[type].map((a) => a.field));

  const policies: [
    string,
    (key: string, type: ItemType, f: string) => Verdict,
  ][] = [
    [
      "single",
      (key, type, f) => {
        const a = reads.get(key)?.[0]?.answer ?? {};
        const v = get(a, type, f);
        const own = (
          a.fieldConfidence as Record<string, unknown> | undefined
        )?.[f];
        return filled(v) ? { value: v, flagged: own === "check" } : null;
      },
    ],
    [
      "shipped (3 reads)",
      (key, type, f) => {
        const list = reads.get(key) ?? [];
        if (list.length < 3) return null;
        const voted = voteLabelReads(
          type,
          list.slice(0, 3).map((r) => r.answer ?? {}),
        );
        const v = get(voted, type, f);
        const flag = (
          voted.fieldConfidence as Record<string, unknown> | undefined
        )?.[f];
        return filled(v) ? { value: v, flagged: flag === "check" } : null;
      },
    ],
  ];
  for (const tau of [0.5, 0.7, 0.8, 0.9]) {
    const verify = (key: string, type: ItemType, f: string): Verdict => {
      const a = reads.get(key)?.[0]?.answer ?? {};
      const v = get(a, type, f);
      if (!filled(v)) return null;
      const p = noul(decisions.get(key)?.answers?.[questionKey("v", f)]);
      return { value: v, flagged: p === undefined || p < tau };
    };
    policies.push([`verify ${tau}`, verify]);
    // One read for the free fields, as it came; the decision model's own
    // choice for the closed-vocabulary ones. One read + one decision call.
    policies.push([
      `split ${tau}`,
      (key, type, f) => {
        const single = policies[0]?.[1];
        if (!constrained(type).has(f)) return single?.(key, type, f) ?? null;
        const c = decisions.get(key)?.answers?.[questionKey("c", f)];
        if (c?.type !== "choice" || c.choice === NOT_DETERMINABLE) return null;
        return { value: c.choice, flagged: c.confidence < tau };
      },
    ]);
    policies.push([
      `hybrid ${tau}`,
      (key, type, f) => {
        if (!constrained(type).has(f)) return verify(key, type, f);
        const c = decisions.get(key)?.answers?.[questionKey("c", f)];
        if (c?.type !== "choice" || c.choice === NOT_DETERMINABLE) return null;
        return { value: c.choice, flagged: c.confidence < tau };
      },
    ]);
  }

  // Only photos every policy can score: a decision row and three reads.
  const keys = [...decisions.keys()].filter(
    (k) => truthChecks(k).length > 0 && (reads.get(k)?.length ?? 0) >= 1,
  );
  const threeReads = keys.filter((k) => (reads.get(k)?.length ?? 0) >= 3);
  // Fields split by kind: a closed vocabulary (what `c_` answers) or free
  // text and numbers (brand, region, vintage, ABV), which only `v_` checks.
  const classes: [string, (type: ItemType, f: string) => boolean][] = [
    ["all fields", () => true],
    ["closed-vocabulary fields", (type, f) => constrained(type).has(f)],
    ["free fields", (type, f) => !constrained(type).has(f)],
  ];
  for (const [label, inClass] of classes) {
    const table: Record<string, string | number>[] = [];
    for (const [name, policy] of policies) {
      const scope = name.startsWith("shipped") ? threeReads : keys;
      if (scope.length === 0) continue;
      const t: Record<Outcome, number> = {
        right: 0,
        wrong: 0,
        rightFlag: 0,
        wrongFlag: 0,
        omit: 0,
      };
      for (const key of scope) {
        const type = decisions.get(key)?.type ?? "WINE";
        for (const [f, want] of truthChecks(key)) {
          if (!inClass(type, f)) continue;
          const d = policy(key, type, f);
          if (d === null) t.omit++;
          else if (same(f, d.value, want))
            d.flagged ? t.rightFlag++ : t.right++;
          else d.flagged ? t.wrongFlag++ : t.wrong++;
        }
      }
      const total = Object.values(t).reduce((s, x) => s + x, 0);
      table.push({
        policy: name,
        photos: scope.length,
        "right, unflagged": pct(t.right, total),
        "WRONG, unflagged": pct(t.wrong, total),
        "right, check": pct(t.rightFlag, total),
        "wrong, check": pct(t.wrongFlag, total),
        omitted: pct(t.omit, total),
        fields: total,
      });
    }
    console.log(`\nPer-field outcomes, ${label} (legible photos)`);
    console.table(table);
  }

  // Calibration: bucket each probability, then how often it was right.
  const buckets = [0, 0.2, 0.4, 0.6, 0.8, 0.9, 0.95, 1.0001];
  const calibrate = (pairs: [number, boolean][]) =>
    buckets.slice(0, -1).map((lo, i) => {
      const hi = buckets[i + 1] ?? 1;
      const inside = pairs.filter(([p]) => p >= lo && p < hi);
      const right = inside.filter(([, ok]) => ok).length;
      return {
        p: `${lo.toFixed(2)}–${Math.min(1, hi).toFixed(2)}`,
        n: inside.length,
        "actually right": inside.length === 0 ? "-" : pct(right, inside.length),
      };
    });
  const verifyPairs: [number, boolean][] = [];
  const choicePairs: [number, boolean][] = [];
  let notDeterminable = 0;
  for (const key of keys) {
    const row = decisions.get(key);
    const type = row?.type ?? "WINE";
    const first = reads.get(key)?.[0]?.answer ?? {};
    for (const [f, want] of truthChecks(key)) {
      const p = noul(row?.answers?.[questionKey("v", f)]);
      const v = get(first, type, f);
      if (p !== undefined && filled(v)) verifyPairs.push([p, same(f, v, want)]);
      const c = row?.answers?.[questionKey("c", f)];
      if (c?.type === "choice") {
        if (c.choice === NOT_DETERMINABLE) notDeterminable++;
        else choicePairs.push([c.confidence, same(f, c.choice, want)]);
      }
    }
  }
  console.log("\nCalibration of v_ checks: P(first read's value is right)");
  console.table(calibrate(verifyPairs));
  console.log(
    `Calibration of c_ choices: confidence vs. chosen value right ` +
      `(${notDeterminable} answered ${NOT_DETERMINABLE})`,
  );
  console.table(calibrate(choicePairs));

  // Legibility over every photo with a decision, legible or not.
  const leg = { tp: 0, fn: 0, tn: 0, fp: 0 };
  for (const [key, row] of decisions) {
    const truth = LABELLED[key];
    const p = noul(row.answers?.legible);
    if (truth === undefined || p === undefined) continue;
    if (truth.legible) p >= 0.5 ? leg.tp++ : leg.fn++;
    else p < 0.5 ? leg.tn++ : leg.fp++;
  }
  console.log(
    `\nlegible ≥ 0.5: ${leg.tp} legible kept, ${leg.fn} legible refused, ` +
      `${leg.tn} illegible refused, ${leg.fp} illegible passed`,
  );

  const rows = [...decisions.values()];
  const usd = rows.reduce((s, r) => s + (r.usd ?? 0), 0);
  const ms = rows.map((r) => r.ms ?? 0);
  const tokens = rows.map((r) => r.inputTokens ?? 0);
  const readUsd = [...reads.values()]
    .map((l) => l[0]?.usd ?? 0)
    .filter((x) => x > 0);
  const perRead =
    readUsd.reduce((s, x) => s + x, 0) / Math.max(1, readUsd.length);
  console.log(
    `${rows.length} decision calls: ` +
      `${((100 * usd) / Math.max(1, rows.length)).toFixed(4)}¢ each, ` +
      `median ${quantile(tokens, 0.5)} input tokens, ` +
      `latency p50 ${quantile(ms, 0.5)} ms / p90 ${quantile(ms, 0.9)} ms. ` +
      `One read ${(100 * perRead).toFixed(3)}¢, so ` +
      `read + decision ${(100 * (perRead + usd / Math.max(1, rows.length))).toFixed(3)}¢ ` +
      `against three reads ${(300 * perRead).toFixed(3)}¢.`,
  );
  const failed = jsonl<DecisionRow>(file).filter((r) => r.error || r.blocked);
  if (failed.length > 0) {
    console.log(`${failed.length} calls failed or were blocked:`);
    for (const r of failed.slice(0, 5)) {
      console.log(`  ${r.key}: ${r.error ?? `blocked: ${r.blocked}`}`);
    }
  }
};

if (import.meta.main) main();
