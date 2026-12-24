import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BRIEF_MAX_LINES,
  defaultBase,
  findPart,
  findSection,
  matchesHeading,
  parseNumbers,
  pathKind,
  resolveOwns,
  siblingTests,
  sliceBrief,
  treeOf,
} from "./slice-briefs.ts";

const tree = treeOf([
  "services/api/src/schema/brand.ts",
  "services/api/src/schema/brand.test.ts",
  "services/client/src/Row.tsx",
  "services/client/src/Row.test.tsx",
  "services/client/src/Row.test.ts",
  "services/client/src/Sheet.tsx",
  "packages/schema/src/index.ts",
  "packages/schema/src/index.d.ts",
]);

describe("@owns against the base", () => {
  it("knows files and directories", () => {
    assert.equal(pathKind(tree, "services/client/src/Row.tsx"), "file");
    assert.equal(pathKind(tree, "packages/schema/"), "dir");
    assert.equal(pathKind(tree, "packages/nope"), null);
  });
  it("grants the sibling tests on the base, else the one a stream would add", () => {
    assert.deepEqual(siblingTests("services/client/src/Row.tsx", tree), [
      "services/client/src/Row.test.ts",
      "services/client/src/Row.test.tsx",
    ]);
    assert.deepEqual(siblingTests("services/client/src/Sheet.tsx", tree), [
      "services/client/src/Sheet.test.tsx",
    ]);
    assert.deepEqual(
      siblingTests("services/client/src/Row.test.tsx", tree),
      [],
    );
    assert.deepEqual(siblingTests("packages/schema/src/index.d.ts", tree), []);
    assert.deepEqual(siblingTests("docs/x.md", tree), []);
  });
  it("adds siblings, keeps dirs whole, and accepts new: and paths inside an owned dir", () => {
    assert.deepEqual(
      resolveOwns(
        [
          "services/api/src/schema/brand.ts",
          "packages/schema",
          "packages/schema/src/new-file.ts",
          "new:services/api/src/schema/kind.ts",
        ],
        tree,
        "origin/claude/p",
      ),
      [
        "services/api/src/schema/brand.ts",
        "services/api/src/schema/brand.test.ts",
        "packages/schema",
        "packages/schema/src/new-file.ts",
        "services/api/src/schema/kind.ts",
        "services/api/src/schema/kind.test.ts",
      ],
    );
  });
  it("refuses every path the base lacks, naming them all", () => {
    assert.throws(
      () =>
        resolveOwns(
          [
            "services/api/src/schema/brnd.ts",
            "services/gone",
            "packages/schema",
          ],
          tree,
          "origin/claude/p",
        ),
      /2 path\(s\) not on origin\/claude\/p: services\/api\/src\/schema\/brnd\.ts, services\/gone\. .*new:<path>/,
    );
  });
  it("checks owns in sliceBrief only when given a base, and always strips new:", () => {
    const src = "@owns new:services/x.ts services/client/src/Sheet.tsx";
    assert.deepEqual(sliceBrief(src, "s.md", () => "").check.owns, [
      "services/x.ts",
      "services/client/src/Sheet.tsx",
    ]);
    assert.deepEqual(
      sliceBrief(src, "s.md", () => "", undefined, { tree, ref: "HEAD" }).check
        .owns,
      [
        "services/x.ts",
        "services/x.test.ts",
        "services/client/src/Sheet.tsx",
        "services/client/src/Sheet.test.tsx",
      ],
    );
    assert.throws(
      () =>
        sliceBrief("@owns services/y.ts", "s.md", () => "", undefined, {
          tree,
          ref: "HEAD",
        }),
      /^Error: s\.md: @owns names 1 path/,
    );
  });
  it("defaults the base to the build's integration branch when it exists", () => {
    assert.equal(
      defaultBase("/b/.builds/p5/", (r) => r === "origin/claude/p5"),
      "origin/claude/p5",
    );
    assert.equal(
      defaultBase("/b/.builds/p5", () => false),
      "HEAD",
    );
  });
});

