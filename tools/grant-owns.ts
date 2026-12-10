// Grants a running stream more files: checks them, writes them into its check file, and prints the
// message the lead sends.
//
//   node tools/grant-owns.ts <stream> <path>… --build <dir> [--base <ref>] [--shared] [--dry-run]
//
// Each path must be, on the base (`--base`, else `origin/claude/<build dir name>` when it exists,
// else HEAD):
//   * a file or a directory; or
//   * written `new:<path>`, for a file the stream creates, with its parent directory on the base or
//     inside a directory the stream owns.
// A path already inside the stream's `owns` is reported and skipped. A path that overlaps (equals,
// contains, or lies inside) a path another LIVE stream's check file owns is refused unless
// `--shared`. A stream is done, and its check file ignored, when its branch
// `origin/claude/<build>-<id>` is an ancestor of the base; a stream with no pushed branch is live.
// Each granted `x.ts`/`x.tsx` brings its sibling tests, as tools/slice-briefs.ts does.
//
// It writes `briefs/<stream>.check.json` (the pre-PR check reads `owns` from it) and appends an
// `@owns` line to `briefs/src/<stream>.md`, so the next slice keeps the grant. Then it prints the
// SendMessage text for the stream. It can't send it: SendMessage is a tool of the lead's session,
// and no script can call it.
//
// WHY: in phase 5B the lead made about 84 python edits, about 35 of them `@owns` grants into
// check.json, each unchecked and each lost at the next re-slice.
//
// Every export is pure; only the main-guard touches git and the disk.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { ROOT } from "./code-map.ts";
import {
  defaultBase,
  gitRefExists,
  gitTree,
  NEW,
  pathKind,
  siblingTests,
  type Tree,
} from "./slice-briefs.ts";

export const USAGE =
  "usage: node tools/grant-owns.ts <stream> <path>… --build <dir> [--base <ref>] [--shared] [--dry-run]";

export interface Args {
  stream: string;
  paths: string[];
  build: string;
  base?: string;
  shared: boolean;
  dryRun: boolean;
}

export function parseArgs(argv: string[]): Args | string {
  if (argv.includes("--help") || argv.includes("-h")) return "";
  const out: Partial<Args> & { paths: string[] } = {
    paths: [],
    shared: false,
    dryRun: false,
  };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--build" || a === "--base") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) return `${a} needs a value`;
      if (a === "--build") out.build = v;
      else out.base = v;
    } else if (a === "--shared") out.shared = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a.startsWith("--")) return `unknown flag ${a}`;
    else words.push(a);
  }
  const [stream, ...paths] = words;
  if (!stream) return "name the stream";
  if (paths.length === 0) return "name at least one path";
  if (!out.build) return "--build <dir> is required";
  const bad = paths.find((p) => p.startsWith("/") || p.includes(".."));
  if (bad) return `paths are repo-relative: ${bad}`;
  return { ...out, stream, paths } as Args;
}

const norm = (p: string) => p.replace(/\/+$/, "");

