import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  castRows,
  coverageRows,
  driftOf,
  exempted,
  figuresOf,
  namesOf,
  parseExempt,
  parseRetired,
  privateFile,
  type ReportStep,
  splitLabel,
  statesOfBoard,
  stepsOfReport,
  unreadNote,
} from "./cast-check.ts";

const CLI = fileURLToPath(new URL("./cast-check.ts", import.meta.url));

// Invented names only (ruling L1): nothing here comes from the owner's boards.
const step = (over: Partial<ReportStep>): ReportStep => ({
  board: "Cellar-List",
  step: "Full",
  label: 'Cellar-List "Full"',
  fixture: "tiny",
  boardText: "",
  routeText: "",
  ...over,
});

describe("figures and names", () => {
  it("reads times, dates, money and numbers with units", () => {
    const keys = figuresOf(
      "At 08:30 on 3 Aug, $1,200 for 750 ml at 13.5% and 4 bottles",
    ).map((f) => f.key);
    assert.deepEqual(keys, ["8:30", "3 Aug", "$1200", "750 ml", "13.5 %", "4"]);
  });
  it("reads capitalised words, not abbreviations or calendar words", () => {
    assert.deepEqual(namesOf("Quillon's Reserve, ABV on Monday in Zarvo"), [
      "Quillon",
      "Reserve",
      "Zarvo",
    ]);
  });
  it("splits a label into board and step", () => {
    assert.deepEqual(splitLabel('Shell-Me-desktop "Me loading"'), {
      board: "Shell-Me-desktop",
      step: "Me loading",
    });
  });
});

describe("castRows", () => {
  it("reads no board-only step: route null, or listed in boardOnly", () => {
    const steps = stepsOfReport(
      {
        boardOnly: ['B "Listed"'],
        steps: [
          { label: 'B "Routed"', route: "/x", fixture: "tiny" },
          { label: 'B "Null"', route: null, fixture: "tiny" },
          { label: 'B "Listed"', fixture: "tiny" },
        ],
      },
      () => "text",
    );
    assert.deepEqual(
      steps.map((s) => s.step),
      ["Routed"],
    );
  });
  it("lists a figure or name no route of the fixture shows, reading the fixture's routes together", () => {
    const rows = castRows(
      [
        step({
          boardText: "Quillon 2019 · 3 bottles · Zarvo",
          routeText: "Quillon 3 bottles",
        }),
        step({
          step: "Sheet",
          label: 'Cellar-List "Sheet"',
          boardText: "",
          routeText: "Vintage 2019",
        }),
      ],
      new Set(),
    );
    assert.deepEqual(
      rows.map((r) => [r.kind, r.value]),
      [["name", "Zarvo"]],
    );
  });
  it("skips names the lexicon holds, and flags figures as rows", () => {
    const rows = castRows(
      [step({ boardText: "Cellars 42", routeText: "" })],
      new Set(["cellars"]),
    );
    assert.deepEqual(
      rows.map((r) => [r.kind, r.value]),
      [["figure", "42"]],
    );
  });
  it("fails a step with no fixture, no text, or a retired name", () => {
    const rows = castRows(
      [
        step({ fixture: null }),
        step({ step: "Gone", boardText: null }),
        step({
          step: "Old",
          boardText: "Owned by Brontel",
          routeText: "Owned by",
        }),
      ],
      new Set(),
      ["Brontel"],
    );
    assert.deepEqual(
      rows.map((r) => [r.step, r.kind]),
      [
        ["Full", "no-fixture"],
        ["Gone", "no-text"],
        ["Old", "retired"],
      ],
    );
  });
});

