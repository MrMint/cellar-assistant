import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import type { Package } from "./code-map.ts";
import {
  BOARDS_OUT,
  type BoardsInputs,
  baseRef,
  biomeCmds,
  boardsCmds,
  boardsStep,
  cell,
  changedFiles,
  checkPathOf,
  commandStep,
  failedTests,
  fmtCmds,
  harnessCli,
  lintTypesCmds,
  logPathOf,
  NEXT_ENV_HINT,
  namedFailures,
  ownsStep,
  parseArgs,
  parseCheck,
  porcelainState,
  render,
  resolveImport,
  secretHits,
  secretsStep,
  show,
  testCmds,
  typecheckCmds,
  typecheckHint,
  uncommittedImports,
  uncommittedImportsStep,
} from "./pre-pr-check.ts";

const packages: Package[] = [
  { name: "@cellar-assistant/client", dir: "services/client", exports: {} },
  { name: "@cellar-assistant/db", dir: "packages/db", exports: {} },
];

describe("arguments and base", () => {
  it("reads --brief and --base and refuses the rest", () => {
    assert.deepEqual(parseArgs(["--brief", "b.md", "--base", "origin/x"]), {
      brief: "b.md",
      base: "origin/x",
      help: false,
    });
    assert.match(String(parseArgs(["--brief"])), /needs a value/);
    assert.match(String(parseArgs(["x"])), /unknown argument/);
    assert.equal((parseArgs(["--help"]) as { help: boolean }).help, true);
  });
  it("takes the flag, then changed-since, then origin/main", () => {
    assert.equal(baseRef("a", "b\n"), "a");
    assert.equal(baseRef(null, "origin/claude/r1\n"), "origin/claude/r1");
    assert.equal(baseRef(null, "\n"), "origin/main");
    assert.equal(baseRef(null, null), "origin/main");
  });
  it("finds and reads the check file", () => {
    assert.equal(checkPathOf("/b/briefs/s1.md"), "/b/briefs/s1.check.json");
    assert.deepEqual(
      parseCheck('{"tests":["a.test.ts"],"owns":["tools/"],"map":[]}'),
      { tests: ["a.test.ts"], owns: ["tools/"] },
    );
  });
});

describe("changedFiles", () => {
  it("joins the branch diff with the working tree, renames to their new name", () => {
    const porcelain = [
      " M tools/a.ts",
      "?? tools/new.ts",
      "R  old.ts -> packages/db/src/new.ts",
      "",
    ].join("\n");
    assert.deepEqual(changedFiles("tools/a.ts\nREADME.md\n", porcelain), [
      "README.md",
      "packages/db/src/new.ts",
      "tools/a.ts",
      "tools/new.ts",
    ]);
  });
});

describe("ownsStep", () => {
  it("skips without owns, passes when all are owned, lists strays", () => {
    assert.equal(
      ownsStep(["a"], null).summary,
      "skipped: no brief names `owns`",
    );
    assert.equal(ownsStep(["tools/a.ts", "tools"], ["tools/"]).ok, true);
    const s = ownsStep(
      ["tools/a.ts", "toolsx/b.ts", ".claude/x.md"],
      ["tools"],
    );
    assert.equal(s.ok, false);
    assert.deepEqual(s.tail, ["toolsx/b.ts", ".claude/x.md"]);
  });
});