const cards = [
  "# Cards",
  "",
  "## 1. Model contract",
  "",
  "**Steps**",
  "",
  "1. Add the table.",
  "2. Add the writer.",
  "   It is idempotent.",
  "3. Add the reader.",
  "",
  "**Honesty:** say what is missing.",
  "Never zero.",
  "",
  "**Build notes** none.",
  "",
  "- **L1 · list** the list item",
  "  indented more",
  "- **L2 · other** another",
  "",
  "| id | what |",
  "|---|---|",
  "| T1 | first |",
  "| T2 | second |",
  "",
  "```",
  "## 1. Not a heading",
  "```",
  "",
  "## 1.1 Migrations",
  "",
  "Migrate.",
  "",
  "## 2. Twice",
  "## 2. Twice again",
].join("\n");
const read = (file: string) => {
  if (file === "cards.md") return cards;
  throw new Error(`no ${file}`);
};

describe("matchesHeading", () => {
  it("matches the text or a prefix at a boundary", () => {
    assert.equal(matchesHeading("1. Model contract", "1"), true);
    assert.equal(matchesHeading("1.1 Migrations", "1"), false);
    assert.equal(matchesHeading("Model contract", "model contract"), true);
  });
});

describe("findSection", () => {
  const lines = cards.split("\n");
  it("ignores fenced headings and runs to the next heading of its level", () => {
    const s = findSection(lines, "1", "cards.md");
    assert.equal(lines[s.start], "## 1. Model contract");
    assert.equal(lines[s.end], "## 1.1 Migrations");
  });
  it("refuses none or several matches", () => {
    assert.throws(
      () => findSection(lines, "9", "cards.md"),
      /no heading matches/,
    );
    assert.throws(
      () => findSection(lines, "2. Twice", "cards.md"),
      /matches 2 headings/,
    );
  });
});

describe("findPart", () => {
  const lines = cards.split("\n");
  const section = findSection(lines, "1", "cards.md");
  const text = (part: string) =>
    findPart(lines, section, part, "cards.md")
      .map((s) => lines.slice(s.start, s.end).join("\n"))
      .join("\n--\n");
  it("finds steps, labels, bold items and table rows", () => {
    assert.equal(
      text("Steps 2-3"),
      "2. Add the writer.\n   It is idempotent.\n--\n3. Add the reader.",
    );
    assert.equal(
      text("Honesty"),
      "**Honesty:** say what is missing.\nNever zero.",
    );
    assert.equal(text("L1"), "- **L1 · list** the list item\n  indented more");
    assert.equal(text("T2"), "| id | what |\n|---|---|\n--\n| T2 | second |");
  });
  it("refuses a part that matches nothing", () => {
    assert.throws(
      () => text("Nope"),
      /no steps, label, bold item or table row matches/,
    );
    assert.throws(() => text("Steps 9"), /no step 9/);
  });
  it("parses step numbers", () => {
    assert.deepEqual(parseNumbers("1, 3 and 5-6"), [1, 3, 5, 6]);
    assert.throws(() => parseNumbers("x"), /not a list/);
  });
});

