// Suite for manifest.ts (ported from node-red-config tools/board-manifest.test.ts's cases that still
// apply): the manifest's grammar, the checks against boards and fixtures, and board discovery.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  boardProps,
  checkManifest,
  discoverBoards,
  ManifestError,
  parseAction,
  parseManifest,
  placeholderProblem,
  setupProblem,
  stepSlug,
} from "./manifest.ts";

const entry = (over: Record<string, unknown> = {}) => ({
  board: "Crate",
  step: "Full",
  route: "/",
  viewport: "phone",
  fixture: "tiny",
  ...over,
});
const manifest = (...steps: unknown[]) => JSON.stringify({ steps });
const problemsOf = (text: string): readonly string[] => {
  try {
    parseManifest(text, "m.json");
  } catch (error) {
    if (error instanceof ManifestError) return error.problems;
    throw error;
  }
  return [];
};

describe("parseManifest", () => {
  it("reads every field of an entry", () => {
    const [e] = parseManifest(
      manifest(
        entry({
          theme: "light",
          prop: "where",
          props: { tray: "open" },
          setup: [
            "tap ~Add",
            "fill Name = Alpha",
            "wait 200",
            "motion reduce",
            "offline",
          ],
          user: "test",
          writes: true,
          frame: "full",
          owner: "S9",
        }),
      ),
    );
    assert.deepEqual(e, {
      index: 0,
      board: "Crate",
      step: "Full",
      route: "/",
      viewport: "phone",
      theme: "light",
      prop: "where",
      props: { tray: "open" },
      fixture: "tiny",
      setup: [
        "tap ~Add",
        "fill Name = Alpha",
        "wait 200",
        "motion reduce",
        "offline",
      ],
      user: "test",
      writes: true,
      fullFrame: true,
      owner: "S9",
    });
  });

  it("names every problem with its entry's index", () => {
    const problems = problemsOf(
      manifest(
        entry(),
        entry({ step: "Empty", viewport: "desk" }),
        entry({ step: "x", setup: ["tap"] }),
        entry({ step: "y", fixture: undefined }),
        entry({ step: "z", route: "items" }),
      ),
    );
    assert.deepEqual(problems, [
      'm.json steps[1]: viewport is phone or desktop, not "desk"',
      'm.json steps[2]: setup "tap": tap names nothing',
      "m.json steps[3]: no fixture (a name from bun run dev:fixture --list)",
      'm.json steps[4]: a route starts with /, not "items"',
    ]);
  });

  it("refuses the health verbs and fields by name (L13)", () => {
    const problems = problemsOf(
      manifest(
        entry({ setup: ["record Aouda"] }),
        entry({ step: "b", setup: ["clock 07:30"] }),
        entry({ step: "c", setup: ["device no-printer"] }),
        entry({ step: "d", setup: ["fault recent"] }),
        entry({ step: "e", setup: ["share x.pdf"] }),
        entry({ step: "f", gestures: "g.json" }),
      ),
    );
    assert.equal(problems.length, 6);
    for (const [i, verb] of [
      "record",
      "clock",
      "device",
      "fault",
      "share",
    ].entries()) {
      assert.match(
        problems[i] ?? "",
        new RegExp(`steps\\[${i}\\].*${verb} is a Fettle health verb`),
      );
    }
    assert.match(
      problems[5] ?? "",
      /steps\[5\]: gestures is a Fettle health field/,
    );
  });

  it("checks the setup grammar", () => {
    assert.equal(setupProblem("tap Save"), null);
    assert.equal(setupProblem("tap link:/^Alpha/i"), null);
    assert.match(setupProblem("tap /(/") ?? "", /Invalid regular expression/);
    assert.match(
      setupProblem("fill Name") ?? "",
      /write fill <label> = <text>/,
    );
    assert.match(setupProblem("wait soon") ?? "", /wait takes a number/);
    assert.match(setupProblem("motion calm") ?? "", /motion takes reduce/);
    assert.match(setupProblem("goto items") ?? "", /goto takes a path/);
    assert.match(
      setupProblem("goto /x/{compound:Zinc}") ?? "",
      /cannot read placeholder/,
    );
    assert.match(
      setupProblem("swipe left") ?? "",
      /swipe is not a setup action/,
    );
    assert.deepEqual(parseAction("select Type = Red wine"), {
      verb: "select",
      rest: "Type = Red wine",
      label: "Type",
      value: "Red wine",
    });
  });

  it("knows our placeholders and refuses others", () => {
    assert.equal(
      placeholderProblem("/cellars/{cellar:me/Garage}/items/{item:Alpha}"),
      null,
    );
    assert.equal(
      placeholderProblem(
        "/{tierList:Reds}/{place:Shop}/{recipe:Spritz}/{user:me}/{scan:latest}",
      ),
      null,
    );
    assert.match(
      placeholderProblem("/x/{compound:Zinc}") ?? "",
      /cannot read placeholder "\{compound:Zinc\}"/,
    );
  });

  it("takes a board only step without setup, writes or frame", () => {
    assert.deepEqual(problemsOf(manifest(entry({ route: null }))), []);
    assert.match(
      problemsOf(manifest(entry({ route: null, setup: ["tap A"] })))[0] ?? "",
      /board only/,
    );
    assert.match(
      problemsOf(manifest(entry({ route: undefined })))[0] ?? "",
      /no route/,
    );
  });

  it("refuses a step listed twice, and a file that is not a manifest", () => {
    assert.match(
      problemsOf(manifest(entry(), entry()))[0] ?? "",
      /steps\[1\]: Crate "Full" is listed twice/,
    );
    assert.match(problemsOf("{")[0] ?? "", /not JSON/);
    assert.match(problemsOf("{}")[0] ?? "", /expected \{ "steps"/);
  });
});

describe("checkManifest", () => {
  const props = {
    start: { editor: "enum", options: ["Full", "Empty"] },
    where: { editor: "enum", options: ["Near", "Far"] },
    theme: { editor: "enum", options: ["dark", "light"] },
    $preview: { width: 390, height: 844 },
  };
  const boards = new Map([
    ["Crate", { props }],
    ["Bare", { props: null }],
    [
      "Wide",
      {
        props: {
          show: { editor: "enum", options: ["Grid"] },
          $preview: { width: 1280, height: 800 },
        },
      },
    ],
  ]);
  const fixtures = new Map([["tiny", ["me", "test"]]]);
  const check = (...steps: unknown[]) =>
    checkManifest(
      parseManifest(manifest(...steps), "m.json"),
      { boards, fixtures },
      "m.json",
    );

  it("passes a manifest that matches its boards and fixtures", () => {
    assert.deepEqual(
      check(
        entry(),
        entry({ step: "Far", prop: "where" }),
        entry({ board: "Wide", step: "Grid", viewport: "desktop" }),
      ),
      [],
    );
  });

  it("names an unknown board, state, prop, fixture and user by index", () => {
    assert.deepEqual(
      check(
        entry({ board: "Crates" }),
        entry({ step: "Half" }),
        entry({ step: "Near", prop: "here" }),
        entry({ step: "Empty", fixture: "huge" }),
        entry({ step: "Far", prop: "where", user: "test9" }),
        entry({ board: "Bare" }),
      ),
      [
        'm.json steps[0]: unknown board "Crates" (no Crates.dc.html under the boards dir)',
        'm.json steps[1]: unknown state "Half" on Crate (its start draws "Full", "Empty")',
        'm.json steps[2]: board Crate has no enum prop "here"',
        'm.json steps[3]: unknown fixture "huge" (bun run dev:fixture --list names tiny)',
        'm.json steps[4]: unknown user "test9" in fixture tiny (it has me, test)',
        "m.json steps[5]: board Bare has no data-dc-script with data-props",
      ],
    );
  });

  it("holds the viewport to the frame, the width override included", () => {
    assert.match(
      check(entry({ board: "Wide", step: "Grid" }))[0] ?? "",
      /viewport says phone, but Wide's frame is 1280 wide \(desktop\)/,
    );
    assert.deepEqual(
      check(entry({ board: "Wide", step: "Grid", props: { width: 390 } })),
      [],
    );
  });

  it("skips the fixture check when no list was read", () => {
    const e = parseManifest(manifest(entry({ fixture: "anything" })), "m.json");
    assert.deepEqual(checkManifest(e, { boards }, "m.json"), []);
  });
});

describe("boards", () => {
  it("reads data-props, entities and all", () => {
    assert.deepEqual(
      boardProps(
        `<script type="text/x-dc" data-dc-script data-props="{&quot;start&quot;:1}"></script>`,
      ),
      { start: 1 },
    );
    assert.equal(boardProps("<p>none</p>"), null);
    assert.throws(
      () => boardProps(`<script data-dc-script data-props='{'></script>`),
      /data-props is not JSON/,
    );
  });

  it("finds boards in subfolders by stem, and refuses two with one stem (L20)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boards-"));
    mkdirSync(join(dir, "a"));
    mkdirSync(join(dir, "b"));
    writeFileSync(join(dir, "a", "One.dc.html"), "");
    writeFileSync(join(dir, "b", "One-desktop.dc.html"), "");
    writeFileSync(join(dir, "b", "notes.md"), "");
    assert.deepEqual(
      [...discoverBoards(dir).values()].map((b) => [b.code, b.rel]),
      [
        ["One", "a/One.dc.html"],
        ["One-desktop", "b/One-desktop.dc.html"],
      ],
    );
    writeFileSync(join(dir, "b", "One.dc.html"), "");
    assert.throws(
      () => discoverBoards(dir),
      /two boards share the stem One: a\/One.dc.html and b\/One.dc.html/,
    );
  });

  it("slugs a state for a file name", () => {
    assert.equal(stepSlug("Me loading"), "me-loading");
    assert.equal(stepSlug("Sam’s pick"), "sam-s-pick");
    assert.equal(stepSlug("…"), "state");
  });
});
