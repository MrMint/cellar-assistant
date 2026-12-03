import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkOutlines,
  compareOutlines,
  fixedCopy,
  type OutlineItem,
  parseExplained,
} from "./outline-gate.ts";

const CLI = fileURLToPath(new URL("./outline-gate.ts", import.meta.url));

// The app's source, as the gate reads it: fixed copy is what it says verbatim.
const SRC = `<h1>Cellars</h1><Button>Add bottle</Button><nav aria-label="Tabs">{" "}</nav><Button>Don't drink</Button>`;
const isFixed = fixedCopy(SRC);

const item = (role: string, name: string): OutlineItem => ({ role, name });

describe("fixedCopy", () => {
  it("is copy the source says, with no digit, after normalising quotes", () => {
    assert.equal(isFixed("Add bottle"), true);
    assert.equal(isFixed("Don’t drink"), true);
    assert.equal(isFixed("3 bottles"), false);
    assert.equal(isFixed("Quillon Reserve"), false);
    assert.equal(isFixed(""), false);
  });
});

describe("compareOutlines", () => {
  const board = [
    item("navigation", "Tabs"),
    item("heading", "Cellars"),
    item("img", "glyph"),
    item("link", "Quillon Reserve"),
    item("button", "Add bottle"),
  ];
  it("matches fixed items by name and data items by role, ignoring img", () => {
    const r = compareOutlines(
      board,
      [
        item("navigation", "Tabs"),
        item("heading", "Cellars"),
        item("link", "Other wine"),
        item("button", "Add bottle"),
      ],
      isFixed,
    );
    assert.deepEqual(r.findings, []);
    assert.equal(r.compared, 4);
    assert.equal(r.matched, 4);
  });
  it("fails a fixed item the route lacks, and one it has out of order", () => {
    const r = compareOutlines(
      board,
      [
        item("button", "Add bottle"),
        item("heading", "Cellars"),
        item("link", "x"),
      ],
      isFixed,
    );
    assert.deepEqual(
      r.findings.map((f) => [f.kind, f.role, f.name]),
      [
        ["missing", "navigation", "Tabs"],
        ["out of order", "button", "Add bottle"],
      ],
    );
  });
  it("counts data the route lacks without failing it", () => {
    const r = compareOutlines(
      board,
      [
        item("navigation", "Tabs"),
        item("heading", "Cellars"),
        item("button", "Add bottle"),
      ],
      isFixed,
    );
    assert.deepEqual(r.findings, []);
    assert.equal(r.dataUnmatched, 1);
  });
  it("never trades a fixed control for data rows of the same role", () => {
    const r = compareOutlines(
      [item("button", "Quillon"), item("button", "Add bottle")],
      [item("button", "Add bottle"), item("button", "Zarvo")],
      isFixed,
    );
    assert.deepEqual(r.findings, []);
    assert.equal(r.dataUnmatched, 1);
  });
  it("an explanation excuses a row, by name or by role with *", () => {
    const r = compareOutlines(
      [item("navigation", "Tabs"), item("heading", "Cellars")],
      [],
      isFixed,
      [{ role: "navigation", name: "*", reason: "desktop uses a rail" }],
    );
    assert.equal(r.findings[0]?.explained, "desktop uses a rail");
    assert.equal(r.findings[1]?.explained, undefined);
  });
});

describe("checkOutlines", () => {
  it("fails on an unexplained finding and counts steps it could not compare", () => {
    const r = checkOutlines(
      [
        { label: 'A "s"', board: [item("heading", "Cellars")], route: [] },
        { label: 'B "s"', board: null, route: [] },
      ],
      isFixed,
    );
    assert.equal(r.failed, true);
    assert.deepEqual(r.notCompared, ['B "s"']);
    assert.match(
      r.summary,
      /1 of 2 steps compared, 1 fixed items missing, 0 out of order, 0 explained/,
    );
    assert.match(
      r.detail[0] ?? "",
      /A "s": heading "Cellars" \(board item 1\) missing on the route/,
    );
  });
  it("drops explanations with no reason", () => {
    assert.deepEqual(
      parseExplained(
        JSON.stringify([
          { role: "a", name: "b", reason: "" },
          { role: "a", name: "c", reason: "r" },
        ]),
      ),
      [{ role: "a", name: "c", reason: "r" }],
    );
  });
});

describe("outline-gate CLI", () => {
  it("reads a report's outlines and writes outline.json, failing on a missing fixed item", () => {
    const dir = mkdtempSync(join(tmpdir(), "outline-gate-"));
    const out = join(dir, "boards");
    mkdirSync(join(out, "frames"), { recursive: true });
    mkdirSync(join(out, "routes"), { recursive: true });
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "page.tsx"), SRC);
    writeFileSync(join(dir, "src", "page.test.tsx"), "<h2>Only in a test</h2>");
    const b = join(out, "frames", "Cellar-List.full.outline.json");
    const r = join(out, "routes", "Cellar-List.full.outline.json");
    writeFileSync(
      b,
      JSON.stringify([
        item("heading", "Cellars"),
        item("heading", "Only in a test"),
        item("button", "Add bottle"),
      ]),
    );
    writeFileSync(r, JSON.stringify([item("heading", "Cellars")]));
    const report = join(out, "report.json");
    writeFileSync(
      report,
      JSON.stringify({
        steps: [
          { label: 'Cellar-List "Full"', outline: { board: b, route: r } },
        ],
      }),
    );
    const explained = join(dir, "explained.json");
    const go = () =>
      spawnSync(
        process.execPath,
        [CLI, report, "--src", join(dir, "src"), "--explained", explained],
        { encoding: "utf8" },
      );
    writeFileSync(explained, "[]");
    const fail = go();
    assert.equal(fail.status, 1, fail.stderr);
    const json = JSON.parse(readFileSync(join(out, "outline.json"), "utf8"));
    assert.deepEqual(
      json.steps[0].findings.map((f: { name: string }) => f.name),
      ["Add bottle"],
    );
    writeFileSync(
      explained,
      JSON.stringify([
        { role: "button", name: "Add bottle", reason: "moved to the bar" },
      ]),
    );
    assert.equal(go().status, 0);
  });
  it("exits 2 on bad input", () => {
    assert.equal(spawnSync(process.execPath, [CLI, "/nope.json"]).status, 2);
  });
});
