#!/usr/bin/env node

// New in this package: Fettle generated its boards' palette from a DTCG token file
// (`bun run tokens -- --boards`, node-red-config infra/stacks/health/health-app); this is the
// cellar equivalent, read from the app's own sources.
//
// board-tokens: one set of values for the boards and the app.
//
//   node board-tokens.ts write <out.js> [--client DIR]
//   node board-tokens.ts check <board.dc.html | boards dir>… [--tokens FILE] [--client DIR] [--json]
//
// WRITE generates `board-tokens.js`, a classic script that declares `var BOARD_TOKENS = {…}` (and
// sets `module.exports` where there is one), in the boards' own vocabulary and units (ms, CSS
// strings), from the app's sources:
//   DUR      the durations, ms (lib/tokens.ts `durationMs`, plus motion.ts `dur.celebrate`)
//   EXIT     the share of its enter an exit runs (motion.ts `exitOf`)
//   EASE     the curves as `cubic-bezier(…)` (lib/tokens.ts `easing`)
//   TIME     skeleton, toast and stagger timings, ms (motion.ts)
//   DIST     distances (motion.ts `distance`)
//   GESTURE  gesture thresholds, the unit dropped from the name (`edgePx` is `edge`)
//   SPRING   stiffness and damping (motion.ts `spring`)
//   HAPTIC   the haptic patterns, ms (lib/feedback/haptics.ts)
//   CALMED   the kinds reduced motion collapses to one pulse (haptics.ts `calmed`)
//   SOUND    each feedback name's sound file (lib/feedback/index.ts `CUES`), and `volume`
//   CSS      `dark` and `light`: every `--ca-*` colour of both themes from app/globals.css, named
//            without the prefix and also by the boards' short names (`card` is `surface-1`), plus
//            the boards' motion variables (`d-micro`, `e-std` …)
//
// CHECK lists every constant a board declares that BOARD_TOKENS also defines with a different
// value: a top-level `const NAME = <literal>` in any of the board's scripts (an UPPER_CASE name
// whose value evaluates on its own), and a custom property of the board's palette rules (`.app`,
// `.app .keep-dark`, `:root`, `[data-theme="dark"]` are dark; `.app.light`, `[data-theme="light"]`
// light). Only paths both sides hold are compared; a path the board holds as a number where the
// tokens hold an object (a spring's settle time against its stiffness) is not a difference. Numbers
// compare within 1e-9; strings compare after dropping spaces, leading zeros and case. Exits 0 with
// differences listed (ruling L22: failing on them waits for the phase-3 recast), 2 on bad input.
// Values are design tokens, never owner data, but nothing else from a board is printed.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { argsOf } from "./cast-check.ts";

export const DEFAULT_CLIENT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../services/client",
);

/** The repo root: Biome's config and binary are here. */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** This package's root: its own Biome is here under a filtered install. */
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * `text` as Biome formats a file at `path`, so the generated module lands
 * formatted and `bun run format:check` stays clean without a hand step (F-14).
 */
export function formatModule(text: string, path: string): string {
  // This package's own Biome first: CI installs it with `--filter`, which
  // leaves the root's devDependencies out. The root's serves a full install.
  const candidates = [
    join(PACKAGE_ROOT, "node_modules", ".bin", "biome"),
    join(REPO_ROOT, "node_modules", ".bin", "biome"),
  ];
  const biome = candidates.find((c) => existsSync(c));
  if (biome === undefined)
    throw new Error(
      `board-tokens: no Biome at ${candidates.join(" or ")}; run bun install`,
    );
  const run = spawnSync(biome, ["format", `--stdin-file-path=${path}`], {
    cwd: REPO_ROOT,
    input: text,
    encoding: "utf8",
  });
  if (run.status !== 0)
    throw new Error(`board-tokens: biome format failed: ${run.stderr}`);
  return run.stdout;
}

/* ── reading the app ───────────────────────────────────────────────────────────────── */

