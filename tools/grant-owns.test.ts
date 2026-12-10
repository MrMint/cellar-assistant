import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  covered,
  messageText,
  otherStreams,
  overlaps,
  parseArgs,
  planGrant,
} from "./grant-owns.ts";
import { treeOf } from "./slice-briefs.ts";

const tree = treeOf([
  "services/api/src/schema/brand.ts",
  "services/api/src/schema/brand.test.ts",
  "services/api/src/schema/user.ts",
  "services/client/src/home/Feed.tsx",
  "services/client/src/home/Rail.tsx",
  "packages/schema/schema.graphql",
]);
const base = "origin/claude/p";
const none = new Map<string, string[]>();

describe("parseArgs", () => {
  it("takes a stream, paths and flags", () => {
    const a = parseArgs([
      "fix-be",
      "a.ts",
      "new:b.ts",
      "--build",
      "/b",
      "--shared",
    ]);
    assert.ok(typeof a !== "string");
    assert.equal(a.stream, "fix-be");
    assert.deepEqual(a.paths, ["a.ts", "new:b.ts"]);
    assert.equal(a.shared, true);
  });
  it("refuses missing parts and absolute paths", () => {
    assert.equal(parseArgs(["s", "--build", "/b"]), "name at least one path");
    assert.equal(parseArgs(["s", "a"]), "--build <dir> is required");
    assert.match(
      String(parseArgs(["s", "/etc/x", "--build", "/b"])),
      /repo-relative/,
    );
  });
});

describe("overlaps and covered", () => {
  it("matches equal paths and either side holding the other", () => {
    assert.ok(overlaps("a/b", "a/b/"));
    assert.ok(overlaps("a", "a/b/c.ts"));
    assert.ok(overlaps("a/b/c.ts", "a/"));
    assert.ok(!overlaps("a/bc", "a/b"));
    assert.ok(covered("a/b/c.ts", ["a/b/"]));
    assert.ok(!covered("a", ["a/b"]));
  });
});

describe("planGrant", () => {
  it("grants an existing file with its sibling tests", () => {
    const p = planGrant(
      ["services/api/src/schema/user.ts"],
      [],
      none,
      tree,
      base,
      false,
    );
    assert.deepEqual(p.refused, []);
    assert.deepEqual(p.add, [
      "services/api/src/schema/user.ts",
      "services/api/src/schema/user.test.ts",
    ]);
    assert.deepEqual(p.sourceWords, ["services/api/src/schema/user.ts"]);
  });
  it("grants a directory whole", () => {
    const p = planGrant(["packages/schema/"], [], none, tree, base, false);
    assert.deepEqual(p.add, ["packages/schema/"]);
  });
  it("refuses a path the base lacks unless marked new, and new needs a home", () => {
    const missing = planGrant(
      ["services/api/src/schema/kind.ts"],
      [],
      none,
      tree,
      base,
      false,
    );
    assert.match(missing.refused[0], /not on origin\/claude\/p.*new:services/);
    const ok = planGrant(
      ["new:services/api/src/schema/kind.ts"],
      [],
      none,
      tree,
      base,
      false,
    );
    assert.deepEqual(ok.add, [
      "services/api/src/schema/kind.ts",
      "services/api/src/schema/kind.test.ts",
    ]);
    assert.deepEqual(ok.sourceWords, ["new:services/api/src/schema/kind.ts"]);
    const homeless = planGrant(
      ["new:services/nowhere/x.ts"],
      [],
      none,
      tree,
      base,
      false,
    );
    assert.match(homeless.refused[0], /directory services\/nowhere is not on/);
    const owned = planGrant(
      ["new:services/nowhere/deep/x.ts"],
      ["services/nowhere/"],
      none,
      tree,
      base,
      false,
    );
    assert.deepEqual(owned.already, ["services/nowhere/deep/x.ts"]);
    const exists = planGrant(
      ["new:services/api/src/schema/user.ts"],
      [],
      none,
      tree,
      base,
      false,
    );
    assert.match(exists.refused[0], /already exists/);
  });
  it("skips what the stream already owns", () => {
    const p = planGrant(
      ["services/client/src/home/Feed.tsx"],
      ["services/client/src/home"],
      none,
      tree,
      base,
      false,
    );
    assert.deepEqual(p.already, ["services/client/src/home/Feed.tsx"]);
    assert.deepEqual(p.add, []);
  });
  it("refuses a path a live stream owns, unless --shared, and writes nothing on any refusal", () => {
    const others = new Map([["homefeed", ["services/client/src/home/"]]]);
    const p = planGrant(
      ["services/api/src/schema/user.ts", "services/client/src/home/Rail.tsx"],
      [],
      others,
      tree,
      base,
      false,
    );
    assert.equal(p.refused.length, 1);
    assert.match(p.refused[0], /which homefeed owns/);
    assert.deepEqual(p.add, []);
    const s = planGrant(
      ["services/client/src/home/Rail.tsx"],
      [],
      others,
      tree,
      base,
      true,
    );
    assert.deepEqual(s.refused, []);
    assert.equal(s.sharedWith.length, 1);
    assert.equal(s.add[0], "services/client/src/home/Rail.tsx");
  });
  it("refuses when another stream owns only the sibling test", () => {
    const others = new Map([
      ["tests", ["services/api/src/schema/brand.test.ts"]],
    ]);
    const p = planGrant(
      ["services/api/src/schema/brand.ts"],
      [],
      others,
      tree,
      base,
      false,
    );
    assert.match(p.refused[0], /brand\.test\.ts, which tests owns/);
  });
});

describe("otherStreams and messageText", () => {
  it("lists the other check files", () => {
    assert.deepEqual(
      otherStreams(
        ["b.check.json", "a.md", "me.check.json", "a.check.json"],
        "me",
      ),
      ["a", "b"],
    );
  });
  it("names the paths and the check file", () => {
    const m = messageText(["x.ts", "x.test.ts"], "/b/briefs/s.check.json");
    assert.match(m, /2 more path\(s\): x\.ts, x\.test\.ts/);
    assert.match(m, /\/b\/briefs\/s\.check\.json/);
  });
});
