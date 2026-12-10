import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CheckRow,
  failureReport,
  fetchChecks,
  type Gh,
  jobOf,
  parseArgs,
  parseDuration,
  trimLog,
  verdictOf,
  waitFor,
} from "./ci-wait.ts";

const row = (over: Partial<CheckRow>): CheckRow => ({
  name: "ci-gate",
  state: "SUCCESS",
  bucket: "pass",
  link: "https://github.com/o/r/actions/runs/11/job/22",
  workflow: "ci-gate",
  ...over,
});

const ok = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });

describe("parseDuration", () => {
  it("reads units, and bare numbers as minutes", () => {
    assert.equal(parseDuration("45m"), 45 * 60_000);
    assert.equal(parseDuration("90s"), 90_000);
    assert.equal(parseDuration("1h"), 3_600_000);
    assert.equal(parseDuration("10"), 600_000);
    assert.equal(parseDuration("soon"), null);
  });
});

describe("parseArgs", () => {
  it("takes defaults and flags", () => {
    const a = parseArgs(["#812", "--repo", "o/r", "--timeout", "5m"]);
    assert.ok(typeof a !== "string");
    assert.equal(a.pr, "812");
    assert.equal(a.repo, "o/r");
    assert.equal(a.check, "ci-gate");
    assert.equal(a.timeoutMs, 300_000);
    assert.equal(a.intervalMs, 30_000);
  });
  it("refuses a missing PR, a bad duration and unknown flags", () => {
    assert.equal(parseArgs([]), "name a PR number");
    assert.match(String(parseArgs(["1", "--timeout", "x"])), /duration/);
    assert.match(String(parseArgs(["1", "--merge"])), /unknown flag/);
    assert.equal(parseArgs(["--help"]), "");
  });
});

describe("verdictOf", () => {
  it("is pending while the check is absent or running", () => {
    assert.equal(verdictOf([], "ci-gate"), "pending");
    assert.equal(verdictOf([row({ name: "lint" })], "ci-gate"), "pending");
    assert.equal(verdictOf([row({ bucket: "pending" })], "ci-gate"), "pending");
  });
  it("passes only on pass, and treats cancel and skipping as a fail", () => {
    assert.equal(verdictOf([row({})], "ci-gate"), "pass");
    assert.equal(verdictOf([row({ bucket: "fail" })], "ci-gate"), "fail");
    assert.equal(verdictOf([row({ bucket: "cancel" })], "ci-gate"), "fail");
    assert.equal(verdictOf([row({ bucket: "skipping" })], "ci-gate"), "fail");
  });
  it("waits on a re-run over an older result", () => {
    const rows = [row({ bucket: "fail" }), row({ bucket: "pending" })];
    assert.equal(verdictOf(rows, "ci-gate"), "pending");
  });
});

describe("fetchChecks", () => {
  it("parses JSON even when gh exits non-zero for pending checks", () => {
    const gh: Gh = () => ok(JSON.stringify([row({ bucket: "pending" })]), 8);
    assert.equal(fetchChecks(gh, "1")[0].bucket, "pending");
  });
  it("reads 'no checks reported' as none yet, and throws on other errors", () => {
    const none: Gh = () => ({
      code: 1,
      stdout: "",
      stderr: "no checks reported on the 'x' branch",
    });
    assert.deepEqual(fetchChecks(none, "1"), []);
    const bad: Gh = () => ({ code: 1, stdout: "", stderr: "HTTP 404" });
    assert.throws(() => fetchChecks(bad, "1"), /HTTP 404/);
  });
  it("passes --repo through", () => {
    let seen: string[] = [];
    fetchChecks(
      (args) => {
        seen = args;
        return ok("[]");
      },
      "5",
      "o/r",
    );
    assert.deepEqual(seen.slice(0, 5), ["pr", "checks", "5", "--repo", "o/r"]);
  });
});