let hooked = false;
/** The client's sources import siblings without an extension, which Node's ESM loader refuses. */
function resolveTsSiblings(): void {
  if (hooked) return;
  hooked = true;
  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        const relative =
          specifier.startsWith("./") || specifier.startsWith("../");
        if (!relative || /\.[cm]?[jt]sx?$/.test(specifier)) throw error;
        if (!context.parentURL?.endsWith(".ts")) throw error;
        return next(`${specifier}.ts`, context);
      }
    },
  });
}

async function load(
  client: string,
  rel: string,
): Promise<Record<string, unknown>> {
  resolveTsSiblings();
  const file = join(client, "src", rel);
  if (!existsSync(file)) throw new Error(`board-tokens: no ${file}`);
  return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
}

/**
 * The end of the expression starting at `from`: the first `;` or newline at bracket depth 0, or
 * the bracket that closes depth 0. Strings, template literals and comments are skipped.
 */
export function expressionEnd(src: string, from: number): number {
  let depth = 0;
  let i = from;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      if (depth === 0) return i;
      i = src.indexOf("\n", i);
      if (i < 0) return src.length;
      continue;
    }
    if (c === "/" && n === "*") {
      const e = src.indexOf("*/", i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") {
      if (depth === 0) return i;
      depth--;
      if (
        depth === 0 &&
        c === "}" &&
        /^\s*(as|satisfies)\b/.test(src.slice(i + 1, i + 12))
      ) {
        return i + 1;
      }
    } else if (depth === 0 && (c === ";" || c === "\n" || c === ",")) return i;
    i++;
  }
  return src.length;
}

/** Evaluates a literal expression with nothing in scope; undefined when it needs a name. */
export function evalLiteral(expr: string): unknown {
  try {
    // structuredClone brings the value into this realm, so `deepEqual` and `instanceof` hold.
    return structuredClone(
      runInNewContext(`(${expr})`, Object.create(null), { timeout: 100 }),
    );
  } catch {
    return undefined;
  }
}

/** The literal after `export const <name> =` in a source file. */
export function literalOf(src: string, name: string): unknown {
  const m = new RegExp(`\\bconst\\s+${name}\\s*=\\s*`).exec(src);
  if (!m) return undefined;
  const start = m.index + m[0].length;
  return evalLiteral(src.slice(start, expressionEnd(src, start)));
}

/** A rule's selector list: its prelude after any statement (`@import …;`) that precedes it. */
export function selectorOf(prelude: string | undefined): string {
  return (prelude ?? "").split(";").pop()?.trim() ?? "";
}

/** `--ca-*` custom properties of the rule whose selector list starts with `selector`. */
export function cssBlock(
  css: string,
  selector: RegExp,
): Record<string, string> {
  const out: Record<string, string> = {};
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const rule of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(selectorOf(rule[1]))) continue;
    for (const d of (rule[2] ?? "").matchAll(/--ca-([\w-]+)\s*:\s*([^;]+);/g)) {
      out[d[1] ?? ""] = (d[2] ?? "").trim();
    }
  }
  return out;
}

/** The boards' short names for the app's colour tokens; any other token keeps its own name. */
export const BOARD_ALIAS: Readonly<Record<string, string>> = {
  card: "surface-1",
  raised: "surface-2",
  sel: "surface-3",
  edge: "line",
  ink: "ink-1",
  act: "accent",
  "on-act": "on-accent",
  dng: "danger",
  k5: "band-5",
  k4: "band-4",
  k3: "band-3",
  k2: "band-2",
  k1: "band-1",
  "on-k": "on-band",
  "k-edge": "band-edge",
};

/** The boards' motion variables, from the app's `--ca-dur-*` / `--ca-ease-*`. */
const BOARD_MOTION_VARS: Readonly<Record<string, string>> = {
  "d-micro": "dur-micro",
  "d-short": "dur-short",
  "d-med": "dur-medium",
  "d-long": "dur-long",
  "e-std": "ease-standard",
  "e-enter": "ease-enter",
  "e-exit": "ease-exit",
};

