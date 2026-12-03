// Suite for board-plan.ts (ported from node-red-config tools/review-harness/board-plan.test.mjs's
// cases for the plan, the order, the tap vocabulary and the fixture list).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  actionMayWrite,
  boardThemes,
  closestName,
  describeFailure,
  fixtureList,
  matchName,
  orderSteps,
  parseAriaSnapshot,
  parseTap,
  planFromManifest,
  rankNames,
  userOf,
} from "./board-plan.ts";
import { parseManifest } from "./manifest.ts";

describe("planFromManifest", () => {
  const props = {
    start: { editor: "enum", options: ["Full", "Empty"] },
    theme: { editor: "enum", options: ["dark", "light"] },
    $preview: { width: 390, height: 844 },
  };
  const boards = new Map([
    ["Crate", { path: "/b/Crate.dc.html", props }],
    [
      "Wide",
      {
        path: "/b/Wide.dc.html",
        props: {
          show: { editor: "enum", options: ["Grid"] },
          $preview: { width: 1280, height: 800 },
        },
      },
    ],
  ]);
  const entries = parseManifest(
    JSON.stringify({
      steps: [
        {
          board: "Crate",
          step: "Full",
          route: "/",
          viewport: "phone",
          fixture: "a",
          owner: "S1",
        },
        {
          board: "Crate",
          step: "Empty",
          route: null,
          viewport: "phone",
          fixture: "a",
          theme: "light",
        },
        {
          board: "Wide",
          step: "Grid",
          route: "/w",
          viewport: "desktop",
          fixture: "b",
          props: { width: 1440 },
          user: "test",
        },
      ],
    }),
  );

  it("resolves each step's frame, themes and prop", () => {
    const plan = planFromManifest(entries, boards);
    assert.deepEqual(
      plan.map((s) => [s.label, s.prop, s.themes, s.frame, s.route]),
      [
        [
          'Crate "Full"',
          "start",
          ["light", "dark"],
          { width: 390, height: 844 },
          "/",
        ],
        [
          'Crate "Empty"',
          "start",
          ["light"],
          { width: 390, height: 844 },
          null,
        ],
        ['Wide "Grid"', "show", ["dark"], { width: 1440, height: 800 }, "/w"],
      ],
    );
  });

  it("filters by board prefix and owner", () => {
    assert.deepEqual(
      planFromManifest(entries, boards, { board: "Wi" }).map((s) => s.code),
      ["Wide"],
    );
    assert.deepEqual(
      planFromManifest(entries, boards, { owner: "S1" }).map((s) => s.step),
      ["Full"],
    );
  });

  it("reads a board's themes, light first", () => {
    assert.deepEqual(boardThemes(props), ["light", "dark"]);
    assert.deepEqual(boardThemes({}), ["dark"]);
  });
});

describe("orderSteps", () => {
  it("groups by fixture in first-seen order, setups that may write last", () => {
    const s = (fixture: string, name: string, setup: string[] = []) => ({
      fixture,
      name,
      setup,
    });
    const ordered = orderSteps([
      s("a", "1", ["tap Save"]),
      s("b", "2"),
      s("a", "3", ["wait 10"]),
      s("a", "4"),
    ]);
    assert.deepEqual(
      ordered.map((x) => x.name),
      ["3", "4", "1", "2"],
    );
    assert.equal(actionMayWrite("scroll Bottles"), false);
    assert.equal(actionMayWrite("press Enter"), true);
  });
});

describe("taps", () => {
  const named = [
    { role: "button", name: "Add bottle" },
    { role: "link", name: "Add" },
    { role: "button", name: "Add" },
    { role: "button", name: "Quick add" },
  ];

  it("reads the forms of a tap", () => {
    assert.deepEqual(parseTap("Save"), { kind: "exact", text: "Save" });
    assert.deepEqual(parseTap("~On the shelf"), {
      kind: "loose",
      text: "On the shelf",
    });
    const re = parseTap("link:/^Alpha/i");
    assert.equal(re.kind, "regex");
    assert.equal(re.role, "link");
    assert.ok(re.kind === "regex" && re.re.test("alpha red"));
  });

  it("ranks names: exact, then starts with, then contains", () => {
    assert.deepEqual(
      rankNames(parseTap("~add"), named).map((n) => n.name),
      ["Add", "Add", "Add bottle", "Quick add"],
    );
    assert.deepEqual(
      rankNames(parseTap("button:~add"), named).map((n) => n.name),
      ["Add", "Add bottle", "Quick add"],
    );
    assert.deepEqual(matchName(parseTap("Add"), named), {
      role: "link",
      name: "Add",
    });
    assert.equal(matchName(parseTap("Remove"), named), null);
  });

  it("names the closest name when a tap misses", () => {
    assert.equal(
      closestName(
        "Add botle",
        named.map((n) => n.name),
      ),
      "Add bottle",
    );
    assert.equal(closestName("Bottles · 12", ["Bottles · 3"]), "Bottles · 3");
    assert.equal(closestName("Zebra", ["Add"]), null);
    assert.equal(
      describeFailure(
        { label: 'Crate "Full"' },
        "tap Add botle",
        "no element named that",
        "Add bottle",
      ),
      'Crate "Full": tap "Add botle": no element named that (closest: "Add bottle")',
    );
  });

  it("reads an aria snapshot, quoted names and all", () => {
    const yaml = `- banner:\n  - heading "Cellars" [level=1]\n- button "Add"\n- 'button "People: your record"'\n- link "Say \\"hi\\""\n- text: plain`;
    assert.deepEqual(parseAriaSnapshot(yaml), [
      { role: "heading", name: "Cellars" },
      { role: "button", name: "Add" },
      { role: "button", name: "People: your record" },
      { role: "link", name: 'Say "hi"' },
    ]);
  });
});

describe("fixtures", () => {
  it("reads --list --json, a list of names, or one name a line", () => {
    const json = fixtureList(
      JSON.stringify([
        {
          name: "demo",
          line: "x",
          users: [{ key: "me", email: "me@x.test" }, "test"],
        },
        { name: "empty", line: "y" },
      ]),
    );
    assert.deepEqual(
      [...json],
      [
        ["demo", [{ key: "me", email: "me@x.test" }, { key: "test" }]],
        ["empty", null],
      ],
    );
    assert.deepEqual([...fixtureList('["a","b"]').keys()], ["a", "b"]);
    assert.deepEqual(
      [...fixtureList("demo   the demo\nempty  nothing\n\n").keys()],
      ["demo", "empty"],
    );
  });

  it("signs in as the step's user, else me, else test (L10)", () => {
    assert.equal(userOf({ user: "test2" }, [{ key: "me" }]), "test2");
    assert.equal(userOf({}, [{ key: "me" }, { key: "test" }]), "me");
    assert.equal(userOf({}, [{ key: "test" }]), "test");
    assert.equal(userOf({}, null), "test");
  });
});
