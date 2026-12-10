import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Gh } from "./ci-wait.ts";
import {
  type Args,
  appendNotes,
  appendResume,
  type Deps,
  firstParagraph,
  integrationBranch,
  mergeStream,
  notesEntry,
  type PrView,
  parseArgs,
  refusals,
  resumeLine,
  streamOf,
  stripComments,
} from "./merge-stream.ts";

const pr = (over: Partial<PrView> = {}): PrView => ({
  number: 912,
  title: "phase5b fix mapc: town chips",
  body: "## Summary\n\nTown chips come from MapActor.towns.\nBeer and Wine chips too.\n\n## Pre-PR\n- all green",
  baseRefName: "claude/phase5b",
  headRefName: "claude/phase5b-fix-mapc",
  state: "OPEN",
  mergeable: "MERGEABLE",
  changedFiles: 7,
  url: "https://github.com/o/r/pull/912",
  ...over,
});

describe("parseArgs", () => {
  it("needs a PR and --build", () => {
    assert.equal(parseArgs(["1"]), "--build <dir> is required");
    assert.equal(parseArgs(["--build", "b"]), "name a PR number");
    const a = parseArgs(["#9", "--build", "b", "--dry-run"]);
    assert.ok(typeof a !== "string");
    assert.equal(a.pr, "9");
    assert.equal(a.dryRun, true);
    assert.equal(a.check, "ci-gate");
  });
});

describe("integrationBranch and streamOf", () => {
  it("takes --branch, then RESUME.md, then the dir name", () => {
    const resume = "- **Integration branch:** `claude/p5`, worktree x";
    assert.equal(
      integrationBranch("/b/phase5b", resume, "claude/x"),
      "claude/x",
    );
    assert.equal(integrationBranch("/b/phase5b", resume), "claude/p5");
    assert.equal(integrationBranch("/b/phase5b/", ""), "claude/phase5b");
    const template = "- **Integration branch:** `claude/<build>`, worktree";
    assert.equal(integrationBranch("/b/p6", template), "claude/p6");
  });
  it("strips the integration prefix from the head branch", () => {
    assert.equal(
      streamOf("claude/phase5b-fix-mapc", "claude/phase5b"),
      "fix-mapc",
    );
    assert.equal(streamOf("other/x", "claude/phase5b"), "other/x");
  });
});

describe("firstParagraph", () => {
  it("skips headings and comments and joins the first paragraph", () => {
    assert.equal(
      firstParagraph(pr().body),
      "Town chips come from MapActor.towns. Beer and Wine chips too.",
    );
    assert.equal(firstParagraph("<!-- x -->\nOne.\n\nTwo."), "One.");
    assert.equal(firstParagraph(""), "");
  });
  it("leaves no comment marker from nested, overlapping or unclosed comments", () => {
    for (const input of [
      "<!<!--- x -->-- y -->",
      "<!-- unclosed",
      "a <!-- b <!-- c --> d --> e",
      "<-->!-- z",
      "x --> y",
    ]) {
      const out = stripComments(input);
      assert.ok(!out.includes("<!--"), `${input} → ${out}`);
      assert.ok(!out.includes("-->"), `${input} → ${out}`);
    }
    assert.equal(stripComments("keep <!-- unclosed"), "keep ");
    assert.equal(firstParagraph("<!-- unclosed\n\nhidden"), "");
    assert.equal(firstParagraph("Shown.<!-- note -->"), "Shown.");
  });
  it("caps a long paragraph", () => {
    const long = firstParagraph("word ".repeat(400));
    assert.ok(long.length <= 500);
    assert.ok(long.endsWith("…"));
  });
});

describe("refusals", () => {
  it("is empty for an open, green PR into the integration branch", () => {
    assert.deepEqual(refusals(pr(), "claude/phase5b", "pass", "ci-gate"), []);
  });
  it("refuses main even when main is named as the integration branch", () => {
    const r = refusals(pr({ baseRefName: "main" }), "main", "pass", "ci-gate");
    assert.match(r.join(), /never merges into main/);
  });
  it("refuses a wrong base, a closed PR, a conflict and an unfinished check", () => {
    const r = refusals(
      pr({ baseRefName: "claude/other", state: "CLOSED" }),
      "claude/phase5b",
      "pending",
      "ci-gate",
    );
    assert.equal(r.length, 3);
    assert.match(r[1], /closed/);
    assert.match(r[2], /ci-wait/);
    assert.match(
      refusals(
        pr({ mergeable: "CONFLICTING" }),
        "claude/phase5b",
        "pass",
        "ci-gate",
      )[0],
      /conflicts/,
    );
    assert.deepEqual(
      refusals(
        pr({ state: "MERGED", mergeable: "CONFLICTING" }),
        "claude/phase5b",
        "pass",
        "x",
      ),
      ["the PR is merged"],
    );
    assert.match(
      refusals(pr(), "claude/phase5b", "fail", "ci-gate")[0],
      /failing/,
    );
  });
});

