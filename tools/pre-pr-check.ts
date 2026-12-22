// The floor a stream's branch clears before it opens a PR.
//
//   node tools/pre-pr-check.ts [--brief <brief.md>] [--base <ref>] [--boards-report <report.json>]
//
// Run it from the worktree root. The base is `--base`, else the ref in `.review/changed-since`
// (the lead writes the integration branch there), else origin/main. "Changed" means
// `git diff --name-only <base>...HEAD` plus the working tree's changed and untracked files.
// Steps, in order; each prints pass or fail, and a failure prints the tail of its output:
//
//   owns       every changed file is inside a path the brief's check.json names in `owns`
//              (<brief>.check.json beside the brief, written by tools/slice-briefs.ts);
//   uncommitted imports
//              no file committed or staged since the base imports (relative, `@/` or
//              `@cellar-assistant/*`) a file that is untracked or modified-but-uncommitted: CI
//              checks out only what was committed (see resolveImport for the resolution);
//   typecheck  `turbo run typecheck --filter=...[<base>]`: changed packages and their dependents
//              (`bun check`; each package keeps `typecheck:tsc` as the fallback);
//   lint:types `turbo run lint:types --filter=...[<base>]`: bun's typed lint rules (bunfig.toml
//              [lint]) on the same packages;
//   biome      `biome check` on the changed files biome covers: lint and import order (biome.json
//              turns Biome's formatter off);
//   fmt        `bun fmt --check` on the changed files that still exist; bunfig.toml's [fmt]
//              ignorePatterns decide which of them are in scope;
//   tests      the brief's `tests`, each run in its package (`bun run test <files>`; a file outside
//              every package runs under `node --test`, a `.sh` harness under `bash`), then `node --test 'tools/*.test.ts'` when tools/
//              changed, then `turbo run test --filter=...[<base>] --filter=!@cellar-assistant/e2e`;
//   boards     only when the brief's check.json names `boards` (a manifest, from `@boards`); else
//              skipped, and it says so. It never shoots: it reads board-shot's report
//              (`.review/boards/report.json`, or --boards-report) and runs packages/board-harness's
//              cast-check and outline-gate as child processes (ruling L14: tools/ imports nothing
//              from board-harness), writing to .review/boards-check/. It fails on an unpaired or
//              unreachable step, a cast row of kind no-fixture, retired or no-text, and an
//              unexplained outline finding (a fixed region, heading or control the route lacks or
//              has out of order; `.review/outline-explained.json` explains one). Cast figures and
//              names are counted, not failed. Its note and tail never quote a cast value: the
//              boards hold the owner's data (ruling L1), and this report goes in the PR body;
//              the values stay in .review/boards-check/cast.md;
//   secrets    no changed file is an env file (`.env*`, except `*.example`), a `*.pem`, or holds a
//              string matching SECRET_PATTERNS.
//
// It writes `.review/pre-pr.md`, a summary to paste into the PR body, and each command step's full
// output to `.review/pre-pr-<step>.log` (a failed tests step also lists the tests that failed: a
// parallel run's last lines are rarely the failing test's). It exits 1 when a step
// fails, 2 on a usage error or a base that is not a commit here.
//
// WHY: smart-home's Fettle builds grew a 1,600-line pre-PR floor (route shots, a model judge,
// axe) for design work. Every stream, design or not, needed its cheap core: the branch touches
// only its own files, its packages typecheck, the tests it reaches pass, and nothing secret
// leaves the machine. One command that runs those and leaves a summary for the PR body is that
// core, for a non-design build.
//
// Every export is a pure function over strings and command results; only the main-guard runs
// commands and touches the disk. Commands run through spawnSync with an argument array.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  loadPackages,
  ownerOf,
  type Package,
  resolvePackage,
  specifiersOf,
} from "./code-map.ts";

export const USAGE =
  "usage: node tools/pre-pr-check.ts [--brief <brief.md>] [--base <ref>] [--boards-report <report.json>]";
export const DEFAULT_BASE = "origin/main";
export const TAIL_LINES = 20;
const BIOME_FILES = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|json|jsonc)$/;
const SCAN_MAX_BYTES = 1_000_000;
/** A glob node --test expands itself: Node 24 reads a bare directory argument as a file. */
export const TOOLS_TESTS = "tools/*.test.ts";

/** Env files and keys, by name. `.env.example` and the like are templates, tracked on purpose. */
export const SECRET_FILES: RegExp[] = [
  /(^|\/)\.env(?!.*\.example$)(\..*)?$/,
  /\.pem$/,
];

