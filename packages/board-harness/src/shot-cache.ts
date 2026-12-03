// Ported from node-red-config tools/review-harness/shot-cache.mjs.
//
// What a board-shot re-run may reuse instead of rendering again. Each key is a sha256 over a
// canonical JSON of its inputs:
//   frameKey   a board frame: the board file's content, the step, the theme, the entry's props,
//              the frame scale, and the harness's own code. Nearly always reusable.
//   routeKey   a route shot: the entry as it reaches the page, the theme, the frame size, and the
//              source and harness hashes. Kept for parity; board-shot does not reuse route shots
//              yet (a route shot runs against a database a fixture set, which no key sees unless
//              the fixture's own source is hashed, and that list is S3's).
//   pairKey    a pair: both sides' keys and shot times, the labels and the width.
//
// STORE. `<worktree>/.review/shot-cache/{frames,routes,pairs}/<key>.png` with `<key>.json` beside it.
// A failure is stored as a `.json` with status "failed" and is never reused. `last.json` remembers
// each step's last key, so a new key reads as "changed" rather than "new". Entries untouched for a
// week are pruned. The folder is safe to delete; `--fresh` ignores it.
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const sha = (value: unknown): string =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");

/** A board frame. `board` is the board's content hash, `render` the harness's. */
export function frameKey({
  board,
  step,
  theme,
  props,
  scale,
  render,
}: {
  board: string;
  step: string;
  theme: string;
  props?: unknown;
  scale?: number;
  render: string;
}): string {
  return sha(["frame", board, step, theme, props ?? null, scale ?? 2, render]);
}

/** A route shot: the entry as it reaches the page, never its label or owner. */
export function routeKey({
  step,
  theme,
  size,
  inputs,
}: {
  step: {
    route: string | null;
    viewport: string;
    fixture?: string;
    setup?: readonly string[];
    user?: string;
    writes?: true;
    fullFrame?: true;
  };
  theme: string;
  size?: { width: number; height: number } | null;
  inputs: { source: string; harness: string; browser?: string };
}): string {
  const { route, viewport, fixture, setup, user, writes, fullFrame } = step;
  return sha([
    "route",
    route,
    viewport,
    fixture ?? null,
    setup ?? [],
    user ?? null,
    theme,
    ...(writes === true ? [{ writes: true }] : []),
    ...(fullFrame === true ? [{ fullFrame: true }] : []),
    size ? [size.width, size.height] : null,
    inputs.source,
    inputs.harness,
    inputs.browser ?? "chromium",
  ]);
}

/** A pair: each row's sides (a key and shot time each), its labels, and the width. */
export function pairKey({
  rows,
  width,
}: {
  rows: readonly { left: string; right: string; labels?: readonly string[] }[];
  width: number;
}): string {
  return sha([
    "pair",
    width,
    rows.map((r) => [r.left, r.right, r.labels ?? []]),
  ]);
}

export interface CacheEntry {
  readonly status: "shot" | "failed";
  readonly at?: string;
  readonly png?: boolean;
  readonly [k: string]: unknown;
}

/**
 * Whether a stored entry may stand in for a shot. `fresh` is --fresh; `uncacheable` says why this
 * one can never be reused; `seenBefore` that it was shot before under another key.
 */
export function reuseDecision(
  entry: CacheEntry | null | undefined,
  {
    fresh = false,
    uncacheable = null,
    seenBefore = false,
  }: {
    fresh?: boolean;
    uncacheable?: string | null;
    seenBefore?: boolean;
  } = {},
): { reuse: true } | { reuse: false; why: string } {
  if (uncacheable) return { reuse: false, why: uncacheable };
  if (fresh) return { reuse: false, why: "--fresh" };
  if (entry === null || entry === undefined)
    return { reuse: false, why: seenBefore ? "changed" : "new" };
  if (entry.status !== "shot") return { reuse: false, why: "failed last run" };
  if (!entry.png) return { reuse: false, why: "missing" };
  return { reuse: true };
}