describe("commands", () => {
  it("typechecks the changed packages and their dependents", () => {
    assert.equal(
      show(typecheckCmds("origin/main")[0]),
      "bunx turbo run typecheck --filter=...[origin/main]",
    );
  });
  it("typed-lints the same packages typecheck covers", () => {
    assert.equal(
      show(lintTypesCmds("origin/claude/bun15")[0]),
      "bunx turbo run lint:types --filter=...[origin/claude/bun15]",
    );
  });
  it("bun fmt checks every changed file that still exists, any extension", () => {
    const cmds = fmtCmds(
      ["a.ts", "b.md", "gone.ts", ".gitignore"],
      (f) => f !== "gone.ts",
    );
    assert.equal(cmds.length, 1);
    assert.equal(
      show(cmds[0]),
      "bun fmt --no-script --check --no-error-on-unmatched-pattern -u a.ts b.md .gitignore",
    );
  });
  it("bun fmt runs nothing when no changed file exists, never the whole repo", () => {
    assert.deepEqual(
      fmtCmds([], () => true),
      [],
    );
    assert.deepEqual(
      fmtCmds(["gone.ts"], () => false),
      [],
    );
  });
  it("biome checks the files it covers that still exist", () => {
    const cmds = biomeCmds(
      ["a.ts", "b.md", "gone.ts", "c.json"],
      (f) => f !== "gone.ts",
    );
    assert.deepEqual(cmds[0].args, [
      "biome",
      "check",
      "--no-errors-on-unmatched",
      "a.ts",
      "c.json",
    ]);
    assert.deepEqual(
      biomeCmds(["a.md"], () => true),
      [],
    );
  });
  it("runs a .sh harness under bash, not node --test", () => {
    const cmds = testCmds(
      ["scripts/deploy/test/pull-deploy.sh", "tools/x.test.ts"],
      packages,
      "b",
      ["tools/x.ts"],
    );
    assert.deepEqual(cmds.map(show).slice(0, 2), [
      "node --test tools/x.test.ts",
      "bash scripts/deploy/test/pull-deploy.sh",
    ]);
  });
  it("runs brief tests in their packages, tools under node --test, then turbo", () => {
    const cmds = testCmds(
      [
        "services/client/src/a.test.ts",
        "packages/db/src/b.test.ts",
        "packages/db/src/c.test.ts",
        "tools/x.test.ts",
      ],
      packages,
      "origin/main",
      ["tools/x.ts"],
    );
    assert.deepEqual(cmds.map(show), [
      "(services/client) bun run test src/a.test.ts",
      "(packages/db) bun run test src/b.test.ts src/c.test.ts",
      "node --test tools/x.test.ts",
      "bunx turbo run test --filter=...[origin/main] --filter=!@cellar-assistant/e2e",
    ]);
    assert.deepEqual(testCmds([], packages, "b", ["tools/a.ts"]).map(show), [
      "node --test tools/*.test.ts",
      "bunx turbo run test --filter=...[b] --filter=!@cellar-assistant/e2e",
    ]);
  });
});

describe("commandStep", () => {
  const cmds = typecheckCmds("b");
  it("passes when every command exits 0, and skips with none", () => {
    assert.equal(
      commandStep("t", cmds, [{ status: 0, output: "" }], "x").ok,
      true,
    );
    assert.equal(commandStep("t", [], [], "none").summary, "skipped: none");
  });
  it("fails with the failing command and its output's tail", () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const s = commandStep("t", cmds, [{ status: 2, output }], "x");
    assert.equal(s.ok, false);
    assert.match(s.summary, /exited 2/);
    assert.equal(s.tail.length, 20);
    assert.equal(s.tail[19], "line 29");
  });
});

describe("a failed run names its tests", () => {
  const output = [
    "@cellar-assistant/actors:test:  \u001b[31mFAIL\u001b[39m  src/lib/a.test.ts > outer > slow one",
    "@cellar-assistant/client:test: src/lib/b.test.tsx:",
    "@cellar-assistant/actors:test: TestTimeoutError: Test timed out in 5000ms.",
    "@cellar-assistant/client:test: (fail) outer > bad one [12.00ms]",
    "@cellar-assistant/board-harness:test: ✖ failing tests:",
    "@cellar-assistant/board-harness:test: test at src/c.test.ts:3:27",
    "@cellar-assistant/board-harness:test: ✖ inner bad (0.58ms)",
    "@cellar-assistant/actors:test:  FAIL  src/lib/a.test.ts > outer > slow one",
    "@cellar-assistant/client:test:  1 fail",
  ].join("\n");
  const names = [
    "[@cellar-assistant/actors] src/lib/a.test.ts > outer > slow one",
    "[@cellar-assistant/client] src/lib/b.test.tsx > outer > bad one",
    "[@cellar-assistant/board-harness] src/c.test.ts > inner bad",
  ];
  it("reads vitest's, bun's and node's failures through turbo's prefix, once each", () => {
    assert.deepEqual(failedTests(output), names);
  });
  it("reads them without turbo, and a green run names none", () => {
    assert.deepEqual(failedTests("a.test.ts:\n(fail) x > y\n"), [
      "a.test.ts > x > y",
    ]);
    assert.deepEqual(failedTests("✔ fine (1ms)\n 3 pass\n 0 fail\n"), []);
  });
  it("puts the names above the tail, and says so when there are none", () => {
    const step = { name: "tests", ok: false, summary: "s", tail: ["last"] };
    const { tail } = namedFailures(step, output);
    assert.equal(tail[0], "3 failing test(s):");
    assert.equal(tail[1], `  ${names[0]}`);
    assert.equal(tail.at(-1), "last");
    assert.match(namedFailures(step, "boom").tail[0] ?? "", /No failing test/);
    assert.deepEqual(namedFailures({ ...step, ok: true }, output), {
      ...step,
      ok: true,
    });
  });
  it("keeps each step's log beside the summary", () => {
    assert.equal(logPathOf("lint:types"), ".review/pre-pr-lint-types.log");
  });
});