/** Contents that look like a private key or a long-lived token. Kept small: each one is a
 *  format with a fixed prefix, so a match is almost never a false positive. */
export const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  {
    name: "private key",
    re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/,
  },
  {
    name: "GitHub token",
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  { name: "AWS access key id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{32,}/ },
  { name: "OpenAI key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Slack token", re: /\bxox[abposr]-[A-Za-z0-9-]{20,}/ },
  { name: "Stripe live key", re: /\b[sr]k_live_[0-9A-Za-z]{24,}/ },
];

export interface Args {
  brief: string | null;
  base: string | null;
  help: boolean;
  /** Set only by --boards-report. */
  boardsReport?: string;
}

export function parseArgs(argv: string[]): Args | string {
  const out: Args = { brief: null, base: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--brief" || a === "--base" || a === "--boards-report") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) return `${a} needs a value`;
      if (a === "--boards-report") out.boardsReport = v;
      else out[a === "--brief" ? "brief" : "base"] = v;
    } else return `unknown argument ${a}`;
  }
  return out;
}

/** The base ref: the flag, else `.review/changed-since`'s first line, else origin/main. */
export function baseRef(
  flag: string | null,
  changedSince: string | null,
): string {
  if (flag) return flag;
  const first = changedSince?.split("\n")[0].trim();
  return first || DEFAULT_BASE;
}

/** `<brief>.check.json` beside the brief. */
export const checkPathOf = (brief: string): string =>
  `${brief.replace(/\.md$/, "")}.check.json`;

export interface Check {
  tests: string[];
  owns: string[];
  /** The board manifest (`@boards`); absent when the brief names none. */
  boards?: string;
}

export function parseCheck(text: string): Check {
  const j = JSON.parse(text) as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    tests: list(j.tests),
    owns: list(j.owns),
    ...(typeof j.boards === "string" && j.boards !== ""
      ? { boards: j.boards }
      : {}),
  };
}

/** Changed files from `git diff --name-only` output and `git status --porcelain` output. */
export function changedFiles(diffNames: string, porcelain: string): string[] {
  const out = new Set(
    diffNames
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  for (const line of porcelain.split("\n")) {
    if (line.length < 4) continue;
    let path = line.slice(3);
    const arrow = path.indexOf(" -> ");
    if (arrow >= 0) path = path.slice(arrow + 4);
    out.add(path.replace(/^"|"$/g, ""));
  }
  return [...out].sort();
}

export interface Step {
  name: string;
  ok: boolean;
  summary: string;
  tail: string[];
}

const tailOf = (text: string, n = TAIL_LINES): string[] =>
  text.trimEnd().split("\n").slice(-n);

/** Whether `file` sits inside an owned path (a file, or a directory with or without its `/`). */
export function owned(file: string, owns: readonly string[]): boolean {
  return owns.some((p) => {
    const dir = p.replace(/\/$/, "");
    return file === dir || file.startsWith(`${dir}/`);
  });
}

export function ownsStep(changed: string[], owns: string[] | null): Step {
  if (owns === null || owns.length === 0)
    return {
      name: "owns",
      ok: true,
      summary: "skipped: no brief names `owns`",
      tail: [],
    };
  const strays = changed.filter((f) => !owned(f, owns));
  return strays.length === 0
    ? {
        name: "owns",
        ok: true,
        summary: `${changed.length} changed file(s), all owned`,
        tail: [],
      }
    : {
        name: "owns",
        ok: false,
        summary: `${strays.length} of ${changed.length} changed file(s) outside \`owns\``,
        tail: strays,
      };
}

/** The path a `git status --porcelain` line names (the new side of a rename), unquoted. */
function porcelainPath(line: string): string {
  let path = line.slice(3);
  const arrow = path.indexOf(" -> ");
  if (arrow >= 0) path = path.slice(arrow + 4);
  return path.replace(/^"|"$/g, "");
}

/** What the uncommitted-imports step reads from `git status --porcelain`: the paths staged for
 *  the next commit (index column set) and the paths whose working-tree copy is not what a commit
 *  would carry (untracked, or the worktree column set: modified, or deleted, after staging). */
export function porcelainState(porcelain: string): {
  staged: string[];
  dirty: Set<string>;
} {
  const staged: string[] = [];
  const dirty = new Set<string>();
  for (const line of porcelain.split("\n")) {
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    const path = porcelainPath(line);
    if (x === "?") {
      dirty.add(path);
      continue;
    }
    if (x === "!") continue;
    if (x !== " " && x !== "D") staged.push(path);
    if (y !== " ") dirty.add(path);
  }
  return { staged, dirty };
}

const IMPORTER_FILES = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const PROBE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".mts", ".json"];
export const CLIENT_SRC = "services/client/src";

