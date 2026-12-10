// Merges one stream's PR into the build's integration branch and records it in the build dir.
//
//   node tools/merge-stream.ts <pr> --build <dir> [--branch claude/<build>] [--repo owner/name]
//                              [--check ci-gate] [--dry-run]
//
// It refuses, and merges nothing, when:
//   * the PR's base is main or master (never, whatever --branch says);
//   * the PR's base isn't the build's integration branch: --branch, else RESUME.md's
//     `**Integration branch:** \`claude/<x>\`` line, else `claude/<build dir name>`;
//   * the PR isn't open, or GitHub reports it conflicting;
//   * the check (ci-gate) hasn't passed. Wait with `node tools/ci-wait.ts <pr>` first.
// Then it runs `gh pr merge <pr> --merge` (the head branch is kept; teardown checks it), reads the
// merge commit, and appends:
//   * to $BUILD/NOTES.md: `- **<stream>** (#<pr> · <sha> · <n> files) <title>: <first paragraph>`;
//   * to $BUILD/RESUME.md under `## Log` (made at the end when missing): one timestamped line.
// The NOTES entry is a floor: add what the next streams need that the PR body's first paragraph
// doesn't say. `--dry-run` prints the checks, the command and both entries, and writes nothing.
//
// WHY: in phase 5B the lead merged 36 PRs and wrote about 142 NOTES and RESUME entries by hand,
// each a full-context turn, and nothing stopped a merge into the wrong base.
//
// Every export is pure or takes its gh runner as an argument; only the main-guard touches gh and
// the disk.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  fetchChecks,
  type Gh,
  realGh,
  repoArgs,
  verdictOf,
} from "./ci-wait.ts";

export const USAGE =
  "usage: node tools/merge-stream.ts <pr> --build <dir> [--branch claude/<build>] [--repo owner/name] [--check ci-gate] [--dry-run]";
export const PARAGRAPH_MAX = 500;

export interface Args {
  pr: string;
  build: string;
  branch?: string;
  repo?: string;
  check: string;
  dryRun: boolean;
}

export function parseArgs(argv: string[]): Args | string {
  if (argv.includes("--help") || argv.includes("-h")) return "";
  const out: Partial<Args> = { check: "ci-gate", dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const takes = ["--build", "--branch", "--repo", "--check"];
    if (takes.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) return `${a} needs a value`;
      if (a === "--build") out.build = v;
      else if (a === "--branch") out.branch = v;
      else if (a === "--repo") out.repo = v;
      else out.check = v;
    } else if (a === "--dry-run") out.dryRun = true;
    else if (a.startsWith("--")) return `unknown flag ${a}`;
    else if (out.pr === undefined) out.pr = a.replace(/^#/, "");
    else return `one PR only, got ${out.pr} and ${a}`;
  }
  if (out.pr === undefined || !/^\d+$/.test(out.pr)) return "name a PR number";
  if (!out.build) return "--build <dir> is required";
  return out as Args;
}

/** The integration branch: --branch, else RESUME.md's line, else claude/<dir name>. */
export function integrationBranch(
  build: string,
  resume: string,
  flag?: string,
): string {
  if (flag) return flag;
  const m = /\*\*Integration branch:\*\*\s*`([^`]+)`/.exec(resume);
  if (m && !m[1].includes("<")) return m[1];
  return `claude/${basename(resolve(build))}`;
}

/** The stream id in a head branch `claude/<build>-<id>`, else the branch itself. */
export function streamOf(head: string, integration: string): string {
  const prefix = `${integration}-`;
  return head.startsWith(prefix) ? head.slice(prefix.length) : head;
}

/** Removes HTML comments until none is left, then any stray `<!--` or `-->`, so nested or
 *  unclosed markers can't survive (an unclosed `<!--` drops the rest of the text). */
export function stripComments(text: string): string {
  let out = text;
  for (;;) {
    // Each pass only shrinks the text, and runs again because a removal can join a new marker
    // (`<-->!--` becomes `<!--`).
    let next = out.replace(/<!--[\s\S]*?-->/g, "");
    const open = next.indexOf("<!--");
    if (open !== -1) next = next.slice(0, open);
    next = next.replaceAll("-->", "");
    if (next === out) return out;
    out = next;
  }
}

/** The PR body's first paragraph of prose: skips comments, headings and blank lines, joins the
 *  paragraph's lines and caps it at PARAGRAPH_MAX characters. */
export function firstParagraph(body: string): string {
  const text = stripComments(body).replace(/\r/g, "");
  const para: string[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "" || /^#{1,6}\s/.test(t) || /^```/.test(t)) {
      if (para.length > 0) break;
      continue;
    }
    para.push(t);
  }
  const joined = para.join(" ").replace(/\s+/g, " ").trim();
  return joined.length > PARAGRAPH_MAX
    ? `${joined.slice(0, PARAGRAPH_MAX - 1).trimEnd()}…`
    : joined;
}