describe("secrets", () => {
  // Built from pieces so this file does not trip the scan itself.
  const key = ["-----BEGIN", "RSA PRIVATE", "KEY-----"].join(" ");
  const gh = `ghp_${"a1".repeat(18)}`;
  const aws = `AKIA${"ABCDEFGHIJKLMNOP"}`;
  it("refuses env and key files but not templates", () => {
    assert.equal(secretHits("infra/.env", null).length, 1);
    assert.equal(secretHits(".env.local", null).length, 1);
    assert.equal(secretHits("certs/a.pem", null).length, 1);
    assert.deepEqual(secretHits("infra/.env.example", null), []);
    assert.deepEqual(secretHits("infra/.env.prod.example", null), []);
  });
  it("finds keys and tokens with their line", () => {
    assert.deepEqual(secretHits("a.ts", `x\n${key}\n`), [
      "a.ts:2: looks like a private key",
    ]);
    assert.deepEqual(secretHits("b.ts", `t = "${gh}"`), [
      "b.ts:1: looks like a GitHub token",
    ]);
    assert.deepEqual(secretHits("c.ts", aws), [
      "c.ts:1: looks like a AWS access key id",
    ]);
    assert.deepEqual(secretHits("d.ts", "const sk = 'sk-short'; // AKIA"), []);
  });
  it("passes with no hits and fails with them", () => {
    assert.equal(secretsStep([], 3).ok, true);
    assert.equal(secretsStep(["x"], 3).ok, false);
  });
});