/** The repo-relative file an import specifier names, or null when it names a third-party package
 *  or nothing on disk. Deliberately simple, and not the analysis package's resolver:
 *  - `./x` and `../x` resolve against the importer's directory; `@/x` resolves to
 *    `services/client/src/x` (the client's path alias); `@cellar-assistant/<pkg>[/sub]`
 *    resolves through that package's `exports`, as code-map does. Anything else is third-party.
 *  - Candidates, in order: the path as written; with a source extension
 *    (`.js .jsx .mjs .ts .tsx .mts`) swapped for each of `.ts .tsx .js .mjs .mts .json` (so
 *    `./a.js` finds `a.ts`, as TS's ESM resolution does); with each of those appended; then the
 *    directory's `index.<ext>`. The first candidate `exists` accepts wins. */
export function resolveImport(
  from: string,
  spec: string,
  exists: (file: string) => boolean,
  packages: readonly Package[] = [],
): string | null {
  let base: string | null;
  if (spec.startsWith("@/")) base = join(CLIENT_SRC, spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../"))
    base = join(dirname(from), spec);
  else if (spec.startsWith("@cellar-assistant/"))
    base = resolvePackage(spec, packages);
  else return null;
  if (base === null || base.startsWith("..")) return null;
  const stem = base.replace(/\.(js|jsx|mjs|ts|tsx|mts)$/, "");
  const candidates = [
    base,
    ...PROBE_EXTENSIONS.map((e) => stem + e),
    ...PROBE_EXTENSIONS.map((e) => base + e),
    ...PROBE_EXTENSIONS.map((e) => join(base, `index${e}`)),
  ];
  return candidates.find(exists) ?? null;
}

/** `importer -> imported` for every import, in a file this branch has committed or staged, of a
 *  file that is untracked or changed-but-uncommitted. Such a branch passes here and fails in CI,
 *  where the imported file is missing or stale (5A: #817 merged importing an untracked file).
 *  An untracked file nothing committed imports (scratch, PROGRESS.md) is fine. Importers are
 *  read from the working tree; a file the working tree deleted still counts as existing, so a
 *  committed import of it is caught. Specifiers come from code-map's `specifiersOf`, which reads
 *  `import`, `import type`, `export … from`, side-effect imports and `import()`. */
export function uncommittedImports(
  diffNames: string,
  porcelain: string,
  read: (file: string) => string | null,
  exists: (file: string) => boolean,
  packages: readonly Package[] = [],
): { importers: number; pairs: string[] } {
  const { staged, dirty } = porcelainState(porcelain);
  const importers = new Set(
    [...diffNames.split("\n").map((l) => l.trim()), ...staged].filter(
      (f) => f !== "" && IMPORTER_FILES.test(f),
    ),
  );
  const known = (f: string) => dirty.has(f) || exists(f);
  const pairs = new Set<string>();
  for (const file of [...importers].sort()) {
    const text = read(file);
    if (text === null) continue;
    for (const { spec } of specifiersOf(text)) {
      const target = resolveImport(file, spec, known, packages);
      if (target !== null && target !== file && dirty.has(target))
        pairs.add(`${file} -> ${target}`);
    }
  }
  return { importers: importers.size, pairs: [...pairs] };
}

export function uncommittedImportsStep(r: {
  importers: number;
  pairs: string[];
}): Step {
  return r.pairs.length === 0
    ? {
        name: "uncommitted imports",
        ok: true,
        summary: `${r.importers} committed or staged file(s) import nothing uncommitted`,
        tail: [],
      }
    : {
        name: "uncommitted imports",
        ok: false,
        summary: `${r.pairs.length} import(s) of an untracked or uncommitted file: commit the imported file`,
        tail: r.pairs,
      };
}

/** A command to run: program, argument array, and working directory relative to the root. */
/** Where a command step's full output goes. */
export const logPathOf = (step: string): string =>
  join(".review", `pre-pr-${step.replace(/[^a-z0-9]+/gi, "-")}.log`);

// biome-ignore lint/suspicious/noControlCharactersInRegex: an escape code starts with one
const ANSI = /\u001b\[[0-9;]*m/g;
/** turbo's `<package>:<task>: ` in front of each line of a task's output. */
const TURBO_PREFIX = /^((?:@[\w-]+\/)?[\w-]+):[\w:-]+: ?/;
const BUN_FILE = /^(\S+\.(?:test|spec)\.[cm]?[jt]sx?):$/;

/**
 * The failed tests a run's output names, each once, as `[package] file > name`: vitest's
 * ` FAIL  file > name`, bun's `(fail) name` under its `file:` header, and node's `test at file:l:c`
 * then `✖ name`. Packages' lines may interleave, so each keeps its own place.
 */
export function failedTests(output: string): string[] {
  const found = new Set<string>();
  const bunFile = new Map<string, string>();
  const nodeFile = new Map<string, string>();
  for (const raw of output.replace(ANSI, "").split(/\r?\n/)) {
    const pkg = TURBO_PREFIX.exec(raw)?.[1] ?? "";
    const line = raw.replace(TURBO_PREFIX, "").trim();
    const add = (name: string) =>
      found.add(pkg === "" ? name : `[${pkg}] ${name}`);
    const vitest = /^FAIL\s+(\S.*)$/.exec(line)?.[1];
    if (vitest !== undefined) add(vitest);
    const header = BUN_FILE.exec(line)?.[1];
    if (header !== undefined) bunFile.set(pkg, header);
    const bun = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(line)?.[1];
    if (bun !== undefined) {
      const file = bunFile.get(pkg);
      add(file === undefined ? bun : `${file} > ${bun}`);
    }
    const at = /^test at (.+?):\d+:\d+$/.exec(line)?.[1];
    const file = nodeFile.get(pkg);
    if (at !== undefined) nodeFile.set(pkg, at);
    else if (file !== undefined) {
      const node = /^✖ (.+?)(?: \([\d.]+ms\))?$/.exec(line)?.[1];
      if (node !== undefined) add(`${file} > ${node}`);
      nodeFile.delete(pkg);
    }
  }
  return [...found];
}

/** A failed tests step with the failing tests' names above its tail. */
export function namedFailures(step: Step, output: string): Step {
  if (step.ok) return step;
  const names = failedTests(output);
  return {
    ...step,
    tail: [
      ...(names.length === 0
        ? ["No failing test is named in the output."]
        : [`${names.length} failing test(s):`, ...names.map((n) => `  ${n}`)]),
      "",
      ...step.tail,
    ],
  };
}

export interface Cmd {
  cmd: string;
  args: string[];
  cwd: string;
}

export interface Outcome {
  status: number | null;
  output: string;
}

export const show = (c: Cmd): string =>
  `${c.cwd === "." ? "" : `(${c.cwd}) `}${[c.cmd, ...c.args].join(" ")}`;

export const typecheckCmds = (base: string): Cmd[] => [
  {
    cmd: "bunx",
    args: ["turbo", "run", "typecheck", `--filter=...[${base}]`],
    cwd: ".",
  },
];

/** Bun's typed lint (`bun lint`, the rules Biome has no equivalent for) on the same packages
 * typecheck covers: a type change in a package can float a promise in a dependent. */
export const lintTypesCmds = (base: string): Cmd[] => [
  {
    cmd: "bunx",
    args: ["turbo", "run", "lint:types", `--filter=...[${base}]`],
    cwd: ".",
  },
];

export function biomeCmds(
  changed: string[],
  exists: (f: string) => boolean,
): Cmd[] {
  const files = changed.filter((f) => BIOME_FILES.test(f) && exists(f));
  if (files.length === 0) return [];
  return [
    {
      cmd: "bunx",
      args: ["biome", "check", "--no-errors-on-unmatched", ...files],
      cwd: ".",
    },
  ];
}

/**
 * `bun fmt --check` on the changed files that still exist. The scope lives in bunfig.toml's
 * `[fmt]` `ignorePatterns`, which bun fmt applies to named files too, so no extension filter here;
 * `-u` skips a file no parser takes (`.gitignore`, `.sh`). No files means no command: a bare
 * `bun fmt --check` would check the whole repo.
 */
export function fmtCmds(
  changed: string[],
  exists: (f: string) => boolean,
): Cmd[] {
  const files = changed.filter((f) => exists(f));
  if (files.length === 0) return [];
  return [
    {
      cmd: "bun",
      args: [
        "fmt",
        "--no-script",
        "--check",
        "--no-error-on-unmatched-pattern",
        "-u",
        ...files,
      ],
      cwd: ".",
    },
  ];
}

export function testCmds(
  tests: string[],
  packages: readonly Package[],
  base: string,
  changed: string[],
): Cmd[] {
  const byDir = new Map<string, string[]>();
  const loose: string[] = [];
  const shell: string[] = [];
  for (const t of tests) {
    if (t.endsWith(".sh")) {
      shell.push(t);
      continue;
    }
    const p = ownerOf(t, packages);
    if (!p) {
      loose.push(t);
      continue;
    }
    const list = byDir.get(p.dir) ?? [];
    list.push(t.slice(p.dir.length + 1));
    byDir.set(p.dir, list);
  }
  const cmds: Cmd[] = [...byDir].map(([dir, files]) => ({
    cmd: "bun",
    args: ["run", "test", ...files],
    cwd: dir,
  }));
  if (loose.length)
    cmds.push({ cmd: "node", args: ["--test", ...loose], cwd: "." });
  // A shell harness (scripts/deploy/test/*.sh) is a program, not a node test file: run it.
  for (const t of shell) cmds.push({ cmd: "bash", args: [t], cwd: "." });
  if (
    changed.some((f) => f.startsWith("tools/")) &&
    !loose.some((f) => f.startsWith("tools"))
  )
    cmds.push({ cmd: "node", args: ["--test", TOOLS_TESTS], cwd: "." });
  cmds.push({
    cmd: "bunx",
    args: [
      "turbo",
      "run",
      "test",
      `--filter=...[${base}]`,
      "--filter=!@cellar-assistant/e2e",
    ],
    cwd: ".",
  });
  return cmds;
}

/** A step from the commands it ran and their outcomes: it passes when every command exited 0. */
export function commandStep(
  name: string,
  cmds: Cmd[],
  outcomes: Outcome[],
  empty: string,
): Step {
  if (cmds.length === 0)
    return { name, ok: true, summary: `skipped: ${empty}`, tail: [] };
  const failed = cmds.findIndex((_, i) => outcomes[i]?.status !== 0);
  if (failed < 0)
    return {
      name,
      ok: true,
      summary: `${cmds.length} command(s) passed`,
      tail: [],
    };
  const o = outcomes[failed];
  return {
    name,
    ok: false,
    summary: `\`${show(cmds[failed])}\` exited ${o?.status ?? "on a signal"}`,
    tail: tailOf(o?.output ?? ""),
  };
}

export const NEXT_ENV = "services/client/next-env.d.ts";
export const NEXT_ENV_HINT =
  "services/client has no next-env.d.ts: run `bun run typegen` in services/client (it writes only gitignored files, measured 2026-11-22) and re-run.";

/** A failed typecheck in a worktree with no next-env.d.ts gets the one line that explains it:
 *  without it the client cannot type its image imports (TS2307 on `@/images/*.png`). */
export function typecheckHint(step: Step, hasNextEnv: boolean): Step {
  return step.ok || hasNextEnv
    ? step
    : { ...step, tail: [...step.tail, NEXT_ENV_HINT] };
}

/** What a changed file trips: its name, or a pattern in its text (null when unread). */
export function secretHits(file: string, text: string | null): string[] {
  const hits: string[] = [];
  if (SECRET_FILES.some((re) => re.test(file)))
    hits.push(`${file}: an env or key file`);
  if (text !== null)
    for (const { name, re } of SECRET_PATTERNS) {
      const m = re.exec(text);
      if (m) {
        const line = text.slice(0, m.index).split("\n").length;
        hits.push(`${file}:${line}: looks like a ${name}`);
      }
    }
  return hits;
}

export function secretsStep(hits: string[], scanned: number): Step {
  return hits.length === 0
    ? {
        name: "secrets",
        ok: true,
        summary: `${scanned} file(s) scanned, none secret`,
        tail: [],
      }
    : {
        name: "secrets",
        ok: false,
        summary: `${hits.length} hit(s); nothing secret may be pushed`,
        tail: hits,
      };
}

/* ── boards ───────────────────────────────────────────────────────────────────────────── */

export const BOARDS_REPORT = ".review/boards/report.json";
export const BOARDS_OUT = ".review/boards-check";
export const OUTLINE_EXPLAINED = ".review/outline-explained.json";
export const HARNESS_DIR = "packages/board-harness";
export type HarnessCli = "cast-check" | "outline-gate";

/** A harness CLI's path from the repo root: its `bin` entry in the package's package.json, else
 *  `src/<name>.ts`. The package.json is read as data; nothing of the package is imported (L14). */
export function harnessCli(pkgJson: string | null, name: HarnessCli): string {
  let bin: unknown;
  try {
    bin =
      pkgJson === null
        ? undefined
        : (JSON.parse(pkgJson) as { bin?: unknown }).bin;
  } catch {
    bin = undefined;
  }
  const entry =
    typeof bin === "object" && bin !== null
      ? (bin as Record<string, unknown>)[name]
      : undefined;
  const rel =
    typeof entry === "string" ? entry.replace(/^\.\//, "") : `src/${name}.ts`;
  return `${HARNESS_DIR}/${rel}`;
}

/** The two checks the boards step runs, each over the same report, writing to BOARDS_OUT. */
export function boardsCmds(
  manifest: string,
  report: string,
  cli: (name: HarnessCli) => string,
): Cmd[] {
  return [
    {
      cmd: "node",
      args: [
        cli("cast-check"),
        report,
        "--manifest",
        manifest,
        "--out",
        BOARDS_OUT,
      ],
      cwd: ".",
    },
    {
      cmd: "node",
      args: [
        cli("outline-gate"),
        report,
        "--explained",
        OUTLINE_EXPLAINED,
        "--out",
        BOARDS_OUT,
      ],
      cwd: ".",
    },
  ];
}

/** board-shot's report.json (MC-shot-out), the parts read here. */
export interface BoardReport {
  steps: { label: string; pair: string | null; route?: string | null }[];
  unreachable?: { label: string; reason: string }[];
  /** Steps with `route: null` (FR-2): shot and listed, never paired. */
  boardOnly?: string[];
}

/** cast-check's cast.json, the parts read here. `lists` names the private lists it read. */
export interface CastJson {
  rows: CastRow[];
  lists?: { retired: string | null; exempt?: string | null };
}

/** One row of cast-check's cast.json. */
export interface CastRow {
  board: string;
  step: string;
  kind: string;
  value: string;
}

/** Cast rows that fail the boards step; figures and names are advisory. */
export const CAST_FAILING: readonly string[] = [
  "no-fixture",
  "retired",
  "no-text",
];

/** outline-gate's outline.json, the parts read here. */
export interface OutlineJson {
  steps: {
    label: string;
    findings: {
      kind: string;
      role: string;
      name: string;
      explained?: string;
    }[];
  }[];
  notCompared?: string[];
}

export interface BoardsInputs {
  report: BoardReport | null;
  reportPath: string;
  cmds: Cmd[];
  outcomes: Outcome[];
  cast: CastJson | null;
  outline: OutlineJson | null;
}

/** The boards step's verdict. The note and tail name boards, steps and kinds, never a cast value. */
export function boardsStep(
  manifest: string | null,
  x: BoardsInputs | null,
): Step {
  const name = "boards";
  if (manifest === null || x === null)
    return {
      name,
      ok: true,
      summary: "skipped: the brief names no `@boards`",
      tail: [],
    };
  if (x.report === null)
    return {
      name,
      ok: false,
      summary: `no board report at \`${x.reportPath}\`: shoot the boards first (this step never shoots)`,
      tail: [],
    };
  // A check that exited other than 0 or 1, or wrote nothing, could not read its input.
  const broken = x.cmds.findIndex(
    (_, i) =>
      x.outcomes[i] === undefined ||
      ![0, 1].includes(x.outcomes[i]?.status ?? -1),
  );
  if (broken >= 0 || x.cast === null || x.outline === null) {
    const i = broken >= 0 ? broken : x.cast === null ? 0 : 1;
    const c = x.cmds[i];
    return {
      name,
      ok: false,
      summary: `\`${c ? show(c) : "a boards check"}\` did not finish`,
      tail: tailOf(x.outcomes[i]?.output ?? "it wrote no result"),
    };
  }
  const listed = x.report.boardOnly ?? [];
  const boardOnly = x.report.steps.filter(
    (s) => s.route === null || listed.includes(s.label),
  );
  // A board-only step has no route, so it has no pair to write (C-3).
  const steps = x.report.steps.filter((s) => !boardOnly.includes(s));
  const unpaired = steps.filter((s) => s.pair === null);
  const unreachable = x.report.unreachable ?? [];
  const failingCast = x.cast.rows.filter((r) => CAST_FAILING.includes(r.kind));
  const advisory = x.cast.rows.length - failingCast.length;
  const findings = x.outline.steps.flatMap((s) =>
    s.findings.map((f) => ({ label: s.label, ...f })),
  );
  const open = findings.filter((f) => f.explained === undefined);
  const tail = [
    ...unpaired.map(
      (s) => `- ${s.label}: no pair written (see ${x.reportPath})`,
    ),
    ...unreachable.map((u) => `- ${u.label}: unreachable, ${u.reason}`),
    ...failingCast.map((r) => `- ${r.board} "${r.step}": cast ${r.kind}`),
    ...open.map(
      (f) => `- ${f.label}: ${f.role} "${f.name}" ${f.kind} on the route`,
    ),
  ];
  const count = (kind: string) =>
    x.cast?.rows.filter((r) => r.kind === kind).length ?? 0;
  const castNote =
    x.cast.rows.length === 0
      ? "cast: every value on a fixture's route"
      : `cast: ${["no-fixture", "retired", "no-text", "figure", "name"]
          .filter((k) => count(k) > 0)
          .map((k) => `${count(k)} ${k}`)
          .join(", ")}${advisory > 0 ? " (figures and names advisory)" : ""}`;
  const summary = [
    `${steps.length - unpaired.length} of ${steps.length} steps paired${boardOnly.length > 0 ? `, ${boardOnly.length} board only` : ""}${unreachable.length > 0 ? `, ${unreachable.length} unreachable` : ""}`,
    `outline: ${open.filter((f) => f.kind === "missing").length} missing, ${open.filter((f) => f.kind === "out of order").length} out of order, ${findings.length - open.length} explained`,
    castNote,
    // FR-3: without CELLAR_PRIVATE_DENYLIST the retired-name check ran with no list; say so.
    ...(x.cast.lists?.retired === null
      ? ["no retired list read (set CELLAR_PRIVATE_DENYLIST)"]
      : []),
    `${BOARDS_OUT}/cast.md, outline.md`,
  ].join(" · ");
  return { name, ok: tail.length === 0, summary, tail };
}

/** The report for `.review/pre-pr.md` and the PR body. */
/** Text made safe for one markdown table cell: backslashes, pipes and newlines escaped. */
export function cell(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");
}

export function render(
  steps: Step[],
  base: string,
  brief: string | null,
): string {
  const ok = steps.every((s) => s.ok);
  const lines = [
    "## Pre-PR check",
    "",
    `Base \`${base}\`${brief ? `, brief \`${brief}\`` : ""}: ${ok ? "**all steps pass**" : `**${steps.filter((s) => !s.ok).length} step(s) fail**`}.`,
    "",
    "| step | result | note |",
    "|---|---|---|",
    ...steps.map(
      (s) => `| ${s.name} | ${s.ok ? "pass" : "FAIL"} | ${cell(s.summary)} |`,
    ),
  ];
  for (const s of steps.filter((x) => !x.ok && x.tail.length)) {
    lines.push("", `### ${s.name}`, "", "```", ...s.tail, "```");
  }
  return `${lines.join("\n")}\n`;
}

function run(c: Cmd): Outcome {
  console.log(`  $ ${show(c)}`);
  const r = spawnSync(c.cmd, c.args, {
    cwd: c.cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    status: r.error ? 127 : r.status,
    output: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? String(r.error) : ""}`,
  };
}

function git(...args: string[]): string {
  const r = spawnSync("git", ["--no-optional-locks", ...args], {
    encoding: "utf8",
  });
  if (r.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${(r.stderr ?? "").trim()}`);
  return r.stdout ?? "";
}

function readText(file: string): string | null {
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > SCAN_MAX_BYTES) return null;
    const buf = readFileSync(file);
    return buf.includes(0) ? null : buf.toString("utf8");
  } catch {
    return null;
  }
}

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as T)
      : null;
  } catch {
    return null;
  }
}