function withAliases(vars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...vars };
  for (const [board, app] of Object.entries(BOARD_ALIAS)) {
    if (vars[app] !== undefined) out[board] = vars[app];
  }
  for (const [board, app] of Object.entries(BOARD_MOTION_VARS)) {
    if (vars[app] !== undefined) out[board] = vars[app];
  }
  return out;
}

const bezier = (p: readonly number[]): string =>
  `cubic-bezier(${p.join(", ")})`;

/** `edgePx` → `edge`, `flingPxPerMs` → `fling`, `holdMs` → `hold`; `backAt` stays. */
export function unitless(name: string): string {
  return name.replace(/(PxPerMs|Px|Ms)$/, "");
}

export type Tokens = Record<string, unknown>;

/** BOARD_TOKENS, read from the client at `client`. */
export async function buildTokens(
  client: string = DEFAULT_CLIENT,
): Promise<Tokens> {
  const tokens = await load(client, "lib/tokens.ts");
  const motion = await load(client, "lib/motion.ts");
  const haptics = await load(client, "lib/feedback/haptics.ts");
  const sound = await load(client, "lib/feedback/sound.ts");

  const durationMs = tokens.durationMs as Record<string, number>;
  const easing = tokens.easing as Record<string, readonly number[]>;
  const dur = motion.dur as Record<string, number>;
  const skeleton = motion.skeleton as { afterMs: number; holdMs: number };
  const stagger = motion.stagger as { each: number; max: number };
  const gesture = motion.gesture as Record<string, number>;
  const spring = motion.spring as Record<
    string,
    { stiffness: number; damping: number }
  >;
  const HAPTIC = haptics.HAPTIC as Record<string, readonly number[]>;
  const calmed = haptics.calmed as (
    kind: string,
    reduced: boolean,
  ) => readonly number[];

  const cuesSrc = readFileSync(
    join(client, "src/lib/feedback/index.ts"),
    "utf8",
  );
  const cues = literalOf(cuesSrc, "CUES") as
    | Record<string, { sound: { name: string } | null }>
    | undefined;
  if (cues === undefined)
    throw new Error("board-tokens: no CUES literal in lib/feedback/index.ts");

  const css = readFileSync(join(client, "src/app/globals.css"), "utf8");
  const dark = cssBlock(css, /^:root\b/);
  const light = cssBlock(css, /^\[data-theme="light"\]$/);
  if (Object.keys(dark).length === 0 || Object.keys(light).length === 0) {
    throw new Error(
      "board-tokens: no dark or light --ca-* block in app/globals.css",
    );
  }
  // Motion and other theme-free tokens sit in the dark block only; light inherits them.
  const lightAll = { ...dark, ...light };

  return {
    DUR: { ...durationMs, celebrate: Math.round(Number(dur.celebrate) * 1000) },
    EXIT: (motion.exitOf as (s: number) => number)(1),
    EASE: Object.fromEntries(
      Object.entries(easing).map(([k, v]) => [k, bezier(v)]),
    ),
    TIME: {
      skelAfter: skeleton.afterMs,
      skelHold: skeleton.holdMs,
      toast: motion.toastMs,
      stagger: Math.round(stagger.each * 1000),
      staggerMax: stagger.max,
      refresh: motion.refreshMs,
    },
    DIST: { ...(motion.distance as Record<string, number>) },
    GESTURE: Object.fromEntries(
      Object.entries(gesture).map(([k, v]) => [unitless(k), v]),
    ),
    SPRING: Object.fromEntries(
      Object.entries(spring).map(([k, v]) => [
        k,
        { stiffness: v.stiffness, damping: v.damping },
      ]),
    ),
    HAPTIC: Object.fromEntries(
      Object.entries(HAPTIC).map(([k, v]) => [k, [...v]]),
    ),
    CALMED: Object.fromEntries(
      Object.keys(HAPTIC)
        .filter((k) => calmed(k, true).length !== (HAPTIC[k] ?? []).length)
        .map((k) => [k, true]),
    ),
    SOUND: {
      ...Object.fromEntries(
        Object.entries(cues).map(([k, v]) => [k, v.sound?.name ?? null]),
      ),
      volume: sound.SOUND_VOLUME,
    },
    CSS: { dark: withAliases(dark), light: withAliases(lightAll) },
  };
}

