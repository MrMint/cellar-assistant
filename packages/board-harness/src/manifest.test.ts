// Suite for manifest.ts (ported from node-red-config tools/board-manifest.test.ts's cases that still
// apply): the manifest's grammar, the checks against boards and fixtures, and board discovery.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  boardProps,
  checkManifest,
  discoverBoards,
  ManifestError,
  manifestFixtureClock,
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

describe("phase 5A verbs, signedOut and fixtureClock", () => {
  it("reads camera, geolocation and ai setups", () => {
    for (const a of [
      "camera denied",
      "camera notfound",
      "camera notreadable",
      "camera fake",
      "geolocation deny",
      "ai off",
    ])
      assert.equal(setupProblem(a), null, a);
  });

  it("reads a storage setup and refuses one with no value or a bad placeholder", () => {
    assert.equal(
      setupProblem("storage ca-where-last-cellar = {cellar:me/Home Cellar}"),
      null,
    );
    assert.match(setupProblem("storage ca-x") ?? "", /storage <key> = <value>/);
    assert.notEqual(setupProblem("storage k = {nope:x}"), null);
    assert.equal(setupProblem("cookie user_location = 43.07,-89.38"), null);
    assert.match(
      setupProblem("cookie user_location") ?? "",
      /cookie <name> = <value>/,
    );
  });

  it("refuses a camera, geolocation or ai setup it cannot run", () => {
    assert.match(setupProblem("camera") ?? "", /camera takes denied, notfound/);
    assert.match(setupProblem("camera broken") ?? "", /camera takes/);
    assert.match(
      setupProblem("geolocation allow") ?? "",
      /geolocation takes deny/,
    );
    assert.match(setupProblem("ai on") ?? "", /ai takes off/);
  });

  it("reads ai scenario <name> for a scenario the fixture provider has, and refuses others (L74)", () => {
    for (const name of ["sure", "needs-you", "ask-kind", "bad-photo", "queue"])
      assert.equal(setupProblem(`ai scenario ${name}`), null, name);
    assert.match(
      setupProblem("ai scenario nope") ?? "",
      /no ai scenario nope \(.*sure/,
    );
    assert.match(setupProblem("ai scenario") ?? "", /scenario <name>/);
  });

  it("reads api hold, api fail and network offline, and refuses other modes (H5-19)", () => {
    for (const a of ["api hold", "api fail", "network offline"])
      assert.equal(setupProblem(a), null, a);
    assert.match(setupProblem("api slow") ?? "", /api takes hold, fail/);
    assert.match(setupProblem("network online") ?? "", /network takes offline/);
  });

  it("reads signedOut, and refuses it with a user or as anything but true", () => {
    const [e] = parseManifest(manifest(entry({ signedOut: true })));
    assert.equal(e?.signedOut, true);
    assert.deepEqual(
      problemsOf(manifest(entry({ signedOut: true, user: "me" }))),
      ["m.json steps[0]: a signedOut step has no user"],
    );
    assert.deepEqual(problemsOf(manifest(entry({ signedOut: "yes" }))), [
      "m.json steps[0]: signedOut is true, or left out",
    ]);
  });

  it("defaults fixtureClock to the boards' day and reads one given", () => {
    assert.equal(
      manifestFixtureClock(manifest(entry())),
      "2026-12-02T18:00:00",
    );
    const text = JSON.stringify({
      fixtureClock: "2026-11-30T09:30:00",
      steps: [entry()],
    });
    assert.equal(manifestFixtureClock(text), "2026-11-30T09:30:00");
    assert.deepEqual(problemsOf(text), []);
  });

  it("refuses a fixtureClock with a zone, a bad date, or an unknown top-level field", () => {
    for (const bad of ["2026-12-02T18:00:00Z", "tomorrow", 1764698400000]) {
      const text = JSON.stringify({ fixtureClock: bad, steps: [entry()] });
      assert.match(
        problemsOf(text).join("\n"),
        /fixtureClock is a local ISO date-time/,
      );
      assert.throws(() => manifestFixtureClock(text), ManifestError);
    }
    assert.deepEqual(
      problemsOf(JSON.stringify({ clock: "x", steps: [entry()] })),
      ['m.json: unknown top-level field "clock"'],
    );
  });
});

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
    assert.equal(setupProblem("hover ~Lakeside"), null);
    assert.equal(setupProblem("pick /^Lakeside/"), null);
    assert.equal(setupProblem("drag 3"), null);
    assert.equal(setupProblem("api hold writes"), null);
    assert.equal(setupProblem("geolocation 43.0747,-89.387"), null);
    assert.match(setupProblem("geolocation here") ?? "", /geolocation takes/);
    assert.match(setupProblem("api hold reads") ?? "", /api takes/);
    assert.equal(setupProblem("drag 2 onto ~Drop label photos"), null);
    assert.match(setupProblem("hover") ?? "", /hover names nothing/);
    assert.match(setupProblem("drag some") ?? "", /drag takes a count/);
    assert.match(setupProblem("drag 0") ?? "", /drag takes a count/);
    assert.equal(setupProblem("choose cellar-200.csv"), null);
    for (const wrong of ["choose", "choose nope.csv", "choose ../package.json"])
      assert.match(setupProblem(wrong) ?? "", /choose takes a file/);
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

  it("takes why on a step with no route, and on no other", () => {
    const why = "caught mid-air";
    assert.deepEqual(problemsOf(manifest(entry({ route: null, why }))), []);
    for (const bad of [{ why }, { route: null, why: " " }])
      assert.match(problemsOf(manifest(entry(bad)))[0] ?? "", /^.*why says/);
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

describe("the repo's manifest", () => {
  // F-194 (RV2-4): Tier-list insights-2..4 scrolled to "Palate profile", "Hot take" and "A style
  // to explore", sections no board draws any more, so the steps could never be shot. A scroll
  // target is the text the board's pre-scrolled frame starts at, so the board's file says it.
  it("scrolls only to text its board draws", () => {
    const dir = fileURLToPath(
      new URL("../../../docs/design/boards/", import.meta.url),
    );
    const boards = discoverBoards(dir);
    const { steps } = JSON.parse(
      readFileSync(join(dir, "manifest.json"), "utf8"),
    ) as { steps: { board: string; step: string; setup?: string[] }[] };
    const stale: string[] = [];
    let checked = 0;
    for (const s of steps) {
      const board = boards.get(s.board);
      if (board === undefined) continue;
      const src = readFileSync(join(dir, board.rel), "utf8");
      for (const action of s.setup ?? []) {
        const m = /^scroll ~?(.+)$/.exec(action);
        const text = m?.[1]?.trim();
        if (text === undefined || text.startsWith("/")) continue;
        checked++;
        if (!src.includes(text)) stale.push(`${s.board} ${s.step}: ${text}`);
      }
    }
    assert.ok(checked > 0, "no scroll setups found");
    assert.deepEqual(stale, []);
  });
});