describe("exempt, retired and drift", () => {
  it("parses four-field exempt lines and refuses one with no reason", () => {
    const { entries, refused } = parseExempt(
      "# comment\nCellar-List | * | Zarvo | a region not built yet\nCellar-List | Full | 42 |\n",
    );
    assert.equal(entries.length, 1);
    assert.match(refused[0] ?? "", /^line 3: needs/);
    const row = {
      board: "Cellar-List",
      step: "Sheet",
      kind: "name" as const,
      value: "Zarvo",
      detail: "",
    };
    assert.equal(exempted(row, entries), true);
    assert.equal(exempted({ ...row, board: "Other" }, entries), false);
  });
  it("reads retired names one per line", () => {
    assert.deepEqual(parseRetired("# old cast\nBrontel\n\nBrontel\nVesk\n"), [
      "Brontel",
      "Vesk",
    ]);
  });
  it("lists rows the baseline did not have", () => {
    const a = {
      board: "B",
      step: "s",
      kind: "figure" as const,
      value: "4",
      detail: "",
    };
    const b = { ...a, value: "5" };
    assert.deepEqual(driftOf([a, b], [a]), [b]);
  });
  it("finds private lists from the flag or the denylist's dir, never beside the manifest", () => {
    assert.equal(
      privateFile("cast-retired.txt", "/x/r.txt", "/p/deny.txt"),
      "/x/r.txt",
    );
    assert.equal(
      privateFile("cast-retired.txt", undefined, "/p/deny.txt"),
      "/p/cast-retired.txt",
    );
    assert.equal(privateFile("cast-exempt.txt", undefined, undefined), null);
  });
  it("names the lists it did not read in one line", () => {
    assert.equal(unreadNote({ retired: "/p/r.txt", exempt: "/p/e.txt" }), null);
    assert.match(
      unreadNote({ retired: null, exempt: "/p/e.txt" }) ?? "",
      /no cast-retired\.txt read .*checked without it$/,
    );
    assert.match(
      unreadNote({ retired: null, exempt: null }) ?? "",
      /no cast-retired\.txt or cast-exempt\.txt read/,
    );
  });
});

const board = (props: unknown, body = "") =>
  `<html><body>${body}<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props).replace(/'/g, "&#39;")}'></script></body></html>`;

describe("coverage", () => {
  it("reads states from start, or the entry's prop", () => {
    const text = board({
      start: { editor: "enum", options: ["Empty", "Full"] },
      mode: { editor: "enum", options: ["A", "B"] },
    });
    assert.deepEqual(statesOfBoard(text), ["Empty", "Full"]);
    assert.deepEqual(statesOfBoard(text, { prop: "mode" }), ["A", "B"]);
  });
  it("lists unmapped states and retired names outside state names", () => {
    const boards = [
      {
        file: "areas/Cellar-List.dc.html",
        text: board(
          {
            start: {
              editor: "enum",
              options: ["Empty", "Brontel's shelf", "Full"],
            },
          },
          "<p>Vesk</p>",
        ),
      },
    ];
    const rows = coverageRows(
      boards,
      [
        { board: "Cellar-List", step: "Empty", fixture: "tiny" },
        { board: "Cellar-List", step: "Full", fixture: null },
      ],
      ["Brontel", "Vesk"],
    );
    assert.deepEqual(
      rows.map((r) => [r.kind, r.step, r.value, r.detail]),
      [
        ["retired", "*", "Vesk", "the board's source still says it"],
        ["unmapped", "Brontel's shelf", "", "no manifest step"],
        ["unmapped", "Full", "", "its manifest step names no fixture"],
      ],
    );
  });
});

/** A small MC-shot-out tree: frames/ and routes/ text files and a report.json naming them. */
function shotTree(
  steps: {
    code: string;
    step: string;
    fixture: string | null;
    board: string | null;
    route: string | null;
    boardOnly?: true;
  }[],
) {
  const dir = mkdtempSync(join(tmpdir(), "cast-check-"));
  const out = join(dir, ".review", "boards");
  mkdirSync(join(out, "frames"), { recursive: true });
  mkdirSync(join(out, "routes"), { recursive: true });
  const write = (p: string, t: string | null) => {
    if (t === null) return null;
    writeFileSync(p, t);
    return p;
  };
  const manifest = join(dir, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ steps: [] }));
  const report = {
    manifest,
    steps: steps.map((s) => {
      const slug = s.step.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return {
        label: `${s.code} "${s.step}"`,
        route: s.boardOnly ? null : "/cellars",
        viewport: "phone",
        fixture: s.fixture,
        pair: join(out, "pairs", `${s.code}.${slug}.png`),
        outline: { board: null, route: null },
        text: {
          board: write(
            join(out, "frames", `${s.code}.${slug}.text.txt`),
            s.board,
          ),
          route: write(
            join(out, "routes", `${s.code}.${slug}.text.txt`),
            s.route,
          ),
        },
        shots: [],
      };
    }),
    unreachable: [],
    boardOnly: steps
      .filter((s) => s.boardOnly)
      .map((s) => `${s.code} "${s.step}"`),
  };
  writeFileSync(join(out, "report.json"), JSON.stringify(report));
  return { dir, out, report: join(out, "report.json") };
}

const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, CELLAR_PRIVATE_DENYLIST: "", ...env },
  });

