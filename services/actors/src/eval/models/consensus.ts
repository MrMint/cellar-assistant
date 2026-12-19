/**
 * Scores agreement across repeated label reads (`label-bakeoff.ts --repeats N`)
 * against `labelled.ts`: does reading a label several times, and flagging or
 * dropping the fields the reads disagree on, catch the wrong ones?
 *
 *   bun src/eval/models/consensus.ts <file.jsonl> [--variant prod]
 *
 * Per field, each policy ends in one of five outcomes. The one that costs the
 * person is **wrong, unflagged**: the form pre-fills a wrong value and marks it
 * sure. A wrong value marked "check" is caught; an omitted one is typed in.
 *
 * Policies, for the first N reads:
 *  - `single`: read 1 as it came, with the model's own fieldConfidence.
 *  - `flag`: the most common value; marked "check" unless all N reads filled
 *    it with the same value.
 *  - `majority`: as `flag`, but omitted unless more than half the reads agree.
 *  - `unanimous`: shown only when all N reads agree; otherwise omitted.
 *  - `shipped` (three reads): `voteLabelReads` itself, as production runs it.
 */
import { readFileSync } from "node:fs";
import { ITEM_ATTRIBUTE_KEY, type ItemType } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import { voteLabelReads } from "../../lib/ai/label-vote.ts";

type Row = {
  variant: string;
  key: string;
  type: ItemType;
  usd?: number;
  answer?: Record<string, unknown> | null;
};

export const norm = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- answer and truth fields are JSON scalars (the structured-output schema and the truth file allow nothing else), so String() never meets an object
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .trim();

export const filled = (v: unknown) => v !== undefined && v !== null && v !== "";

export const get = (
  a: Record<string, unknown>,
  type: ItemType,
  f: string,
): unknown => {
  if (f === "brandName") return a.brandName;
  const bag = a[ITEM_ATTRIBUTE_KEY[type]];
  if (bag !== null && typeof bag === "object" && f in bag) {
    return (bag as Record<string, unknown>)[f];
  }
  return a[f];
};

/** Two values say the same thing (also used against the answer key). */
export const same = (f: string, x: unknown, y: unknown): boolean => {
  if (!filled(x) || !filled(y)) return false;
  if (f === "vintage") return String(x).slice(0, 4) === String(y).slice(0, 4);
  if (f === "alcoholContentPercentage") {
    return Math.abs(Number(x) - Number(y)) <= 0.3;
  }
  if (f === "brandName" || f === "region") {
    const a = norm(x);
    const b = norm(y);
    return a.includes(b) || b.includes(a);
  }
  return norm(x) === norm(y);
};

type Outcome = "right" | "wrong" | "rightFlag" | "wrongFlag" | "omit";

const decide = (
  policy: string,
  f: string,
  vals: unknown[],
  ownConfidence: unknown,
): { value: unknown; flagged: boolean } | null => {
  if (policy === "single") {
    const v = vals[0];
    return filled(v) ? { value: v, flagged: ownConfidence === "check" } : null;
  }
  const got = vals.filter(filled);
  if (got.length === 0) return null;
  const groups: { value: unknown; n: number }[] = [];
  for (const v of got) {
    const g = groups.find((x) => same(f, x.value, v));
    if (g === undefined) groups.push({ value: v, n: 1 });
    else g.n++;
  }
  groups.sort((a, b) => b.n - a.n);
  const top = groups[0];
  if (top === undefined) return null;
  const unanimous = top.n === vals.length;
  if (policy === "unanimous")
    return unanimous ? { value: top.value, flagged: false } : null;
  if (policy === "majority" && top.n * 2 <= vals.length) return null;
  return { value: top.value, flagged: !unanimous };
};

const main = () => {
  const file = process.argv[2];
  if (file === undefined) throw new Error("usage: consensus.ts <file.jsonl>");
  const i = process.argv.indexOf("--variant");
  const base = i === -1 ? "prod" : (process.argv[i + 1] ?? "prod");
  const rows = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row)
    .filter((r) => r.variant.split("@")[0] === base && r.answer);
  const repeats = Math.max(
    ...rows.map((r) => Number(r.variant.split("@")[1] ?? "1")),
  );
  const byKey = new Map<string, Row[]>();
  for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  const ns = [1, 2, 3, 5].filter((n) => n <= repeats);
  const table: Record<string, string | number>[] = [];
  for (const n of ns) {
    for (const policy of n === 1
      ? ["single"]
      : n === 3
        ? ["flag", "majority", "unanimous", "shipped"]
        : ["flag", "majority", "unanimous"]) {
      const t: Record<Outcome, number> = {
        right: 0,
        wrong: 0,
        rightFlag: 0,
        wrongFlag: 0,
        omit: 0,
      };
      let photos = 0;
      for (const [key, list] of byKey) {
        const truth = LABELLED[key];
        if (truth?.legible !== true) continue;
        const reads = [...list]
          .sort((a, b) => a.variant.localeCompare(b.variant))
          .slice(0, n);
        if (reads.length < n) continue;
        photos++;
        const checks: [string, unknown][] = [];
        if (truth.brand !== "") checks.push(["brandName", truth.brand]);
        if (truth.country !== undefined)
          checks.push(["country", truth.country]);
        for (const [k, v] of Object.entries(truth.attrs ?? {})) {
          if (v !== undefined && v !== null) checks.push([k, v]);
        }
        // `shipped`: the vote `providerItemDefaults` runs, on the same reads.
        const voted =
          policy === "shipped"
            ? voteLabelReads(
                reads[0]?.type ?? "WINE",
                reads.map((r) => r.answer ?? {}),
              )
            : null;
        for (const [f, want] of checks) {
          if (voted !== null) {
            const value = get(voted, reads[0]?.type ?? "WINE", f);
            const flagged =
              (voted.fieldConfidence as Record<string, unknown> | undefined)?.[
                f
              ] === "check";
            if (!filled(value)) t.omit++;
            else if (same(f, value, want)) flagged ? t.rightFlag++ : t.right++;
            else flagged ? t.wrongFlag++ : t.wrong++;
            continue;
          }
          const vals = reads.map((r) => get(r.answer ?? {}, r.type, f));
          const own = (
            reads[0]?.answer?.fieldConfidence as
              | Record<string, unknown>
              | undefined
          )?.[f];
          const d = decide(policy, f, vals, own);
          if (d === null) t.omit++;
          else if (same(f, d.value, want))
            d.flagged ? t.rightFlag++ : t.right++;
          else d.flagged ? t.wrongFlag++ : t.wrong++;
        }
      }
      const total = Object.values(t).reduce((s, x) => s + x, 0);
      const pct = (x: number) =>
        `${((100 * x) / Math.max(1, total)).toFixed(1)}%`;
      table.push({
        reads: n,
        policy,
        photos,
        "right, unflagged": pct(t.right),
        "WRONG, unflagged": pct(t.wrong),
        "right, check": pct(t.rightFlag),
        "wrong, check": pct(t.wrongFlag),
        omitted: pct(t.omit),
        fields: total,
      });
    }
  }
  console.table(table);
  const usd = rows.reduce((s, r) => s + (r.usd ?? 0), 0);
  console.log(
    `${rows.length} reads, ${((100 * usd) / Math.max(1, rows.length)).toFixed(3)}¢ each`,
  );
};

if (import.meta.main) main();