describe("jobOf and trimLog", () => {
  it("finds an Actions job, and nothing in another app's link", () => {
    assert.deepEqual(jobOf("https://github.com/o/r/actions/runs/11/job/22"), {
      run: "11",
      job: "22",
    });
    assert.equal(jobOf("https://app.codacy.com/gh/o/r/pull-requests/1"), null);
  });
  it("drops columns, timestamps, colour and blanks, and keeps the tail", () => {
    const log = [
      "test\tRun tests\t2026-12-08T10:00:00.1234567Z first",
      "test\tRun tests\t2026-12-08T10:00:01.0000000Z ^[[31mFAIL\x1b[0m x.test.ts",
      "test\tRun tests\t2026-12-08T10:00:02.0000000Z ",
      "test\tRun tests\t2026-12-08T10:00:03.0000000Z last",
    ].join("\n");
    assert.deepEqual(trimLog(log, 2), ["FAIL x.test.ts", "last"]);
  });
  it("ends at the last ##[error] line, before the cleanup steps", () => {
    const at = (t: string) => `db\tUNKNOWN STEP\t2026-12-08T10:00:00Z ${t}`;
    const log = [
      "##[group]Run bun run test",
      "##[endgroup]",
      "Error: unreachable",
      "##[error]Process completed with exit code 1.",
      "##[group]Run docker compose down -v",
      "Post job cleanup.",
    ]
      .map(at)
      .join("\n");
    assert.deepEqual(trimLog(log), [
      "▸ Run bun run test",
      "Error: unreachable",
      "##[error]Process completed with exit code 1.",
    ]);
  });
});

describe("failureReport", () => {
  it("lists failing checks and fetches each failed job's log once", () => {
    const calls: string[][] = [];
    const gh: Gh = (args) => {
      calls.push(args);
      return ok("j\ts\t2026-12-08T10:00:00Z boom");
    };
    const rows = [
      row({ bucket: "fail", name: "ci-gate" }),
      row({
        bucket: "fail",
        name: "test",
        link: "https://github.com/o/r/actions/runs/1/job/22",
      }),
      row({
        bucket: "fail",
        name: "test again",
        link: "https://github.com/o/r/actions/runs/1/job/22",
      }),
      row({
        bucket: "pass",
        name: "lint",
        link: "https://github.com/o/r/actions/runs/1/job/3",
      }),
      row({
        bucket: "fail",
        name: "Codacy",
        link: "https://app.codacy.com/x",
        workflow: "",
      }),
    ];
    const text = failureReport(gh, rows, "o/r", "ci-gate");
    assert.match(text, /4 failing check\(s\)/);
    assert.doesNotMatch(text, /── ci-gate/);
    assert.match(text, /✗ Codacy/);
    assert.doesNotMatch(text, /lint/);
    assert.match(text, /boom/);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], [
      "run",
      "view",
      "--job",
      "22",
      "--repo",
      "o/r",
      "--log-failed",
    ]);
  });
});

describe("waitFor", () => {
  const run = async (answers: CheckRow[][], timeoutMs = 600_000) => {
    let t = 0;
    let i = 0;
    const lines: string[] = [];
    const gh: Gh = (args) =>
      args[0] === "run"
        ? ok("j\ts\t2026-12-08T10:00:00Z broke here")
        : ok(JSON.stringify(answers[Math.min(i++, answers.length - 1)]));
    const code = await waitFor(
      { pr: "7", check: "ci-gate", timeoutMs, intervalMs: 30_000 },
      {
        gh,
        now: () => t,
        sleep: async (ms) => {
          t += ms;
        },
        log: (l) => lines.push(l),
      },
    );
    return { code, out: lines.join("\n"), polls: i };
  };

  it("exits 0 once the check passes", async () => {
    const r = await run([[], [row({ bucket: "pending" })], [row({})]]);
    assert.equal(r.code, 0);
    assert.equal(r.polls, 3);
    assert.match(r.out, /passed after 1\.0 min/);
  });
  it("exits 1 on a fail, with the log tail", async () => {
    const r = await run([[row({ bucket: "fail", state: "FAILURE" })]]);
    assert.equal(r.code, 1);
    assert.match(r.out, /FAILED/);
    assert.match(r.out, /broke here/);
  });
  it("exits 2 when the timeout passes", async () => {
    const r = await run([[row({ bucket: "pending" })]], 90_000);
    assert.equal(r.code, 2);
    assert.match(r.out, /timed out/);
    assert.equal(r.polls, 4);
  });
});