/** The text of `board-tokens.js`. */
export function moduleText(t: Tokens): string {
  return [
    "// Generated by packages/board-harness/src/board-tokens.ts from services/client",
    "// (lib/tokens.ts, lib/motion.ts, lib/feedback, app/globals.css). Do not edit: regenerate with",
    "// `node packages/board-harness/src/board-tokens.ts write <this file>`.",
    `var BOARD_TOKENS = ${JSON.stringify(t, null, 2)};`,
    'if (typeof module !== "undefined" && module.exports) module.exports = BOARD_TOKENS;',
    "",
  ].join("\n");
}

/** BOARD_TOKENS out of a generated `board-tokens.js`. */
export function readTokensFile(file: string): Tokens {
  const ctx: Record<string, unknown> = {};
  runInNewContext(readFileSync(file, "utf8"), ctx, { timeout: 1000 });
  const t = ctx.BOARD_TOKENS;
  if (t === null || typeof t !== "object")
    throw new Error(`board-tokens: ${file} sets no BOARD_TOKENS`);
  return structuredClone(t) as Tokens;
}

/* ── reading a board ───────────────────────────────────────────────────────────────── */

/** Every UPPER_CASE `const` in the board's scripts whose value is a literal, in source order. */
export function boardConstants(html: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const script of html.matchAll(
    /<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi,
  )) {
    const src = script[1] ?? "";
    for (const m of src.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*/g)) {
      const start = (m.index ?? 0) + m[0].length;
      const value = evalLiteral(src.slice(start, expressionEnd(src, start)));
      if (value !== undefined && !out.has(m[1] ?? ""))
        out.set(m[1] ?? "", value);
    }
  }
  return out;
}

const DARK_SELECTORS = new Set([
  ":root",
  ".app",
  ".app .keep-dark",
  '[data-theme="dark"]',
]);
const LIGHT_SELECTORS = new Set([".app.light", '[data-theme="light"]']);

/** The board's palette rules: custom properties by theme. */
export function boardCss(html: string): {
  dark: Record<string, string>;
  light: Record<string, string>;
} {
  const dark: Record<string, string> = {};
  const light: Record<string, string> = {};
  for (const style of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = (style[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sels = selectorOf(rule[1])
        .split(",")
        .map((s) => s.trim().replace(/\s+/g, " "));
      const target = sels.some((s) => LIGHT_SELECTORS.has(s))
        ? light
        : sels.some((s) => DARK_SELECTORS.has(s))
          ? dark
          : null;
      if (target === null) continue;
      for (const d of (rule[2] ?? "").matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)) {
        target[d[1] ?? ""] = (d[2] ?? "").trim();
      }
    }
  }
  return { dark, light };
}

/* ── comparing ─────────────────────────────────────────────────────────────────────── */

type Leaf = string | number | boolean | null | readonly unknown[];

/** Leaves by dotted path. An array of primitives is one leaf. */
export function leaves(
  value: unknown,
  prefix: string,
  out = new Map<string, Leaf>(),
): Map<string, Leaf> {
  if (
    Array.isArray(value) &&
    value.every((v) => v === null || typeof v !== "object")
  ) {
    out.set(prefix, value);
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value))
      leaves(v, `${prefix}.${k}`, out);
  } else if (
    ["string", "number", "boolean"].includes(typeof value) ||
    value === null
  ) {
    out.set(prefix, value as Leaf);
  }
  return out;
}

/** A CSS-ish string with spaces, leading zeros and case dropped, `#abc` spelled `#aabbcc`. */
export function normaliseValue(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/(^|[^\d.])0+(\.\d)/g, "$1$2")
    .replace(/#([0-9a-f])([0-9a-f])([0-9a-f])(?![0-9a-f])/g, "#$1$1$2$2$3$3");
}