/** Runs the boards step's two checks over an existing report; reads what they wrote. */
function boardsStepRun(
  manifest: string | null,
  flag: string | undefined,
): Step {
  if (manifest === null) return boardsStep(null, null);
  console.log("… boards");
  const reportPath = flag ?? BOARDS_REPORT;
  const report = readJson<BoardReport>(reportPath);
  if (report === null)
    return boardsStep(manifest, {
      report,
      reportPath,
      cmds: [],
      outcomes: [],
      cast: null,
      outline: null,
    });
  const pkg = join(HARNESS_DIR, "package.json");
  const pkgJson = existsSync(pkg) ? readFileSync(pkg, "utf8") : null;
  const cmds = boardsCmds(manifest, reportPath, (n) => harnessCli(pkgJson, n));
  // Stale results from an earlier run must not stand in for this one's.
  rmSync(BOARDS_OUT, { recursive: true, force: true });
  const outcomes = cmds.map(run);
  return boardsStep(manifest, {
    report,
    reportPath,
    cmds,
    outcomes,
    cast: readJson<CastJson>(join(BOARDS_OUT, "cast.json")),
    outline: readJson<OutlineJson>(join(BOARDS_OUT, "outline.json")),
  });
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === "string" || args.help) {
    if (typeof args === "string") console.error(args);
    console.error(USAGE);
    process.exitCode = typeof args === "string" ? 2 : 0;
    return;
  }
  const since = join(".review", "changed-since");
  const base = baseRef(
    args.base,
    existsSync(since) ? readFileSync(since, "utf8") : null,
  );
  let check: Check | null = null;
  if (args.brief) {
    const path = checkPathOf(args.brief);
    if (!existsSync(path)) {
      console.error(
        `${path}: no check file. Run tools/slice-briefs.ts on the build first.`,
      );
      process.exitCode = 2;
      return;
    }
    check = parseCheck(readFileSync(path, "utf8"));
  }
  const verify = spawnSync(
    "git",
    ["rev-parse", "--verify", "--quiet", `${base}^{commit}`],
    { encoding: "utf8" },
  );
  if (verify.status !== 0) {
    console.error(
      `base ${base} is not a commit here; fetch it, or pass --base <ref>`,
    );
    process.exitCode = 2;
    return;
  }
  const diffNames = git("diff", "--name-only", `${base}...HEAD`);
  const porcelain = git("status", "--porcelain", "--untracked-files=all");
  const changed = changedFiles(diffNames, porcelain);
  console.log(`${changed.length} changed file(s) since ${base}`);
  const packages = loadPackages(process.cwd());
  const steps: Step[] = [];
  const report = (s: Step) => {
    steps.push(s);
    console.log(`${s.ok ? "pass" : "FAIL"}  ${s.name}: ${s.summary}`);
    if (!s.ok) for (const l of s.tail) console.log(`      ${l}`);
  };
  const runStep = (
    name: string,
    cmds: Cmd[],
    empty: string,
    finish: (s: Step, output: string) => Step = (s) => s,
  ) => {
    console.log(`… ${name}`);
    const outcomes: Outcome[] = [];
    for (const c of cmds) {
      const o = run(c);
      outcomes.push(o);
      if (o.status !== 0) break;
    }
    const log = logPathOf(name);
    rmSync(log, { force: true });
    if (outcomes.length > 0) {
      mkdirSync(".review", { recursive: true });
      writeFileSync(
        log,
        outcomes
          .map((o, i) => `$ ${show(cmds[i] as Cmd)}\n${o.output}`)
          .join("\n"),
      );
    }
    const step = finish(
      commandStep(name, cmds, outcomes, empty),
      outcomes.at(-1)?.output ?? "",
    );
    report(
      step.ok
        ? step
        : { ...step, summary: `${step.summary}; all of it: ${log}` },
    );
  };
  report(ownsStep(changed, check?.owns ?? null));
  report(
    uncommittedImportsStep(
      uncommittedImports(diffNames, porcelain, readText, existsSync, packages),
    ),
  );
  runStep("typecheck", typecheckCmds(base), "nothing to typecheck", (s) =>
    typecheckHint(s, existsSync(NEXT_ENV)),
  );
  runStep("lint:types", lintTypesCmds(base), "nothing to lint");
  runStep(
    "biome",
    biomeCmds(changed, existsSync),
    "no changed file biome covers",
  );
  runStep("fmt", fmtCmds(changed, existsSync), "no changed file to format");
  runStep(
    "tests",
    testCmds(check?.tests ?? [], packages, base, changed),
    "no tests",
    namedFailures,
  );
  report(boardsStepRun(check?.boards ?? null, args.boardsReport));
  const hits = changed.flatMap((f) => secretHits(f, readText(f)));
  report(secretsStep(hits, changed.length));
  const text = render(steps, base, args.brief);
  mkdirSync(".review", { recursive: true });
  writeFileSync(join(".review", "pre-pr.md"), text);
  console.log(`\nWrote .review/pre-pr.md. Paste it into the PR body.`);
  process.exitCode = steps.every((s) => s.ok) ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