describe("cast-check CLI", () => {
  it("passes with figures listed, and writes cast.json", () => {
    const t = shotTree([
      {
        code: "Cellar-List",
        step: "Full",
        fixture: "tiny",
        board: "Zarvo 7",
        route: "Zarvo",
      },
    ]);
    const src = mkdtempSync(join(tmpdir(), "cast-src-"));
    const r = run([t.report, "--src", src]);
    assert.equal(r.status, 0, r.stderr);
    const cast = JSON.parse(readFileSync(join(t.out, "cast.json"), "utf8"));
    assert.deepEqual(
      cast.rows.map((x: { kind: string }) => x.kind),
      ["figure"],
    );
  });
  it("fails on a missing fixture and a retired name from the denylist's dir, honours exemptions", () => {
    const t = shotTree([
      {
        code: "Cellar-List",
        step: "Full",
        fixture: null,
        board: "",
        route: "",
      },
      {
        code: "Cellar-List",
        step: "Old",
        fixture: "tiny",
        board: "Brontel Quorra",
        route: "",
      },
    ]);
    const priv = mkdtempSync(join(tmpdir(), "cast-private-"));
    writeFileSync(join(priv, "cast-retired.txt"), "Brontel\n");
    writeFileSync(
      join(priv, "cast-exempt.txt"),
      "Cellar-List | Old | Quorra | drawn ahead of the seed\n",
    );
    const src = mkdtempSync(join(tmpdir(), "cast-src-"));
    const r = run([t.report, "--src", src], {
      CELLAR_PRIVATE_DENYLIST: join(priv, "deny.txt"),
    });
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stdout, /no cast-retired/);
    const cast = JSON.parse(readFileSync(join(t.out, "cast.json"), "utf8"));
    assert.deepEqual(
      cast.rows.map((x: { kind: string }) => x.kind),
      ["no-fixture", "retired"],
    );
  });
  it("never reads private lists beside the manifest, and says so (C-7)", () => {
    const t = shotTree([
      {
        code: "Cellar-List",
        step: "Old",
        fixture: "tiny",
        board: "Brontel",
        route: "Brontel",
      },
    ]);
    // Beside the manifest is inside the repo (docs/design/boards/): never a private list's home.
    writeFileSync(join(t.dir, "cast-retired.txt"), "Brontel\n");
    const src = mkdtempSync(join(tmpdir(), "cast-src-"));
    const r = run([t.report, "--src", src]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(
      r.stdout,
      /no cast-retired\.txt or cast-exempt\.txt read .*CELLAR_PRIVATE_DENYLIST/,
    );
    const cast = JSON.parse(readFileSync(join(t.out, "cast.json"), "utf8"));
    assert.deepEqual(cast.lists, { retired: null, exempt: null });
  });
  it("writes no row for a board-only step (C-3, FR-2)", () => {
    const t = shotTree([
      {
        code: "Cellar-List",
        step: "Full",
        fixture: "tiny",
        board: "Zarvo",
        route: "Zarvo",
      },
      {
        code: "Cellar-List",
        step: "Sketch",
        fixture: "tiny",
        board: "Quorra 9",
        route: null,
        boardOnly: true,
      },
    ]);
    const src = mkdtempSync(join(tmpdir(), "cast-src-"));
    const r = run([t.report, "--src", src]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /2 steps \(1 board only, not checked\), 0 rows/);
    const cast = JSON.parse(readFileSync(join(t.out, "cast.json"), "utf8"));
    assert.deepEqual(cast.rows, []);
  });
  it("prints drift against a baseline", () => {
    const t = shotTree([
      { code: "B", step: "S", fixture: "tiny", board: "Zarvo", route: "" },
    ]);
    const base = join(t.dir, "base.json");
    writeFileSync(base, JSON.stringify({ rows: [] }));
    const r = run([t.report, "--src", t.dir, "--baseline", base]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /1 drift rows/);
  });
  it("exits 2 on bad input", () => {
    assert.equal(run(["/nope.json"]).status, 2);
  });
  it("runs coverage over a boards dir, recursively", () => {
    const dir = mkdtempSync(join(tmpdir(), "cast-boards-"));
    mkdirSync(join(dir, "areas"));
    writeFileSync(
      join(dir, "areas", "Cellar-List.dc.html"),
      board({ start: { editor: "enum", options: ["Empty", "Full"] } }),
    );
    const manifest = join(dir, "manifest.json");
    writeFileSync(
      manifest,
      JSON.stringify({
        steps: [{ board: "Cellar-List", step: "Empty", fixture: "tiny" }],
      }),
    );
    const r = run(["coverage", dir, "--manifest", manifest]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /1 boards, 1 states unmapped, 0 retired names/);
  });
});