describe("render", () => {
  it("summarises the steps and shows failing tails", () => {
    const text = render(
      [
        { name: "owns", ok: true, summary: "all owned", tail: [] },
        { name: "biome", ok: false, summary: "a | b", tail: ["err"] },
      ],
      "origin/main",
      "b.md",
    );
    assert.match(
      text,
      /Base `origin\/main`, brief `b\.md`: \*\*1 step\(s\) fail\*\*/,
    );
    assert.match(text, /\| biome \| FAIL \| a \\\| b \|/);
    assert.match(text, /### biome\n\n```\nerr\n```/);
  });
});

describe("typecheckHint", () => {
  const failed = {
    name: "typecheck",
    ok: false,
    summary: "x",
    tail: ["TS2307"],
  };
  it("adds the typegen line only to a failure with no next-env.d.ts", () => {
    assert.deepEqual(typecheckHint(failed, false).tail, [
      "TS2307",
      NEXT_ENV_HINT,
    ]);
    assert.deepEqual(typecheckHint(failed, true), failed);
    const passed = { ...failed, ok: true, tail: [] };
    assert.deepEqual(typecheckHint(passed, false), passed);
  });
});

describe("cell", () => {
  it("escapes backslashes before pipes, and folds newlines", () => {
    assert.equal(cell("a|b"), "a\\|b");
    assert.equal(cell("C:\\x|y"), "C:\\\\x\\|y");
    assert.equal(cell("one\ntwo"), "one two");
  });
});

describe("boards step", () => {
  it("reads --boards-report and a check's boards", () => {
    assert.deepEqual(parseArgs(["--boards-report", "r.json"]), {
      brief: null,
      base: null,
      help: false,
      boardsReport: "r.json",
    });
    assert.deepEqual(
      parseCheck(
        '{"tests":[],"owns":[],"boards":"docs/design/boards/manifest.json"}',
      ),
      { tests: [], owns: [], boards: "docs/design/boards/manifest.json" },
    );
  });
  it("finds a CLI by its bin entry, else its source", () => {
    const pkg = JSON.stringify({
      bin: { "cast-check": "./src/cast-check.ts" },
    });
    assert.equal(
      harnessCli(pkg, "cast-check"),
      "packages/board-harness/src/cast-check.ts",
    );
    assert.equal(
      harnessCli(pkg, "outline-gate"),
      "packages/board-harness/src/outline-gate.ts",
    );
    assert.equal(
      harnessCli(null, "outline-gate"),
      "packages/board-harness/src/outline-gate.ts",
    );
    const moved = JSON.stringify({ bin: { "outline-gate": "bin/og.ts" } });
    assert.equal(
      harnessCli(moved, "outline-gate"),
      "packages/board-harness/bin/og.ts",
    );
  });
  const ok = { status: 0, output: "" };
  const inputs = (over: Partial<BoardsInputs>): BoardsInputs => ({
    report: { steps: [{ label: 'A "s"', pair: "p.png" }], unreachable: [] },
    reportPath: ".review/boards/report.json",
    cmds: boardsCmds("m.json", "r.json", (n) => n),
    outcomes: [ok, ok],
    cast: { rows: [] },
    outline: { steps: [{ label: 'A "s"', findings: [] }] },
    ...over,
  });
  it("is skipped, and says so, when the brief names no boards", () => {
    const s = boardsStep(null, null);
    assert.equal(s.ok, true);
    assert.match(s.summary, /skipped: the brief names no `@boards`/);
  });
  it("fails with no report: it never shoots", () => {
    const s = boardsStep("m.json", inputs({ report: null }));
    assert.equal(s.ok, false);
    assert.match(s.summary, /no board report at/);
  });
  it("passes a paired run with advisory figures, quoting no value", () => {
    const s = boardsStep(
      "m.json",
      inputs({
        cast: {
          rows: [
            { board: "A", step: "s", kind: "figure", value: "SECRETVALUE" },
          ],
        },
      }),
    );
    assert.equal(s.ok, true);
    assert.match(s.summary, /1 of 1 steps paired/);
    assert.match(s.summary, /cast: 1 figure \(figures and names advisory\)/);
    assert.doesNotMatch(JSON.stringify(s), /SECRETVALUE/);
  });
  it("fails on an unpaired step, a failing cast row and an open outline finding", () => {
    const s = boardsStep(
      "m.json",
      inputs({
        report: {
          steps: [
            { label: 'A "s"', pair: "p.png" },
            { label: 'A "t"', pair: null },
          ],
          unreachable: [{ label: 'B "u"', reason: "no route" }],
        },
        cast: {
          rows: [
            { board: "A", step: "s", kind: "retired", value: "PRIVATE" },
            { board: "A", step: "t", kind: "no-fixture", value: "" },
          ],
        },
        outline: {
          steps: [
            {
              label: 'A "s"',
              findings: [
                { kind: "missing", role: "heading", name: "Cellars" },
                {
                  kind: "out of order",
                  role: "button",
                  name: "Add",
                  explained: "moved",
                },
              ],
            },
          ],
        },
      }),
    );
    assert.equal(s.ok, false);
    assert.deepEqual(s.tail, [
      '- A "t": no pair written (see .review/boards/report.json)',
      '- B "u": unreachable, no route',
      '- A "s": cast retired',
      '- A "t": cast no-fixture',
      '- A "s": heading "Cellars" missing on the route',
    ]);
    assert.match(s.summary, /outline: 1 missing, 0 out of order, 1 explained/);
    assert.doesNotMatch(JSON.stringify(s), /PRIVATE/);
  });
  it("does not count a board-only step as unpaired (C-3, FR-2)", () => {
    const s = boardsStep(
      "m.json",
      inputs({
        report: {
          steps: [
            { label: 'A "s"', pair: "p.png", route: "/x" },
            { label: 'A "b"', pair: null, route: null },
            { label: 'A "c"', pair: null },
          ],
          boardOnly: ['A "b"', 'A "c"'],
          unreachable: [],
        },
      }),
    );
    assert.equal(s.ok, true, s.tail.join("\n"));
    assert.match(s.summary, /1 of 1 steps paired, 2 board only/);
  });
  it("says when no retired list was read, and passes (C-7, FR-3)", () => {
    const none = boardsStep(
      "m.json",
      inputs({ cast: { rows: [], lists: { retired: null, exempt: null } } }),
    );
    assert.equal(none.ok, true);
    assert.match(
      none.summary,
      /no retired list read \(set CELLAR_PRIVATE_DENYLIST\)/,
    );
    const read = boardsStep(
      "m.json",
      inputs({
        cast: { rows: [], lists: { retired: "/p/cast-retired.txt" } },
      }),
    );
    assert.doesNotMatch(read.summary, /no retired list/);
    assert.doesNotMatch(read.summary, /\/p\//);
  });
  it("fails when a check exits 2 or writes nothing", () => {
    const s = boardsStep(
      "m.json",
      inputs({
        outcomes: [ok, { status: 2, output: "usage: ..." }],
        outline: null,
      }),
    );
    assert.equal(s.ok, false);
    assert.match(s.summary, /outline-gate r\.json/);
    assert.deepEqual(s.tail, ["usage: ..."]);
  });
  it("runs both harness CLIs over a small MC-shot-out tree", () => {
    const root = resolve(import.meta.dirname, "..");
    const dir = mkdtempSync(join(tmpdir(), "pre-pr-boards-"));
    const out = join(dir, ".review", "boards");
    for (const d of ["frames", "routes", "pairs"])
      mkdirSync(join(out, d), { recursive: true });
    const f = (p: string, t: string) => {
      writeFileSync(join(out, p), t);
      return join(out, p);
    };
    const manifest = join(dir, "manifest.json");
    writeFileSync(manifest, JSON.stringify({ steps: [] }));
    // The private list lives outside the repo, beside the denylist (L18), never beside the manifest.
    const priv = mkdtempSync(join(tmpdir(), "pre-pr-private-"));
    writeFileSync(join(priv, "cast-retired.txt"), "Brontel\n");
    const report = {
      manifest,
      steps: [
        {
          label: 'Cellar-List "Full"',
          fixture: "tiny",
          pair: f("pairs/Cellar-List.full.png", ""),
          outline: {
            board: f(
              "frames/Cellar-List.full.outline.json",
              JSON.stringify([
                { role: "heading", name: "Zqxv nonsense heading" },
              ]),
            ),
            route: f("routes/Cellar-List.full.outline.json", "[]"),
          },
          text: {
            board: f("frames/Cellar-List.full.text.txt", "Brontel 7"),
            route: f("routes/Cellar-List.full.text.txt", ""),
          },
        },
      ],
      unreachable: [],
    };
    const reportPath = f("report.json", JSON.stringify(report));
    const cmds = boardsCmds(manifest, reportPath, (n) =>
      join(root, "packages", "board-harness", "src", `${n}.ts`),
    );
    const outcomes = cmds.map((c) => {
      const r = spawnSync(process.execPath, c.args, {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          CELLAR_PRIVATE_DENYLIST: join(priv, "deny.txt"),
        },
      });
      return { status: r.status, output: `${r.stdout}${r.stderr}` };
    });
    const read = (p: string) =>
      JSON.parse(readFileSync(join(dir, BOARDS_OUT, p), "utf8"));
    const s = boardsStep(manifest, {
      report,
      reportPath,
      cmds,
      outcomes,
      cast: read("cast.json"),
      outline: read("outline.json"),
    });
    assert.equal(s.ok, false, s.summary);
    assert.deepEqual(s.tail, ['- Cellar-List "Full": cast retired']);
    assert.match(s.summary, /1 of 1 steps paired · outline: 0 missing/);
    assert.match(s.summary, /cast: 1 retired, 1 figure/);
    assert.doesNotMatch(s.summary, /no retired list read/);
  });
});

describe("uncommitted imports", () => {
  // A worktree as `git status --porcelain` and the disk would show it: `tools/a.ts` and
  // `services/client/src/app/page.tsx` are committed on the branch; the rest varies per case.
  const files: Record<string, string> = {
    "tools/a.ts":
      'import { b } from "./b.ts";\nimport type { C } from "./c";\n',
    "tools/b.ts": "export const b = 1;\n",
    "tools/c.ts": "export type C = 1;\n",
    "tools/scratch.ts": "export {};\n",
    "services/client/src/app/page.tsx":
      'import { seed } from "@/lib/seed";\nimport { x } from "react";\n',
    "services/client/src/lib/seed/index.ts": "export const seed = 1;\n",
  };
  const read = (f: string) => files[f] ?? null;
  const exists = (f: string) => f in files;
  const diff = "tools/a.ts\nservices/client/src/app/page.tsx\n";
  const step = (porcelain: string) =>
    uncommittedImportsStep(uncommittedImports(diff, porcelain, read, exists));

  it("fails when a committed file imports an untracked one", () => {
    const s = step("?? tools/b.ts\n");
    assert.equal(s.ok, false);
    assert.equal(s.name, "uncommitted imports");
    assert.deepEqual(s.tail, ["tools/a.ts -> tools/b.ts"]);
  });
  it("fails when a committed file imports a modified, uncommitted one", () => {
    const s = step(" M services/client/src/lib/seed/index.ts\n");
    assert.equal(s.ok, false);
    assert.deepEqual(s.tail, [
      "services/client/src/app/page.tsx -> services/client/src/lib/seed/index.ts",
    ]);
  });
  it("counts a type-only import", () => {
    assert.deepEqual(step("?? tools/c.ts\n").tail, [
      "tools/a.ts -> tools/c.ts",
    ]);
  });
  it("passes an untracked file nothing committed imports", () => {
    const s = step("?? tools/scratch.ts\n?? PROGRESS.md\n");
    assert.equal(s.ok, true, s.tail.join("\n"));
    assert.match(s.summary, /^2 committed or staged file\(s\)/);
  });
  it("reads a staged file as an importer and a staged-only file as committed", () => {
    // scratch.ts is staged and imports b.ts, which is untracked; c.ts is staged in full.
    const r = uncommittedImports(
      "",
      "A  tools/scratch.ts\n?? tools/b.ts\nA  tools/c.ts\n",
      (f) => (f === "tools/scratch.ts" ? 'import "./b.js";\n' : read(f)),
      exists,
    );
    assert.deepEqual(r.pairs, ["tools/scratch.ts -> tools/b.ts"]);
  });
  it("splits porcelain into staged and dirty paths", () => {
    const { staged, dirty } = porcelainState(
      "M  a.ts\nMM b.ts\n M c.ts\n?? d.ts\nR  e.ts -> f.ts\nD  g.ts\n D h.ts\n",
    );
    assert.deepEqual(staged, ["a.ts", "b.ts", "f.ts"]);
    assert.deepEqual([...dirty].sort(), ["b.ts", "c.ts", "d.ts", "h.ts"]);
  });
  it("resolves relative, @/ and package specifiers, and leaves third-party ones", () => {
    const pkgs = [
      {
        name: "@cellar-assistant/db",
        dir: "packages/db",
        exports: { ".": "packages/db/src/index.ts" },
      },
    ];
    const on =
      (...fs: string[]) =>
      (f: string) =>
        fs.includes(f);
    assert.equal(
      resolveImport("tools/a.ts", "./b.js", on("tools/b.ts")),
      "tools/b.ts",
    );
    assert.equal(
      resolveImport("tools/x/a.ts", "../data", on("tools/data.json")),
      "tools/data.json",
    );
    assert.equal(
      resolveImport(
        "x.ts",
        "@/lib/seed",
        on("services/client/src/lib/seed/index.ts"),
      ),
      "services/client/src/lib/seed/index.ts",
    );
    assert.equal(
      resolveImport(
        "x.ts",
        "@cellar-assistant/db",
        on("packages/db/src/index.ts"),
        pkgs,
      ),
      "packages/db/src/index.ts",
    );
    assert.equal(
      resolveImport("x.ts", "react", () => true),
      null,
    );
    assert.equal(
      resolveImport("x.ts", "../outside", () => true),
      null,
    );
  });
  it("catches an untracked import in a real git repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "pre-pr-imports-"));
    const g = (...a: string[]) =>
      spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: dir,
        encoding: "utf8",
      }).stdout;
    g("init", "-q", "-b", "main");
    g("commit", "-q", "--allow-empty", "-m", "base");
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "a.ts"), 'import { seed } from "./seed";\n');
    g("add", "src/a.ts");
    g("commit", "-q", "-m", "a");
    writeFileSync(join(dir, "src", "seed.ts"), "export const seed = 1;\n");
    writeFileSync(join(dir, "PROGRESS.md"), "notes\n");
    const r = uncommittedImports(
      g("diff", "--name-only", "HEAD~1...HEAD"),
      g("status", "--porcelain", "--untracked-files=all"),
      (f) => readFileSync(join(dir, f), "utf8"),
      (f) => existsSync(join(dir, f)),
    );
    assert.deepEqual(r.pairs, ["src/a.ts -> src/seed.ts"]);
    g("add", "src/seed.ts");
    g("commit", "-q", "-m", "seed");
    const after = uncommittedImports(
      g("diff", "--name-only", "HEAD~2...HEAD"),
      g("status", "--porcelain", "--untracked-files=all"),
      (f) => readFileSync(join(dir, f), "utf8"),
      (f) => existsSync(join(dir, f)),
    );
    assert.deepEqual(after.pairs, []);
  });
});