export function sameLeaf(a: Leaf, b: Leaf): boolean {
  if (typeof a === "number" && typeof b === "number")
    return Math.abs(a - b) < 1e-9;
  if (typeof a === "string" && typeof b === "string")
    return normaliseValue(a) === normaliseValue(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length &&
      a.every((v, i) => sameLeaf(v as Leaf, b[i] as Leaf))
    );
  }
  return a === b;
}

export interface TokenRow {
  board: string;
  /** `DUR.medium`, or `--act (dark)`. */
  constant: string;
  board_value: string;
  token_value: string;
}

const show = (v: Leaf): string =>
  typeof v === "string" ? v : JSON.stringify(v);

/** The rows for one board: each value the board declares that the tokens hold differently. */
export function diffBoard(
  board: string,
  html: string,
  tokens: Tokens,
): TokenRow[] {
  const rows: TokenRow[] = [];
  for (const [name, value] of boardConstants(html)) {
    if (name === "CSS" || !(name in tokens)) continue;
    const mine = leaves(value, name);
    const theirs = leaves(tokens[name], name);
    for (const [path, v] of mine) {
      const t = theirs.get(path);
      if (t === undefined || sameLeaf(v, t)) continue;
      rows.push({
        board,
        constant: path,
        board_value: show(v),
        token_value: show(t),
      });
    }
  }
  const css = boardCss(html);
  const tcss = (tokens.CSS ?? {}) as Record<
    "dark" | "light",
    Record<string, string>
  >;
  for (const theme of ["dark", "light"] as const) {
    for (const [name, v] of Object.entries(css[theme])) {
      const t = tcss[theme]?.[name];
      if (t === undefined || sameLeaf(v, t)) continue;
      rows.push({
        board,
        constant: `--${name} (${theme})`,
        board_value: v,
        token_value: t,
      });
    }
  }
  return rows;
}

/** Every `.dc.html` under the given files and folders, sorted. */
export function boardFiles(paths: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (p: string): void => {
    if (statSync(p).isDirectory()) {
      for (const e of readdirSync(p)) {
        if (e === "node_modules" || e.startsWith(".")) continue;
        walk(join(p, e));
      }
    } else if (p.endsWith(".dc.html")) out.push(p);
  };
  for (const p of paths) {
    if (!existsSync(p)) throw new Error(`board-tokens: no ${p}`);
    walk(resolve(p));
  }
  return out.sort();
}

/* ── CLI ───────────────────────────────────────────────────────────────────────────── */

const USAGE = [
  "usage: node board-tokens.ts write <out.js> [--client DIR]",
  "       node board-tokens.ts check <board.dc.html | boards dir>… [--tokens FILE] [--client DIR] [--json]",
].join("\n");

async function main(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const json = argv.includes("--json");
  const { flags, positional } = argsOf(argv.filter((a) => a !== "--json"));
  const [cmd, ...rest] = positional;
  const client = resolve(flags.client ?? DEFAULT_CLIENT);
  if (cmd === "write" && rest.length === 1) {
    const out = resolve(rest[0] ?? "");
    writeFileSync(
      out,
      formatModule(moduleText(await buildTokens(client)), out),
    );
    console.log(`board-tokens: wrote ${out}`);
    return 0;
  }
  if (cmd === "check" && rest.length > 0) {
    const tokens = flags.tokens
      ? readTokensFile(resolve(flags.tokens))
      : await buildTokens(client);
    const files = boardFiles(rest);
    const rows = files.flatMap((f) =>
      diffBoard(basename(f, ".dc.html"), readFileSync(f, "utf8"), tokens),
    );
    if (json)
      console.log(JSON.stringify({ boards: files.length, rows }, null, 2));
    else {
      for (const r of rows) {
        console.log(
          `${r.board}  ${r.constant}: board ${r.board_value}, tokens ${r.token_value}`,
        );
      }
      console.log(
        `board-tokens: ${rows.length} difference(s) across ${files.length} board(s); listed, not failed (L22)`,
      );
    }
    return 0;
  }
  console.error(USAGE);
  return 2;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(2);
    },
  );
}
