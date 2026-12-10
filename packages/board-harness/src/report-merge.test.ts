/**
 * FI2-24: a `--board` run keeps the other boards' steps in report.json, so `pairs` after two
 * board runs pairs both boards' steps (it used to find "no board frame" for the first's).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergeReport, type Report, type ReportStep } from "./board-shot.ts";

const step = (label: string, frame: string | null): ReportStep => ({
  label,
  code: label.split(" ")[0] ?? label,
  step: label,
  board: `${label}.dc.html`,
  route: `/r/${label}`,
  viewport: "phone",
  fixture: "full",
  user: "me",
  frame: { width: 390, height: 844 },
  themes: ["light"],
  frames: frame === null ? {} : { light: frame },
  pair: null,
  outline: { board: null, route: null },
  text: { board: null, route: null },
  taken: "not shot",
  shots: [],
});

const report = (
  board: string,
  steps: ReportStep[],
  extra: Partial<Report> = {},
): Report => ({
  manifest: "/m.json",
  boards: "/boards",
  board,
  owner: null,
  seconds: 0,
  steps,
  unreachable: [],
  boardOnly: [],
  setupWrote: [],
  wrotePaths: {},
  load: [],
  late: [],
  ...extra,
});

describe("mergeReport", () => {
  it("keeps the first board's steps and frames when a second board runs", () => {
    const first = report("Cellar-flow", [step("A item", "/f/a.png")], {
      boardOnly: ["A loading"],
      late: [{ label: "A item", theme: "light", ms: 900 }],
    });
    const second = report("Cellars-", [step("B shelf", "/f/b.png")]);
    const merged = mergeReport(first, second);
    assert.deepEqual(
      merged.steps.map((s) => [s.label, s.frames.light]),
      [
        ["B shelf", "/f/b.png"],
        ["A item", "/f/a.png"],
      ],
    );
    assert.deepEqual(merged.boardOnly, ["A loading"]);
    assert.deepEqual(merged.late, [
      { label: "A item", theme: "light", ms: 900 },
    ]);
    // Two boards' steps: the report is no longer one board's.
    assert.equal(merged.board, null);
  });

  it("lets this run's copy of a step win over the old one", () => {
    const old = report("X", [
      step("A item", "/old.png"),
      step("A more", "/m.png"),
    ]);
    const fresh = report("X", [step("A item", "/new.png")]);
    const merged = mergeReport(old, fresh);
    assert.deepEqual(
      merged.steps.map((s) => [s.label, s.frames.light]),
      [
        ["A item", "/new.png"],
        ["A more", "/m.png"],
      ],
    );
    assert.equal(merged.board, "X");
  });

  it("does not merge a report for another manifest", () => {
    const old = {
      ...report("X", [step("A item", "/a.png")]),
      manifest: "/other.json",
    };
    const fresh = report("Y", [step("B shelf", "/b.png")]);
    assert.equal(mergeReport(old, fresh), fresh);
    assert.equal(mergeReport(null, fresh), fresh);
  });
});
