/**
 * Scores a bake-off JSONL against `labelled.ts`.
 *
 *   bun src/eval/models/score.ts <file.jsonl> [--fields-only]
 *
 * Per field: **right** (filled and agrees), **wrong** (filled and disagrees:
 * the costly failure, since the form pre-fills it), **omitted**. Illegible
 * photos score on whether the model said so. `--fields-only` (the
 * suggestions seam) skips name and brand, which were given to the model.
 */
import { readFileSync } from "node:fs";
import { ITEM_ATTRIBUTE_KEY, type ItemType } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";

type Row = {
  variant: string;
  key: string;
  type: ItemType;
  ms?: number;
  usd?: number;
  usage?: { prompt: number; output: number; thoughts: number };
  answer?: Record<string, unknown> | null;
  error?: string;
};

const norm = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- answer and truth fields are JSON scalars (the structured-output schema and the truth file allow nothing else), so String() never meets an object
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const tokens = (s: string) => new Set(norm(s).split(" ").filter(Boolean));

const similar = (a: unknown, b: unknown): boolean => {
  const x = norm(a);
  const y = norm(b);
  if (x === "" || y === "") return false;
  if (x.includes(y) || y.includes(x)) return true;
  const tx = tokens(x);
  const ty = tokens(y);
  const both = [...tx].filter((t) => ty.has(t)).length;
  return both / new Set([...tx, ...ty]).size >= 0.5;
};

const fieldOf = (
  answer: Record<string, unknown>,
  type: ItemType,
  field: string,
): unknown => {
  const bag = answer[ITEM_ATTRIBUTE_KEY[type]];
  if (bag !== null && typeof bag === "object" && field in bag) {
    return (bag as Record<string, unknown>)[field];
  }
  return answer[field];
};

const agrees = (field: string, truth: unknown, got: unknown): boolean => {
  if (field === "vintage")
    return String(got).slice(0, 4) === String(truth).slice(0, 4);
  if (field === "alcoholContentPercentage") {
    return Math.abs(Number(got) - Number(truth)) <= 0.3;
  }
  if (field === "region") return similar(truth, got);
  return norm(got) === norm(truth);
};

const filled = (v: unknown) => v !== undefined && v !== null && v !== "";

const pct = (n: number, d: number) =>
  d === 0 ? "-" : `${Math.round((100 * n) / d)}%`;
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

const main = () => {
  const file = process.argv[2];
  if (file === undefined) throw new Error("usage: score.ts <file.jsonl>");
  const fieldsOnly = process.argv.includes("--fields-only");
  const rows = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row);
  const byVariant = new Map<string, Row[]>();
  for (const r of rows)
    byVariant.set(r.variant, [...(byVariant.get(r.variant) ?? []), r]);

  const table: Record<string, string | number>[] = [];
  const wrongs: string[] = [];
  const byField = new Map<string, number>();
  for (const [variant, list] of byVariant) {
    let right = 0;
    let wrong = 0;
    let omitted = 0;
    let nameRight = 0;
    let legible = 0;
    let illegibleRight = 0;
    let illegible = 0;
    let errors = 0;
    let shouty = 0;
    let nameExact = 0;
    for (const r of list) {
      const truth = LABELLED[r.key];
      if (truth === undefined) continue;
      if (
        r.error !== undefined ||
        r.answer === null ||
        r.answer === undefined
      ) {
        errors++;
        continue;
      }
      const a = r.answer;
      if (!truth.legible) {
        if (fieldsOnly) continue;
        illegible++;
        if (a.labelIsLegible === false) illegibleRight++;
        continue;
      }
      legible++;
      const checks: [string, unknown][] = [];
      if (!fieldsOnly) {
        if (similar(a.name, truth.name)) nameRight++;
        if (norm(a.name) === norm(truth.name)) nameExact++;
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- answer and truth fields are JSON scalars (the structured-output schema and the truth file allow nothing else), so String() never meets an object
        const letters = String(a.name ?? "").replace(/[^\p{L}]/gu, "");
        if (
          letters.length > 3 &&
          letters === letters.toUpperCase() &&
          letters !== letters.toLowerCase()
        )
          shouty++;
        if (truth.brand !== "") checks.push(["brandName", truth.brand]);
      }
      if (truth.country !== undefined) checks.push(["country", truth.country]);
      for (const [k, v] of Object.entries(truth.attrs ?? {})) {
        if (v === undefined || v === null) continue;
        if (
          fieldsOnly &&
          (k === "vintage" ||
            k === "alcoholContentPercentage" ||
            k === "region")
        )
          continue;
        checks.push([k, v]);
      }
      for (const [field, want] of checks) {
        const got =
          field === "brandName" ? a.brandName : fieldOf(a, r.type, field);
        if (!filled(got)) {
          omitted++;
          byField.set(
            `${variant}|${field}|omitted`,
            (byField.get(`${variant}|${field}|omitted`) ?? 0) + 1,
          );
        } else if (
          field === "brandName" ? similar(got, want) : agrees(field, want, got)
        )
          right++;
        else {
          wrong++;
          byField.set(
            `${variant}|${field}|wrong`,
            (byField.get(`${variant}|${field}|wrong`) ?? 0) + 1,
          );
          wrongs.push(
            `${variant}\t${r.key}\t${field}\twant ${String(want)}\tgot ${String(got)}`,
          );
        }
      }
    }
    const ok = list.filter((r) => r.usage !== undefined);
    const usd = ok.reduce((s, r) => s + (r.usd ?? 0), 0);
    const total = right + wrong + omitted;
    table.push({
      variant,
      n: list.length,
      errors,
      ...(fieldsOnly
        ? {}
        : {
            name: pct(nameRight, legible),
            nameExact: pct(nameExact, legible),
            CAPS: shouty,
          }),
      right: pct(right, total),
      wrong: pct(wrong, total),
      omitted: pct(omitted, total),
      ...(fieldsOnly ? {} : { illegibleOk: `${illegibleRight}/${illegible}` }),
      "¢/call": ((100 * usd) / Math.max(1, ok.length)).toFixed(3),
      thoughts: Math.round(
        ok.reduce((s, r) => s + (r.usage?.thoughts ?? 0), 0) /
          Math.max(1, ok.length),
      ),
      promptTok: Math.round(
        ok.reduce((s, r) => s + (r.usage?.prompt ?? 0), 0) /
          Math.max(1, ok.length),
      ),
      p50s: (
        quantile(
          ok.map((r) => r.ms ?? 0),
          0.5,
        ) / 1000
      ).toFixed(1),
      p90s: (
        quantile(
          ok.map((r) => r.ms ?? 0),
          0.9,
        ) / 1000
      ).toFixed(1),
    });
  }
  console.table(table);
  if (process.argv.includes("--wrongs")) console.log(wrongs.join("\n"));
  if (process.argv.includes("--by-field")) {
    for (const [k, n] of [...byField].sort()) console.log(`${k}\t${n}`);
  }
};

main();