describe("sliceBrief", () => {
  it("copies slices and writes tests, owns and map into the check", () => {
    const source = [
      "# Brief",
      "@include cards.md § 1 › Steps 1; Honesty",
      "@tests packages/db/src/a.test.ts",
      "@owns packages/db/src/ tools/",
      "@owns tools/",
      "@map packages/db/src/a.ts",
      "end",
    ].join("\n");
    const { text, check } = sliceBrief(
      source,
      "s.md",
      read,
      (p) => `MAP ${p.join(",")}`,
    );
    assert.match(
      text,
      /^<!-- Generated by tools\/slice-briefs\.ts from briefs\/src\/s\.md/,
    );
    assert.match(
      text,
      /> From `cards\.md` § 1 › Steps 1; Honesty \(lines 7, 12–13\):/,
    );
    assert.match(
      text,
      /1\. Add the table\.\n\n\*\*Honesty:\*\* say what is missing\./,
    );
    assert.match(text, /MAP packages\/db\/src\/a\.ts/);
    assert.deepEqual(check, {
      tests: ["packages/db/src/a.test.ts"],
      owns: ["packages/db/src/", "tools/"],
      map: ["packages/db/src/a.ts"],
    });
  });
  it("lists the owned paths where the source names them", () => {
    const source = [
      "## Files you own",
      "These paths, as `@owns` for the check:",
      "@owns tools/a.ts new:tools/b.ts",
      "@owns packages/db/",
      "",
      "## Rulings",
    ].join("\n");
    const list = (paths: string[]) =>
      [
        "## Files you own",
        "These paths, as `@owns` for the check:",
        ...paths.map((path) => `- \`${path}\``),
        "",
        "## Rulings",
      ].join("\n");
    const plain = sliceBrief(source, "s.md", read);
    assert.ok(
      plain.text.endsWith(list(["tools/a.ts", "tools/b.ts", "packages/db/"])),
      plain.text,
    );
    // Against a base, the sibling tests it adds are in the list too.
    const based = sliceBrief(source, "s.md", read, undefined, {
      tree: treeOf(["tools/a.ts", "tools/a.test.ts", "packages/db/x.ts"]),
      ref: "base",
    });
    assert.ok(based.check.owns.includes("tools/a.test.ts"));
    assert.ok(based.text.endsWith(list(based.check.owns)), based.text);
  });
  it("leaves the owned paths out of the brief's line count", () => {
    const owned = Array.from({ length: 1_000 }, (_, i) => `f${i}.ts`);
    const { text } = sliceBrief(`# B\n@owns ${owned.join(" ")}`, "s.md", read);
    assert.match(text, /- `f999\.ts`/);
  });
  it("writes @boards into the check, once, and only when named", () => {
    const { check } = sliceBrief(
      "@boards docs/design/boards/manifest.json\n@boards docs/design/boards/manifest.json",
      "s.md",
      read,
    );
    assert.equal(check.boards, "docs/design/boards/manifest.json");
    assert.equal("boards" in sliceBrief("text", "s.md", read).check, false);
    assert.throws(
      () => sliceBrief("@boards", "s.md", read),
      /write `@boards <manifest path>`/,
    );
    assert.throws(
      () => sliceBrief("@boards a.json\n@boards b.json", "s.md", read),
      /@boards names two manifests/,
    );
  });
  it("refuses dropped and unknown directives, and empty lists", () => {
    assert.throws(
      () => sliceBrief("@copy cards.md § 1", "s.md", read),
      /unknown directive @copy/,
    );
    assert.throws(
      () => sliceBrief("@routes /a", "s.md", read),
      /unknown directive @routes/,
    );
    assert.throws(
      () => sliceBrief("@owns", "s.md", read),
      /@owns names no paths/,
    );
    assert.throws(
      () => sliceBrief("@map a.ts", "s.md", read),
      /needs a code map/,
    );
    assert.throws(
      () => sliceBrief("@include cards.md 1", "s.md", read),
      /cannot read directive/,
    );
    assert.throws(
      () => sliceBrief("@size big", "s.md", read),
      /@size large <reason>/,
    );
  });
  it("refuses a long brief unless it says @size large, and leaves the map out of the count", () => {
    const long = Array.from(
      { length: BRIEF_MAX_LINES + 1 },
      (_, i) => `line ${i}`,
    ).join("\n");
    assert.throws(() => sliceBrief(long, "s.md", read), /over 400/);
    assert.doesNotThrow(() =>
      sliceBrief(`@size large it is one job\n${long}`, "s.md", read),
    );
    const bigMap = () => Array.from({ length: 500 }, () => "m").join("\n");
    assert.doesNotThrow(() =>
      sliceBrief("@map a.ts\nshort", "s.md", read, bigMap),
    );
  });
});
