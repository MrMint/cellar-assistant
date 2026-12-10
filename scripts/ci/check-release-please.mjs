#!/usr/bin/env node
// Holds .github/workflows/release-please.yaml to the GitHub App token.
//
//   node scripts/ci/check-release-please.mjs [path/to/release-please.yaml]
//
// Run by ci-guards.yaml on every PR that touches a workflow. Release-please
// runs only on a push to `main`, so a broken token there shows up after the
// merge, and it did: it failed silently for days on its token and
// permissions. With the default GITHUB_TOKEN it cannot open the release PR
// (the repository does not let Actions create PRs), and a tag or push made
// with that token starts no workflow. So this asserts, from the file alone,
// with no secret and no API call:
//
//   1. a step with `id: app-token` uses actions/create-github-app-token and
//      passes an app id (or client id) and a private key;
//   2. it runs before the release-please step;
//   3. the googleapis/release-please-action step passes
//      `token: ${{ steps.app-token.outputs.token }}`;
//   4. every actions/checkout step does too (the "Deploy Prod" push to
//      `production` goes out with the checkout's credentials).
//
// A line-and-indent reader, not a YAML parser, so it needs no install; it
// fails closed (exit 2) when it cannot find the steps, rather than passing.
// Exit 0 ok, 1 a violation, 2 unusable input.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

// Relative to the working directory, so a CI annotation lands on the file.
const file = relative(
  process.cwd(),
  process.argv[2] ??
    fileURLToPath(
      new URL("../../.github/workflows/release-please.yaml", import.meta.url),
    ),
);
const lines = readFileSync(file, "utf8").split("\n");

const APP_TOKEN = "${{ steps.app-token.outputs.token }}";

// Each step: the lines from its `- ` to the next `- ` at the same indent, or
// to the first line indented less than the step's keys.
const steps = [];
let current = null;
for (const line of lines) {
  if (/^\s*(#.*)?$/.test(line)) continue;
  const indent = line.search(/\S/);
  const dash = /^(\s*)- /.exec(line);
  if (current !== null) {
    const ended =
      indent < current.dashIndent ||
      (dash !== null && dash[1].length === current.dashIndent);
    if (!ended) {
      current.lines.push(line.trim());
      continue;
    }
    steps.push(current);
    current = null;
  }
  if (dash !== null && /^\s*- (uses|name|id|run|if|with):/.test(line)) {
    current = { dashIndent: dash[1].length, lines: [line.trim().slice(2)] };
  }
}
if (current !== null) steps.push(current);

const value = (step, key) => {
  const m = step.lines
    .map((l) => new RegExp(`^${key}:\\s*(.*?)\\s*$`).exec(l))
    .find((x) => x !== null);
  return m?.[1]?.replace(/^(["'])(.*)\1$/, "$2");
};
const uses = (step) => value(step, "uses") ?? "";

const errors = [];
const fail = (code, message) => {
  console.error(`::error file=${file}::release-please: ${message}`);
  process.exit(code);
};

const releaseAt = steps.findIndex((s) =>
  uses(s).startsWith("googleapis/release-please-action@"),
);
if (releaseAt === -1) {
  fail(2, "no googleapis/release-please-action step found; update this check.");
}
const tokenAt = steps.findIndex((s) => value(s, "id") === "app-token");

if (tokenAt === -1) {
  errors.push("no step with `id: app-token`; release-please needs the App token.");
} else {
  const step = steps[tokenAt];
  if (!uses(step).startsWith("actions/create-github-app-token@")) {
    errors.push(
      `the app-token step uses ${JSON.stringify(uses(step))}, not actions/create-github-app-token.`,
    );
  }
  if (value(step, "app-id") === undefined && value(step, "client-id") === undefined) {
    errors.push("the app-token step passes no app-id (or client-id).");
  }
  if (value(step, "private-key") === undefined) {
    errors.push("the app-token step passes no private-key.");
  }
  if (tokenAt > releaseAt) {
    errors.push("the app-token step runs after release-please.");
  }
}

const releaseToken = value(steps[releaseAt], "token");
if (releaseToken !== APP_TOKEN) {
  errors.push(
    `the release-please step passes token ${releaseToken === undefined ? "(none: the default GITHUB_TOKEN)" : JSON.stringify(releaseToken)}; it must pass ${APP_TOKEN}. GITHUB_TOKEN cannot open the release PR here, and its tags start no workflow.`,
  );
}

for (const step of steps.filter((s) => uses(s).startsWith("actions/checkout@"))) {
  const token = value(step, "token");
  if (token !== APP_TOKEN) {
    errors.push(
      `an actions/checkout step passes token ${token === undefined ? "(none)" : JSON.stringify(token)}; the push to production needs ${APP_TOKEN}.`,
    );
  }
}

for (const why of errors) console.error(`::error file=${file}::release-please: ${why}`);
if (errors.length > 0) process.exit(1);
console.log(
  `check-release-please: ok — ${steps.length} steps; release-please and checkout use the App token from step ${tokenAt + 1}.`,
);
