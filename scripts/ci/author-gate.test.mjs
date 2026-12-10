// Tests the `decide` step of .github/workflows/author-gate.yaml.
//
//   node --test scripts/ci/author-gate.test.mjs
//
// The workflow runs no repository code (it has no checkout), so the decision
// lives in the workflow as a `shell: node {0}` step. This lifts that step's
// `run:` block out of the file, by indentation, and runs it with node and the
// env the workflow would give it, so the tested code is the deployed code. Run
// by ci-guards.yaml.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = fileURLToPath(
  new URL("../../.github/workflows/author-gate.yaml", import.meta.url),
);

function decideScript() {
  const lines = readFileSync(workflow, "utf8").split("\n");
  const idLine = lines.findIndex((l) => /^\s*id: decide\s*$/.test(l));
  assert.ok(idLine >= 0, "author-gate.yaml has no step with id: decide");
  const stepIndent = lines[idLine].search(/\S/);
  let i = idLine + 1;
  while (i < lines.length && !/^\s*run: \|\s*$/.test(lines[i])) {
    const indent = lines[i].search(/\S/);
    assert.ok(indent < 0 || indent >= stepIndent, "decide step has no run: block");
    i++;
  }
  assert.ok(i < lines.length, "decide step has no run: block");
  const body = [];
  for (i++; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() !== "" && l.search(/\S/) <= stepIndent) break;
    body.push(l);
  }
  const cut = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.search(/\S/)),
  );
  return body.map((l) => l.slice(cut)).join("\n");
}

const dir = mkdtempSync(join(tmpdir(), "author-gate-"));
// GitHub writes the step to a file without an extension; .cjs matches how node
// runs it there (CommonJS).
const script = join(dir, "decide.cjs");
writeFileSync(script, decideScript());

const OWNER = "MrMint";
const REPO = "MrMint/cellar-assistant";
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);

let n = 0;
function run({
  author = OWNER,
  headRepo = REPO,
  baseRepo = REPO,
  headSha = HEAD,
  reviews = [],
} = {}) {
  const file = join(dir, `reviews-${n++}.json`);
  // As `gh api --paginate --slurp` writes it: an array of pages.
  writeFileSync(file, JSON.stringify([reviews]));
  const r = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      OWNER,
      AUTHOR: author,
      HEAD_REPO: headRepo,
      BASE_REPO: baseRepo,
      HEAD_SHA: headSha,
      REVIEWS_FILE: file,
    },
  });
  return { pass: r.status === 0, out: r.stdout + r.stderr };
}

let id = 1;
const review = (state, commit = HEAD, login = OWNER, at = id) => ({
  id: id++,
  user: { login },
  state,
  commit_id: commit,
  submitted_at: new Date(Date.UTC(2026, 11, 1, 0, 0, at)).toISOString(),
});

test("the owner's PR from this repository passes with no review", () => {
  const r = run();
  assert.ok(r.pass, r.out);
});

test("the owner's login on a fork needs approval", () => {
  const r = run({ headRepo: "MrMint-alt/cellar-assistant" });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /waiting for @MrMint's approval of aaaaaaa/);
});

test("a deleted head repository needs approval", () => {
  const r = run({ headRepo: "" });
  assert.ok(!r.pass, r.out);
});

test("another user's PR without a review fails", () => {
  const r = run({ author: "someone", headRepo: "someone/cellar-assistant" });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /waiting for @MrMint's approval of aaaaaaa: no review yet/);
});

test("the owner's approval of the head commit passes", () => {
  const r = run({ author: "someone", reviews: [review("APPROVED")] });
  assert.ok(r.pass, r.out);
});

test("an approval of an older commit fails", () => {
  const r = run({ author: "someone", reviews: [review("APPROVED", OLD)] });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /approval was of bbbbbbb/);
});

test("an approval followed by changes requested fails", () => {
  const r = run({
    author: "someone",
    reviews: [review("APPROVED"), review("CHANGES_REQUESTED")],
  });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /latest review is CHANGES_REQUESTED/);
});

test("a dismissed approval fails", () => {
  // GitHub rewrites a dismissed review's state to DISMISSED.
  const r = run({ author: "someone", reviews: [review("DISMISSED")] });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /latest review is DISMISSED/);
});

test("an approval followed by a dismissed review fails", () => {
  const r = run({
    author: "someone",
    reviews: [review("APPROVED"), review("DISMISSED")],
  });
  assert.ok(!r.pass, r.out);
});

test("order is by submitted_at, not by position in the list", () => {
  const later = review("CHANGES_REQUESTED", HEAD, OWNER, 50);
  const earlier = review("APPROVED", HEAD, OWNER, 10);
  const r = run({ author: "someone", reviews: [later, earlier] });
  assert.ok(!r.pass, r.out);
});

test("a comment after an approval does not undo it", () => {
  const r = run({
    author: "someone",
    reviews: [review("APPROVED"), review("COMMENTED", OLD)],
  });
  assert.ok(r.pass, r.out);
});

test("release-please's app PR needs approval", () => {
  const bot = { author: "cellar-assistant[bot]", headRepo: REPO };
  assert.ok(!run(bot).pass);
  assert.ok(run({ ...bot, reviews: [review("APPROVED")] }).pass);
});

test("reviews from other users don't count", () => {
  const r = run({
    author: "renovate[bot]",
    reviews: [
      review("APPROVED", HEAD, "someone"),
      review("APPROVED", HEAD, "renovate[bot]"),
    ],
  });
  assert.ok(!r.pass, r.out);
  assert.match(r.out, /no review yet/);
});

test("the owner's login matches case-insensitively", () => {
  const r = run({ author: "mrmint", reviews: [], headRepo: "mrmint/Cellar-Assistant" });
  assert.ok(r.pass, r.out);
});
