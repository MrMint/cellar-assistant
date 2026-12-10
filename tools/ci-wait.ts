// Waits for one CI check on a PR, so the lead never loops on `gh pr checks`.
//
//   node tools/ci-wait.ts <pr> [--repo owner/name] [--check ci-gate] [--timeout 45m] [--interval 30s]
//
// Exits 0 when the check passes, 1 when it fails (or is cancelled or skipped), 2 on timeout, and 3
// on a usage or gh error. On a failure it prints every failing check, and for each failed GitHub
// Actions job the last LOG_LINES lines of `gh run view --job <id> --log-failed`, with the step
// columns and timestamps trimmed off.
//
// Run it with the Bash tool's run_in_background: the lead is notified when it exits, and its output
// is the verdict, so no turn is spent watching.
//
// WHY: in phase 5B the lead spent about 260 Bash calls on `until gh pr checks … ci-gate …; sleep 30`
// loops, each one a full-context turn.
//
// Every export is pure or takes its gh runner as an argument; only the main-guard touches gh.

import { spawnSync } from "node:child_process";

export const USAGE =
  "usage: node tools/ci-wait.ts <pr> [--repo owner/name] [--check ci-gate] [--timeout 45m] [--interval 30s]";
export const LOG_LINES = 40;

export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}
/** Runs `gh <args>`; tests pass a fake. */
export type Gh = (args: string[]) => GhResult;

export const realGh: Gh = (args) => {
  const r = spawnSync("gh", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    code: r.status ?? 1,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? String(r.error ?? ""),
  };
};

export interface CheckRow {
  name: string;
  state: string;
  bucket: string; // pass | fail | pending | skipping | cancel
  link: string;
  workflow: string;
}

export type Verdict = "pass" | "fail" | "pending";

/** Parses a duration: `45m`, `90s`, `1h`, or a bare number of minutes. */
export function parseDuration(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? "m";
  const scale = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit] ?? 60_000;
  return n * scale;
}

export interface Args {
  pr: string;
  repo?: string;
  check: string;
  timeoutMs: number;
  intervalMs: number;
}