describe("entries", () => {
  it("formats the NOTES entry and the RESUME line", () => {
    assert.equal(
      notesEntry(pr(), "fix-mapc", "0123456789abcdef"),
      "- **fix-mapc** (#912 · 01234567 · 7 files) phase5b fix mapc: town chips: Town chips come from MapActor.towns. Beer and Wine chips too.",
    );
    assert.equal(
      resumeLine(pr(), "fix-mapc", "0123456789", new Date(2026, 11, 8, 9, 5)),
      "- 2026-12-08 09:05 fix-mapc merged (#912, 01234567, 7 files).",
    );
  });
  it("appends to NOTES.md, writing a header when it is missing", () => {
    assert.equal(
      appendNotes("# N\n\n- a\n\n", "/b/p", "- b"),
      "# N\n\n- a\n- b\n",
    );
    assert.match(
      appendNotes(null, "/b/p5", "- b"),
      /^# Notes · p5\n[\s\S]*\n- b\n$/,
    );
  });
  it("appends under ## Log, before the next section, making it when missing", () => {
    assert.equal(appendResume(null, "- x"), "## Log\n\n- x\n");
    assert.equal(
      appendResume("# R\n\n## Next step\n\ngo\n", "- x"),
      "# R\n\n## Next step\n\ngo\n\n## Log\n\n- x\n",
    );
    assert.equal(
      appendResume("# R\n\n## Log\n\n- a\n\n## Next step\n\ngo\n", "- b"),
      "# R\n\n## Log\n\n- a\n- b\n\n## Next step\n\ngo\n",
    );
    assert.equal(
      appendResume("## Log\n## Next\n", "- b"),
      "## Log\n\n- b\n\n## Next\n",
    );
  });
});

describe("mergeStream", () => {
  const harness = (view: PrView, gate = "pass") => {
    const files = new Map<string, string>([["/b/p5/RESUME.md", "# R\n"]]);
    const calls: string[][] = [];
    const lines: string[] = [];
    const gh: Gh = (args) => {
      calls.push(args);
      if (args[1] === "checks")
        return {
          code: 0,
          stdout: JSON.stringify([
            {
              name: "ci-gate",
              bucket: gate,
              state: "",
              link: "",
              workflow: "",
            },
          ]),
          stderr: "",
        };
      if (args[1] === "merge") return { code: 0, stdout: "", stderr: "" };
      if (args.includes("state,mergeCommit"))
        return {
          code: 0,
          stdout: JSON.stringify({
            state: "MERGED",
            mergeCommit: { oid: "abcdef1234" },
          }),
          stderr: "",
        };
      return { code: 0, stdout: JSON.stringify(view), stderr: "" };
    };
    const deps: Deps = {
      gh,
      read: (p) => files.get(p) ?? null,
      write: (p, t) => files.set(p, t),
      now: () => new Date(2026, 11, 8, 10, 0),
      log: (l) => lines.push(l),
    };
    const args = (over: Partial<Args> = {}): Args => ({
      pr: "912",
      build: "/b/p5",
      branch: "claude/phase5b",
      check: "ci-gate",
      dryRun: false,
      ...over,
    });
    return { files, calls, lines, deps, args };
  };

  it("merges, then writes NOTES.md and the RESUME log", () => {
    const h = harness(pr());
    assert.equal(mergeStream(h.args(), h.deps), 0);
    assert.ok(h.calls.some((c) => c[1] === "merge" && c.includes("--merge")));
    assert.match(
      h.files.get("/b/p5/NOTES.md") ?? "",
      /\*\*fix-mapc\*\* \(#912 · abcdef12/,
    );
    assert.match(
      h.files.get("/b/p5/RESUME.md") ?? "",
      /## Log\n\n- 2026-12-08 10:00 fix-mapc merged/,
    );
  });
  it("dry run merges nothing and writes nothing", () => {
    const h = harness(pr());
    assert.equal(mergeStream(h.args({ dryRun: true }), h.deps), 0);
    assert.ok(!h.calls.some((c) => c[1] === "merge"));
    assert.equal(h.files.size, 1);
    assert.match(
      h.lines.join("\n"),
      /DRY RUN: would run gh pr merge 912 --merge/,
    );
  });
  it("refuses a PR into main, and a red gate, without merging", () => {
    for (const h of [
      harness(pr({ baseRefName: "main" })),
      harness(pr(), "fail"),
    ]) {
      assert.equal(mergeStream(h.args(), h.deps), 1);
      assert.ok(!h.calls.some((c) => c[1] === "merge"));
      assert.match(h.lines.join("\n"), /REFUSED/);
    }
  });
});