/** The harness's own code: every non-test module in `src`, and the package's manifest. */
export function harnessHash(src: string): string {
  const files = readdirSync(src)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort();
  const hash = createHash("sha256");
  for (const f of [
    ...files.map((f) => join(src, f)),
    join(src, "..", "package.json"),
  ]) {
    hash.update(f.slice(src.length));
    hash.update("\0");
    hash.update(existsSync(f) ? readFileSync(f) : "");
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** A board's content. */
export function boardHash(path: string): string {
  return sha(readFileSync(path, "utf8"));
}

const WEEK_MS = 7 * 86_400_000;

/** Write through a temporary name, so a stopped run never leaves half a file under a key. */
function atomic(path: string, write: (tmp: string) => void): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  write(tmp);
  renameSync(tmp, path);
}

export type CacheKind = "frames" | "routes" | "pairs";

/** The store at `dir`. */
export function openCache(dir: string) {
  const file = (kind: CacheKind, key: string, ext: string) =>
    join(dir, kind, `${key}.${ext}`);
  const lastFile = join(dir, "last.json");
  let last: Record<string, string> | null = null;
  const readLast = (): Record<string, string> => {
    if (last === null) {
      try {
        last = JSON.parse(readFileSync(lastFile, "utf8")) as Record<
          string,
          string
        >;
      } catch {
        last = {};
      }
    }
    return last;
  };
  return {
    dir,
    /** The entry under `key`, with `png` saying whether its picture is there; null when none. */
    get(kind: CacheKind, key: string): CacheEntry | null {
      let meta: CacheEntry;
      try {
        meta = JSON.parse(
          readFileSync(file(kind, key, "json"), "utf8"),
        ) as CacheEntry;
      } catch {
        return null;
      }
      return { ...meta, png: existsSync(file(kind, key, "png")) };
    },
    /** Store `meta` under `key`, with the picture at `png` copied in (none for a failure). */
    put(
      kind: CacheKind,
      key: string,
      meta: CacheEntry,
      png: string | null = null,
    ): void {
      const at = meta.at ?? new Date().toISOString();
      if (png !== null)
        atomic(file(kind, key, "png"), (tmp) => copyFileSync(png, tmp));
      else rmSync(file(kind, key, "png"), { force: true });
      atomic(file(kind, key, "json"), (tmp) =>
        writeFileSync(tmp, JSON.stringify({ ...meta, at })),
      );
    },
    /** Copy a stored picture to `out`, and mark the entry used so prune keeps it. */
    copyOut(kind: CacheKind, key: string, out: string): void {
      mkdirSync(dirname(out), { recursive: true });
      copyFileSync(file(kind, key, "png"), out);
      const now = new Date();
      for (const ext of ["json", "png"])
        utimesSync(file(kind, key, ext), now, now);
    },
    lastKey(id: string): string | null {
      return readLast()[id] ?? null;
    },
    remember(id: string, key: string): void {
      const l = readLast();
      l[id] = key;
      atomic(lastFile, (tmp) => writeFileSync(tmp, JSON.stringify(l, null, 1)));
    },
    /** Delete entries neither written nor used for a week. */
    prune(now = Date.now()): void {
      for (const kind of ["frames", "routes", "pairs"]) {
        const d = join(dir, kind);
        if (!existsSync(d)) continue;
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (
            now - (statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? now) >
            WEEK_MS
          )
            rmSync(p, { force: true });
        }
      }
    },
  };
}

/** `14 min`, `3 h`, `2 d`. */
export function ageWords(thenMs: number, nowMs = Date.now()): string {
  const s = Math.max(0, (nowMs - thenMs) / 1000);
  if (s < 60) return "under a minute";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86_400)} d`;
}

/** How a step's shots were taken this run: `shot`, `reused, shot 14 min ago`, or per theme. */
export function takenWords(
  shots: readonly {
    status: string;
    reused?: boolean;
    shotAt?: string;
    theme: string;
  }[],
  nowMs = Date.now(),
): string {
  const done = shots.filter((s) => s.status === "shot");
  if (done.length === 0) return "not shot";
  const reused = done.filter((s) => s.reused);
  if (reused.length === 0) return "shot";
  const age = (list: typeof done) =>
    ageWords(Math.min(...list.map((s) => Date.parse(s.shotAt ?? ""))), nowMs);
  if (reused.length === done.length) return `reused, shot ${age(reused)} ago`;
  return done
    .map((s) =>
      s.reused ? `${s.theme} reused (${age([s])} ago)` : `${s.theme} shot`,
    )
    .join(", ");
}