/** Returns the args, or an error string ("" for --help). */
export function parseArgs(argv: string[]): Args | string {
  if (argv.includes("--help") || argv.includes("-h")) return "";
  const out: Partial<Args> & { check: string } = {
    check: "ci-gate",
    timeoutMs: 45 * 60_000,
    intervalMs: 30_000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    try {
      if (a === "--repo") out.repo = value();
      else if (a === "--check") out.check = value();
      else if (a === "--timeout" || a === "--interval") {
        const ms = parseDuration(value());
        if (ms === null) return `${a}: write a duration like 45m, 90s or 1h`;
        if (a === "--timeout") out.timeoutMs = ms;
        else out.intervalMs = ms;
      } else if (a.startsWith("--")) return `unknown flag ${a}`;
      else if (out.pr === undefined) out.pr = a;
      else return `one PR only, got ${out.pr} and ${a}`;
    } catch (error) {
      return (error as Error).message;
    }
  }
  if (out.pr === undefined || !/^\d+$/.test(out.pr.replace(/^#/, "")))
    return "name a PR number";
  out.pr = out.pr.replace(/^#/, "");
  return out as Args;
}

export const repoArgs = (repo?: string): string[] =>
  repo ? ["--repo", repo] : [];

/** Reads every check on a PR. gh exits non-zero while checks are pending or failed, so the exit
 *  code is ignored whenever stdout holds JSON. */
export function fetchChecks(gh: Gh, pr: string, repo?: string): CheckRow[] {
  const r = gh([
    "pr",
    "checks",
    pr,
    ...repoArgs(repo),
    "--json",
    "name,state,bucket,link,workflow",
  ]);
  const text = r.stdout.trim();
  if (text.startsWith("[")) return JSON.parse(text) as CheckRow[];
  // `gh pr checks` says "no checks reported" before CI has queued anything.
  if (/no checks reported/i.test(r.stderr + r.stdout)) return [];
  throw new Error(
    `gh pr checks ${pr} failed (exit ${r.code}): ${r.stderr.trim() || text}`,
  );
}

/** The named check's verdict. Absent or still running is pending; cancelled or skipped is a fail,
 *  because neither proves anything. When a check re-ran, any pending row wins over a finished one. */
export function verdictOf(rows: CheckRow[], check: string): Verdict {
  const mine = rows.filter((r) => r.name === check);
  if (mine.length === 0) return "pending";
  if (mine.some((r) => r.bucket === "pending")) return "pending";
  if (mine.every((r) => r.bucket === "pass")) return "pass";
  return "fail";
}

/** The run and job ids in a GitHub Actions job link, or null for another app's check. */
export function jobOf(link: string): { run: string; job: string } | null {
  const m = /\/actions\/runs\/(\d+)\/job\/(\d+)/.exec(link);
  return m ? { run: m[1], job: m[2] } : null;
}

/** A log line's timestamp, after an optional byte-order mark. */
const STAMP = new RegExp(
  `^${String.fromCharCode(0xfeff)}?\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z ?`,
);
/** Actions logs carry colour codes as a real ESC or as the two characters `^[`. */
const COLOUR = new RegExp(
  `(?:${String.fromCharCode(27)}|\\^\\[)\\[[0-9;]*m`,
  "g",
);

/** Trims `gh run view --log-failed` output to the `n` lines of message text that end at the job's
 *  last `##[error]` line (the steps after it are cleanup), or at the end when there is none. Drops
 *  the job and step columns, the timestamp, ANSI colour and `##[endgroup]`. gh often can't tell
 *  which step failed and prints the whole job as "UNKNOWN STEP", which is why the anchor matters. */
export function trimLog(log: string, n = LOG_LINES): string[] {
  const lines = log
    .split("\n")
    .map((line) => {
      const cols = line.split("\t");
      const text = cols.length >= 3 ? cols.slice(2).join("\t") : line;
      return text
        .replace(STAMP, "")
        .replace(COLOUR, "")
        .replace(/^##\[group\]/, "▸ ")
        .trimEnd();
    })
    .filter((line) => line.trim() !== "" && line !== "##[endgroup]");
  let end = lines.length;
  for (let i = lines.length - 1; i >= 0; i--)
    if (lines[i].startsWith("##[error]")) {
      end = i + 1;
      break;
    }
  return lines.slice(Math.max(0, end - n), end);
}

/** The failure report: failing checks first, then each failed Actions job's log tail. */
export function failureReport(
  gh: Gh,
  rows: CheckRow[],
  repo?: string,
  gate?: string,
): string {
  const failing = rows.filter(
    (r) => r.bucket === "fail" || r.bucket === "cancel",
  );
  const out = [`${failing.length} failing check(s):`];
  for (const r of failing)
    out.push(
      `  ✗ ${r.workflow ? `${r.workflow} / ` : ""}${r.name}  ${r.state}  ${r.link}`,
    );
  // The gate's own log only polls the other workflows; skip it when a real job failed.
  const jobs = failing.filter((r) => r.name !== gate && jobOf(r.link));
  const seen = new Set<string>();
  for (const r of jobs.length > 0 ? jobs : failing) {
    const job = jobOf(r.link);
    if (!job || seen.has(job.job)) continue;
    seen.add(job.job);
    const log = gh([
      "run",
      "view",
      "--job",
      job.job,
      ...repoArgs(repo),
      "--log-failed",
    ]);
    const tail = trimLog(log.stdout);
    out.push("", `── ${r.name} (job ${job.job}), last ${tail.length} lines ──`);
    if (tail.length === 0)
      out.push(
        `  (no failed-step log: ${log.stderr.trim() || "the job may have been cancelled"})`,
      );
    else out.push(...tail.map((l) => `  ${l}`));
  }
  return out.join("\n");
}

export interface WaitDeps {
  gh: Gh;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
}

/** Polls until the check settles or the timeout passes. Returns the exit code. */
export async function waitFor(args: Args, deps: WaitDeps): Promise<number> {
  const start = deps.now();
  let last = "";
  for (;;) {
    const rows = fetchChecks(deps.gh, args.pr, args.repo);
    const verdict = verdictOf(rows, args.check);
    const mins = ((deps.now() - start) / 60_000).toFixed(1);
    if (verdict === "pass") {
      deps.log(`PR #${args.pr}: ${args.check} passed after ${mins} min.`);
      return 0;
    }
    if (verdict === "fail") {
      deps.log(`PR #${args.pr}: ${args.check} FAILED after ${mins} min.`);
      deps.log(failureReport(deps.gh, rows, args.repo, args.check));
      return 1;
    }
    const pending = rows.filter((r) => r.bucket === "pending").length;
    const status = `${pending} check(s) pending`;
    if (status !== last) {
      deps.log(`PR #${args.pr}: waiting on ${args.check}; ${status}.`);
      last = status;
    }
    if (deps.now() - start + args.intervalMs > args.timeoutMs) {
      deps.log(
        `PR #${args.pr}: ${args.check} still pending after ${mins} min; timed out.`,
      );
      return 2;
    }
    await deps.sleep(args.intervalMs);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === "string") {
    if (args) console.error(args);
    console.error(USAGE);
    process.exitCode = args ? 3 : 0;
    return;
  }
  try {
    process.exitCode = await waitFor(args, {
      gh: realGh,
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => console.log(line),
    });
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 3;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