export interface PrView {
  number: number;
  title: string;
  body: string;
  baseRefName: string;
  headRefName: string;
  state: string;
  mergeable: string;
  changedFiles: number;
  url: string;
}

/** Every reason to refuse the merge; empty means go. */
export function refusals(
  pr: PrView,
  integration: string,
  checkVerdict: string,
  check: string,
): string[] {
  const out: string[] = [];
  if (/^(main|master)$/.test(pr.baseRefName))
    out.push(
      `the PR's base is ${pr.baseRefName}; this tool never merges into main or master`,
    );
  else if (pr.baseRefName !== integration)
    out.push(
      `the PR's base is ${pr.baseRefName}, not the integration branch ${integration}`,
    );
  if (pr.state !== "OPEN") out.push(`the PR is ${pr.state.toLowerCase()}`);
  if (pr.state === "OPEN" && pr.mergeable === "CONFLICTING")
    out.push(
      "the PR conflicts with its base; the stream merges the base first",
    );
  if (checkVerdict !== "pass")
    out.push(
      `${check} is ${checkVerdict === "fail" ? "failing" : "not finished"}; run node tools/ci-wait.ts ${pr.number} first`,
    );
  return out;
}

export function notesEntry(pr: PrView, stream: string, sha: string): string {
  const para = firstParagraph(pr.body);
  const files = `${pr.changedFiles} file${pr.changedFiles === 1 ? "" : "s"}`;
  return `- **${stream}** (#${pr.number} · ${sha.slice(0, 8)} · ${files}) ${pr.title}${para ? `: ${para}` : ""}`;
}

export function resumeLine(
  pr: PrView,
  stream: string,
  sha: string,
  when: Date,
): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())} ${p(when.getHours())}:${p(when.getMinutes())}`;
  return `- ${stamp} ${stream} merged (#${pr.number}, ${sha.slice(0, 8)}, ${pr.changedFiles} files).`;
}

/** NOTES.md with the entry appended; a missing file gets a header first. */
export function appendNotes(
  notes: string | null,
  build: string,
  entry: string,
): string {
  const base =
    notes ??
    `# Notes · ${basename(resolve(build))}\n\nWhat each merged stream changed that later streams need. tools/merge-stream.ts appends one entry per merge.\n`;
  return `${base.replace(/\n*$/, "\n")}${entry}\n`;
}

/** RESUME.md with the line appended to the end of its `## Log` section, made when missing. */
export function appendResume(resume: string | null, line: string): string {
  const text = (resume ?? "").replace(/\n*$/, "\n");
  const lines = text === "\n" ? [] : text.replace(/\n$/, "").split("\n");
  const at = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  if (at === -1) {
    const head = lines.length > 0 ? [...lines, ""] : [];
    return `${[...head, "## Log", "", line].join("\n")}\n`;
  }
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++)
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i;
      break;
    }
  let insert = end;
  while (insert > at + 1 && lines[insert - 1].trim() === "") insert--;
  const before = lines.slice(0, insert);
  if (insert === at + 1) before.push("");
  const after = lines.slice(insert);
  const tail =
    after.length > 0 && after[0].trim() !== "" ? ["", ...after] : after;
  return `${[...before, line, ...tail].join("\n")}\n`;
}

