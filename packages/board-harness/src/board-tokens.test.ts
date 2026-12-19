import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  boardConstants,
  boardCss,
  buildTokens,
  diffBoard,
  formatModule,
  literalOf,
  moduleText,
  normaliseValue,
  readTokensFile,
  type Tokens,
  unitless,
} from "./board-tokens.ts";

const CLI = fileURLToPath(new URL("./board-tokens.ts", import.meta.url));
const scratch = () => mkdtempSync(join(tmpdir(), "board-tokens-test-"));

// A board written for this test (ruling L1): the shape of a canvas board, none of its content.
const board = (script: string, style = ""): string =>
  [
    "<!doctype html><html><head>",
    `<style>${style}</style>`,
    '<script type="text/x-dc" data-dc-script>',
    script,
    "class Component extends DCLogic {}",
    "</script></head><body><x-dc></x-dc></body></html>",
  ].join("\n");

describe("reading literals", () => {
  it("stops a literal at `as const satisfies`, and skips strings and comments", () => {
    const src = [
      "export const CUES = {",
      '  a: { sound: { name: "x;}" } }, // a comment with } and ;',
      "  b: { sound: null },",
      "} as const satisfies Record<string, Cue>;",
    ].join("\n");
    assert.deepEqual(literalOf(src, "CUES"), {
      a: { sound: { name: "x;}" } },
      b: { sound: null },
    });
  });

  it("reads a board's UPPER_CASE literals and leaves anything that needs a name", () => {
    const c = boardConstants(
      board(
        [
          "const DUR = { micro: 90, medium: 240 };",
          "const EXIT = 2 / 3;",
          "const LATER = DUR.micro * 2;",
          "const lower = 1;",
          "const HAPTIC = {",
          "  tick: [10], undo: [8, 30, 8]",
          "};",
        ].join("\n"),
      ),
    );
    assert.deepEqual([...c.keys()], ["DUR", "EXIT", "HAPTIC"]);
    assert.equal(c.get("EXIT"), 2 / 3);
  });

  it("reads palette rules by theme and ignores a local override", () => {
    const css = boardCss(
      board(
        "",
        ".app,.app .keep-dark{--bg:#111;--act:#70a2a9}\n.app.light{--bg:#f5f4f8}\n.moment{--act:#fff}",
      ),
    );
    assert.deepEqual(css.dark, { bg: "#111", act: "#70a2a9" });
    assert.deepEqual(css.light, { bg: "#f5f4f8" });
  });

  it("normalises spacing, leading zeros, case and short hex", () => {
    assert.equal(
      normaliseValue("cubic-bezier(0.2, 0, 0, 1)"),
      normaliseValue("cubic-bezier(.2,0,0,1)"),
    );
    assert.equal(normaliseValue("#FFF"), "#ffffff");
    assert.equal(normaliseValue("rgba(8, 7, 12, 0.62)"), "rgba(8,7,12,.62)");
    assert.notEqual(normaliseValue("10px"), normaliseValue("1px"));
    assert.equal(unitless("flingPxPerMs"), "fling");
    assert.equal(unitless("backAt"), "backAt");
  });
});

describe("the tokens, from this repo's client", () => {
  let t: Tokens;
  before(async () => {
    t = await buildTokens();
  });

  it("carries motion, feedback and both themes in the boards' vocabulary", () => {
    const dur = t.DUR as Record<string, number>;
    assert.ok(
      (dur.micro ?? 0) > 0 && (dur.micro ?? 0) < (dur.long ?? 0),
      "durations are ms",
    );
    assert.equal(t.EXIT, 2 / 3);
    assert.match(
      String((t.EASE as Record<string, string>).standard),
      /^cubic-bezier\(/,
    );
    assert.deepEqual((t.HAPTIC as Record<string, number[]>).tick, [10]);
    assert.ok(Object.keys(t.CALMED as object).length > 0);
    const sound = t.SOUND as Record<string, unknown>;
    assert.equal(typeof sound.press, "string");
    assert.equal(sound.refuse, null);
    assert.equal(typeof (t.GESTURE as Record<string, number>).edge, "number");
    const css = t.CSS as Record<"dark" | "light", Record<string, string>>;
    assert.equal(css.dark.card, css.dark["surface-1"]);
    assert.equal(css.dark.act, css.dark.accent);
    assert.notEqual(css.dark.bg, css.light.bg);
    assert.equal(
      css.light["d-micro"],
      `${dur.micro}ms`,
      "light inherits motion from dark",
    );
  });

  it("round-trips through the generated module", () => {
    const file = join(scratch(), "board-tokens.js");
    writeFileSync(file, moduleText(t));
    assert.deepEqual(readTokensFile(file), JSON.parse(JSON.stringify(t)));
  });

  it("lists only the values a board declares differently", () => {
    const dur = t.DUR as Record<string, number>;
    const css = t.CSS as Record<"dark" | "light", Record<string, string>>;
    const html = board(
      [
        `const DUR = { micro: ${dur.micro}, medium: ${(dur.medium ?? 0) + 1}, mine: 5 };`,
        "const SPRING = { snappy: 302 };",
        "const HAPTIC = { tick: [10, 5] };",
        "const UNKNOWN = { a: 1 };",
      ].join("\n"),
      `.app{--bg:${css.dark.bg};--act:#000000}\n.app.light{--act:${css.light.act}}`,
    );
    const rows = diffBoard("Synthetic", html, t);
    assert.deepEqual(
      rows.map((r) => r.constant),
      ["DUR.medium", "HAPTIC.tick", "--act (dark)"],
    );
    assert.equal(rows[0]?.token_value, String(dur.medium));
  });
});

describe("the CLI", () => {
  it("writes the module, and checks a folder of boards against it without failing", () => {
    const dir = scratch();
    const out = join(dir, "board-tokens.js");
    const w = spawnSync(process.execPath, [CLI, "write", out], {
      encoding: "utf8",
    });
    assert.equal(w.status, 0, w.stderr);
    const written = readFileSync(out, "utf8");
    assert.match(written, /^\/\/ Generated by/);
    // Formatted as bun fmt formats it: a second pass changes nothing (F-14).
    assert.equal(formatModule(written, out), written);
    assert.notEqual(written, moduleText(readTokensFile(out)));
    writeFileSync(join(dir, "A.dc.html"), board("const EXIT = 0.5;"));
    const c = spawnSync(
      process.execPath,
      [CLI, "check", dir, "--tokens", out, "--json"],
      {
        encoding: "utf8",
      },
    );
    assert.equal(c.status, 0, c.stderr);
    const report = JSON.parse(c.stdout) as {
      boards: number;
      rows: { constant: string }[];
    };
    assert.equal(report.boards, 1);
    assert.deepEqual(
      report.rows.map((r) => r.constant),
      ["EXIT"],
    );
  });

  it("exits 2 on bad usage", () => {
    const r = spawnSync(process.execPath, [CLI, "nonsense"], {
      encoding: "utf8",
    });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage/);
  });
});