/** Whether two owned paths overlap: equal, or one a directory holding the other. */
export function overlaps(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** Whether `path` is inside `owns` (the pre-PR check's rule). */
export function covered(path: string, owns: readonly string[]): boolean {
  return owns.some((o) => {
    const d = norm(o);
    return norm(path) === d || path.startsWith(`${d}/`);
  });
}

export interface Plan {
  /** Paths to add to `owns`, sibling tests included, in order. */
  add: string[];
  /** `@owns` words for the brief source (`new:` kept). */
  sourceWords: string[];
  /** Paths skipped because the stream already owns them. */
  already: string[];
  /** Reasons to refuse the whole grant; empty means go. */
  refused: string[];
  /** Overlaps allowed by --shared, for the report. */
  sharedWith: string[];
}

/** Decides the grant. `others` maps each LIVE other stream to its `owns`. */
export function planGrant(
  paths: readonly string[],
  owns: readonly string[],
  others: ReadonlyMap<string, readonly string[]>,
  tree: Tree,
  base: string,
  shared: boolean,
): Plan {
  const plan: Plan = {
    add: [],
    sourceWords: [],
    already: [],
    refused: [],
    sharedWith: [],
  };
  const ownedDirs = owns.filter(
    (o) => pathKind(tree, o) === "dir" || o.endsWith("/"),
  );
  for (const word of paths) {
    const isNew = word.startsWith(NEW);
    const path = isNew ? word.slice(NEW.length) : word;
    if (covered(path, owns) || covered(path, plan.add)) {
      plan.already.push(path);
      continue;
    }
    const kind = pathKind(tree, path);
    if (kind === null && !isNew) {
      plan.refused.push(
        `${path} is not on ${base}. Fix the path, or write ${NEW}${path} for a file the stream creates.`,
      );
      continue;
    }
    if (kind !== null && isNew) {
      plan.refused.push(`${path} already exists on ${base}; drop the ${NEW}`);
      continue;
    }
    if (isNew) {
      const parent = dirname(path);
      const home =
        parent === "." ||
        pathKind(tree, parent) === "dir" ||
        covered(path, ownedDirs);
      if (!home) {
        plan.refused.push(
          `${path}: its directory ${parent} is not on ${base}, and the stream owns no directory holding it`,
        );
        continue;
      }
    }
    const grant = [
      path,
      ...(kind === "dir" ? [] : siblingTests(path, tree)),
    ].filter((p) => !covered(p, owns));
    for (const [other, theirs] of others) {
      const hit = theirs.find((t) => grant.some((g) => overlaps(g, t)));
      if (!hit) continue;
      if (shared) plan.sharedWith.push(`${path} (with ${other}: ${hit})`);
      else
        plan.refused.push(
          `${path} overlaps ${hit}, which ${other} owns. Grant it with --shared only if both streams must change it, and tell ${other}.`,
        );
    }
    for (const g of grant) if (!plan.add.includes(g)) plan.add.push(g);
    plan.sourceWords.push(isNew ? `${NEW}${path}` : path);
  }
  if (plan.refused.length > 0) {
    plan.add = [];
    plan.sourceWords = [];
  }
  return plan;
}

/** The message the lead sends the stream. */
export function messageText(add: readonly string[], checkPath: string): string {
  return `The lead granted you ${add.length} more path(s): ${add.join(", ")}. They are in ${checkPath}, which the pre-PR check reads; no re-slice and no brief re-read needed. Note the grant in PROGRESS.md.`;
}

export interface Check {
  owns?: string[];
  [key: string]: unknown;
}

/** The stream ids of every check file in `briefs/` but `stream`'s. */
export function otherStreams(
  files: readonly string[],
  stream: string,
): string[] {
  return files
    .filter((f) => f.endsWith(".check.json"))
    .map((f) => f.replace(/\.check\.json$/, ""))
    .filter((id) => id !== stream)
    .sort();
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === "string") {
    if (args) console.error(args);
    console.error(USAGE);
    process.exitCode = args ? 2 : 0;
    return;
  }
  const briefs = join(args.build, "briefs");
  const checkPath = resolve(briefs, `${args.stream}.check.json`);
  if (!existsSync(checkPath)) {
    console.error(
      `no check file at ${checkPath}; slice the stream's brief first`,
    );
    process.exitCode = 2;
    return;
  }
  const base = args.base ?? defaultBase(args.build, gitRefExists);
  const tree = gitTree(base);
  const integration = `claude/${basename(resolve(args.build))}`;
  const done = (id: string): boolean => {
    const branch = `origin/${integration}-${id}`;
    if (!gitRefExists(branch)) return false;
    try {
      execFileSync(
        "git",
        ["-C", ROOT, "merge-base", "--is-ancestor", branch, base],
        { stdio: "ignore" },
      );
      return true;
    } catch {
      return false;
    }
  };
  const check = JSON.parse(readFileSync(checkPath, "utf8")) as Check;
  const owns = check.owns ?? [];
  const others = new Map<string, string[]>();
  const skipped: string[] = [];
  for (const id of otherStreams(readdirSync(briefs), args.stream)) {
    if (done(id)) {
      skipped.push(id);
      continue;
    }
    const theirs = JSON.parse(
      readFileSync(join(briefs, `${id}.check.json`), "utf8"),
    ) as Check;
    others.set(id, theirs.owns ?? []);
  }
  const plan = planGrant(args.paths, owns, others, tree, base, args.shared);
  console.log(
    `checked against ${base}; ${others.size} live stream(s), ${skipped.length} merged ignored`,
  );
  for (const p of plan.already) console.log(`already owned: ${p}`);
  for (const s of plan.sharedWith) console.log(`shared: ${s}`);
  if (plan.refused.length > 0) {
    console.error(
      `REFUSED, nothing written:\n${plan.refused.map((r) => `  - ${r}`).join("\n")}`,
    );
    process.exitCode = 1;
    return;
  }
  if (plan.add.length === 0) {
    console.log("nothing to grant");
    return;
  }
  const source = resolve(briefs, "src", `${args.stream}.md`);
  const ownsLine = `@owns ${plan.sourceWords.join(" ")}`;
  if (args.dryRun) {
    console.log(
      `DRY RUN: would add to ${checkPath}:\n  ${plan.add.join("\n  ")}`,
    );
    if (existsSync(source))
      console.log(`would append to ${source}:\n  ${ownsLine}`);
  } else {
    check.owns = [...owns, ...plan.add];
    writeFileSync(checkPath, `${JSON.stringify(check, null, 2)}\n`);
    console.log(`added to ${checkPath}:\n  ${plan.add.join("\n  ")}`);
    if (existsSync(source)) {
      const text = readFileSync(source, "utf8");
      writeFileSync(source, `${text.replace(/\n*$/, "\n")}${ownsLine}\n`);
      console.log(`appended to ${source}: ${ownsLine}`);
    } else
      console.log(
        `no brief source at ${source}; a re-slice won't know this grant`,
      );
  }
  console.log(
    `\ngrant-owns can't call SendMessage (it is a tool of your session, not of a script). Send:\n\nSendMessage({ to: "${args.stream}", message: ${JSON.stringify(messageText(plan.add, checkPath))} })`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
