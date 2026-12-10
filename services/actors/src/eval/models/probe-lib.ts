/**
 * Shared plumbing for the decisions build's probes (P3–P11, part C): argument
 * parsing, a seeded RNG, the spend cap, floors and latency. Not imported by the
 * actor host.
 *
 * Every probe takes `--dry-run` (no key, no call: prints the first request and
 * a cost estimate), `--max-usd <n>` (stops new calls once the running cost
 * reaches it) and `--seed <n>` (printed, so a set can be regenerated).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ContentBlock } from "./decisions.ts";

export const MODELS_DIR = import.meta.dirname;
export const ACTORS_ROOT = join(import.meta.dirname, "../../..");
/** Committed probe sets (JSONL under 1 MB each, no owner data; L9). */
export const SETS_DIR = join(ACTORS_ROOT, "scripts/fixtures/probe-sets");
/** Downloaded Commons images; gitignored (L10). `fetch-probe-images.ts` fills it. */
export const PROBE_IMAGES_DIR = join(MODELS_DIR, "probe-images");
export const LABEL_PHOTOS_DIR = join(ACTORS_ROOT, "scripts/fixtures/photos");

export const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};
export const flag = (name: string): boolean =>
  process.argv.includes(`--${name}`);

export type CommonArgs = {
  readonly dryRun: boolean;
  readonly maxUsd: number;
  readonly seed: number;
  readonly limit: number;
  readonly out: string | undefined;
  readonly withBaseline: boolean;
  readonly concurrency: number;
};

export const commonArgs = (defaults: { maxUsd: number }): CommonArgs => {
  const seed = Number(arg("seed") ?? "20261207");
  const out: CommonArgs = {
    dryRun: flag("dry-run"),
    maxUsd: Number(arg("max-usd") ?? String(defaults.maxUsd)),
    seed,
    limit: Number(arg("limit") ?? "100000"),
    out: arg("out"),
    withBaseline: !flag("no-baseline"),
    concurrency: Number(arg("concurrency") ?? "6"),
  };
  console.error(
    `seed ${seed} · max $${out.maxUsd}${out.dryRun ? " · dry run" : ""}`,
  );
  return out;
};

/** mulberry32: small, seeded, the same sequence everywhere. */
export const rng = (seed: number) => {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => {
    if (xs.length === 0) throw new Error("pick from an empty list");
    return xs[int(xs.length)] as T;
  };
  const shuffle = <T>(xs: readonly T[]): T[] => {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(i + 1);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  };
  const sample = <T>(xs: readonly T[], n: number): T[] =>
    shuffle(xs).slice(0, n);
  return { next, int, pick, shuffle, sample };
};
export type Rng = ReturnType<typeof rng>;

/** The running spend; `stop` is set once the cap is reached or a 402 comes back. */
export class Budget {
  spent = 0;
  stopped: string | null = null;
  readonly maxUsd: number;
  constructor(maxUsd: number) {
    this.maxUsd = maxUsd;
  }
  add(usd: number): void {
    this.spent += usd;
    if (this.spent >= this.maxUsd) this.stopped = `cap $${this.maxUsd} reached`;
  }
  get open(): boolean {
    return this.stopped === null;
  }
  /** A 402 is an empty prepaid balance: stop every paid call (brief). */
  fail(error: unknown): void {
    const text = String(error);
    if (text.includes(" 402 "))
      this.stopped = "HTTP 402: prepaid balance empty";
  }
}

/** Run `fn` over `items` with `n` in flight, skipping the rest once `stop()` says so. */
export const pool = async <T>(
  items: readonly T[],
  n: number,
  fn: (item: T, index: number) => Promise<void>,
  stop: () => boolean = () => false,
): Promise<void> => {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) {
      const i = next++;
      await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: n }, worker));
};

export const percentile = (xs: readonly number[], q: number): number => {
  if (xs.length === 0) return Number.NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  );
};
export const p50 = (xs: readonly number[]): number => percentile(xs, 0.5);

export const pct = (n: number, d: number): string =>
  d === 0 ? "–" : `${((100 * n) / d).toFixed(1)}%`;

export const readJsonl = <T>(file: string): T[] =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as T);

export const appendJsonl = (file: string | undefined, row: unknown): void => {
  if (file !== undefined) appendFileSync(file, `${JSON.stringify(row)}\n`);
};

const MIME: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export const imageBlock = (
  file: string,
  resolution: "low" | "medium" | "high" = "low",
): ContentBlock => {
  const ext = file.split(".").pop()?.toLowerCase() ?? "jpg";
  return {
    type: "image",
    data: readFileSync(file).toString("base64"),
    mime_type: MIME[ext] ?? "image/jpeg",
    resolution,
  };
};

export const text = (value: string): ContentBlock => ({
  type: "text",
  text: value,
});

/** A rough token count for a dry run's estimate: 4 characters a token. */
export const roughTokens = (value: unknown): number =>
  Math.ceil(JSON.stringify(value).length / 4);

/**
 * One prediction with its probability, for floor tables: at floor f the
 * decider answers when p ≥ f and abstains otherwise.
 */
export type Scored = { readonly right: boolean; readonly p: number };

export type FloorRow = {
  readonly floor: number;
  readonly answered: number;
  readonly right: number;
  readonly wrongAbove: number;
  readonly total: number;
};

export const floorTable = (
  rows: readonly Scored[],
  floors: readonly number[],
): FloorRow[] =>
  floors.map((floor) => {
    const above = rows.filter((r) => r.p >= floor);
    return {
      floor,
      answered: above.length,
      right: above.filter((r) => r.right).length,
      wrongAbove: above.filter((r) => !r.right).length,
      total: rows.length,
    };
  });

export const printFloors = (
  label: string,
  table: readonly FloorRow[],
): void => {
  console.log(`\n${label}`);
  console.log(
    "| Floor | Answered | Right of answered | Wrong at or above floor |",
  );
  console.log("|---|---|---|---|");
  for (const row of table) {
    console.log(
      `| ${row.floor} | ${row.answered}/${row.total} (${pct(row.answered, row.total)}) | ${pct(row.right, row.answered)} | ${row.wrongAbove} |`,
    );
  }
};

export const usd = (value: number): string => `$${value.toFixed(4)}`;

export const today = (): string => new Date().toISOString().slice(0, 10);