export interface Deps {
  gh: Gh;
  read: (path: string) => string | null;
  write: (path: string, text: string) => void;
  now: () => Date;
  log: (line: string) => void;
}

function viewPr(gh: Gh, pr: string, repo?: string): PrView {
  const r = gh([
    "pr",
    "view",
    pr,
    ...repoArgs(repo),
    "--json",
    "number,title,body,baseRefName,headRefName,state,mergeable,changedFiles,url",
  ]);
  if (r.code !== 0)
    throw new Error(`gh pr view ${pr} failed: ${r.stderr.trim() || r.stdout}`);
  return JSON.parse(r.stdout) as PrView;
}

/** Runs the merge. Returns the exit code: 0 merged (or dry run clean), 1 refused or failed. */
export function mergeStream(args: Args, deps: Deps): number {
  const notesPath = join(args.build, "NOTES.md");
  const resumePath = join(args.build, "RESUME.md");
  const resume = deps.read(resumePath);
  const integration = integrationBranch(args.build, resume ?? "", args.branch);
  const pr = viewPr(deps.gh, args.pr, args.repo);
  const verdict = verdictOf(
    fetchChecks(deps.gh, args.pr, args.repo),
    args.check,
  );
  const stream = streamOf(pr.headRefName, integration);
  const no = refusals(pr, integration, verdict, args.check);
  deps.log(
    `#${pr.number} ${pr.title}\n  ${pr.headRefName} → ${pr.baseRefName} (integration: ${integration}) · ${args.check}: ${verdict} · ${pr.changedFiles} files`,
  );
  if (no.length > 0) {
    deps.log(`REFUSED:\n${no.map((n) => `  - ${n}`).join("\n")}`);
    return 1;
  }
  const merge = ["pr", "merge", args.pr, ...repoArgs(args.repo), "--merge"];
  if (args.dryRun) {
    const sha = "<merge sha>";
    deps.log(`DRY RUN: would run gh ${merge.join(" ")}`);
    deps.log(`would append to ${notesPath}:\n${notesEntry(pr, stream, sha)}`);
    deps.log(
      `would append to ${resumePath} § Log:\n${resumeLine(pr, stream, sha, deps.now())}`,
    );
    return 0;
  }
  const m = deps.gh(merge);
  if (m.code !== 0) {
    deps.log(`gh pr merge failed: ${m.stderr.trim() || m.stdout.trim()}`);
    return 1;
  }
  const after = deps.gh([
    "pr",
    "view",
    args.pr,
    ...repoArgs(args.repo),
    "--json",
    "state,mergeCommit",
  ]);
  const merged = JSON.parse(after.stdout || "{}") as {
    state?: string;
    mergeCommit?: { oid?: string } | null;
  };
  const sha = merged.mergeCommit?.oid ?? "unknown";
  if (merged.state !== "MERGED")
    deps.log(
      `warning: gh says the PR is ${merged.state ?? "unknown"} (auto-merge queued?); recording it anyway`,
    );
  const entry = notesEntry(pr, stream, sha);
  deps.write(notesPath, appendNotes(deps.read(notesPath), args.build, entry));
  const line = resumeLine(pr, stream, sha, deps.now());
  deps.write(resumePath, appendResume(deps.read(resumePath), line));
  deps.log(`merged #${pr.number} as ${sha.slice(0, 8)}.\n${entry}\n${line}`);
  deps.log(
    "Add to NOTES.md what the next streams need that this entry doesn't say, and copy the PR's hand-offs into HANDOFFS.md.",
  );
  return 0;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === "string") {
    if (args) console.error(args);
    console.error(USAGE);
    process.exitCode = args ? 2 : 0;
    return;
  }
  if (!existsSync(args.build)) {
    console.error(`no build dir at ${args.build}`);
    process.exitCode = 2;
    return;
  }
  try {
    process.exitCode = mergeStream(args, {
      gh: realGh,
      read: (p) => (existsSync(p) ? readFileSync(p, "utf8") : null),
      write: (p, text) => writeFileSync(p, text),
      now: () => new Date(),
      log: (line) => console.log(line),
    });
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
