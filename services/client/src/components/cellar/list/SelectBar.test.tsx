/**
 * The shelf's bulk writes (DSA-81, L30): a client loop over the selection,
 * at most 100 bottles, with a partial-failure count and an Undo that sends
 * back only what moved. Every guard refuses before any call, so a refused
 * write sends nothing.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { finishBottles, MAX_BULK, moveBottles } from "./SelectBar";

type Sent = { cellarId: string; cellarItemId: string; input: unknown };

const okUpdate = (sent: Sent[], fail: ReadonlySet<string> = new Set()) =>
  (async (vars: Sent) => {
    sent.push(vars);
    if (fail.has(vars.cellarItemId)) {
      return {
        data: {
          updateCellarItem: {
            __typename: "NotFoundError",
            message: "Not found",
            code: "NOT_FOUND",
          },
        },
      };
    }
    return {
      data: {
        updateCellarItem: { __typename: "CellarItem", id: vars.cellarItemId },
      },
    };
  }) as unknown as Parameters<typeof moveBottles>[0];

const okEmpty = (sent: Sent[]) =>
  (async (vars: Sent) => {
    sent.push({ ...vars, input: "empty" });
    return {
      data: {
        emptyCellarItem: { __typename: "CellarItem", id: vars.cellarItemId },
      },
    };
  }) as unknown as Parameters<typeof finishBottles>[0]["empty"];

const tiles = [
  { key: "a1", name: "Demo A", bottleIds: ["a1", "a2"] },
  { key: "b1", name: "Demo B" },
];
const targets = [
  { id: "home", name: "Home" },
  { id: "basement", name: "Basement" },
];

describe("moveBottles", () => {
  test("moves every bottle of every tile, and Undo sends them back", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: true,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["home", "a1", { cellarId: "basement" }],
        ["home", "a2", { cellarId: "basement" }],
        ["home", "b1", { cellarId: "basement" }],
      ],
    );
    if (!result.ok) return;
    assert.equal(result.moved.length, 3);
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["basement", "a1", { cellarId: "home" }],
        ["basement", "a2", { cellarId: "home" }],
        ["basement", "b1", { cellarId: "home" }],
      ],
    );
  });

  test("a friend's shelf moves nothing", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: false,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("never into its own cellar, nor one that is not yours", async () => {
    const sent: Sent[] = [];
    for (const to of ["home", "someone-elses"]) {
      const result = await moveBottles(okUpdate(sent), {
        cellarId: "home",
        canEdit: true,
        bottles: tiles,
        to,
        targets,
      });
      assert.equal(result.ok, false, to);
    }
    assert.deepEqual(sent, []);
  });

  test("nothing selected, or more than 100 bottles, sends nothing", async () => {
    const sent: Sent[] = [];
    const many = Array.from({ length: MAX_BULK + 1 }, (_, i) => ({
      key: `k${i}`,
      name: `Demo ${i}`,
    }));
    for (const bottles of [[], many]) {
      const result = await moveBottles(okUpdate(sent), {
        cellarId: "home",
        canEdit: true,
        bottles,
        to: "basement",
        targets,
      });
      assert.equal(result.ok, false);
    }
    assert.deepEqual(sent, []);
  });

  test("a partial failure counts it, and Undo moves back only what moved", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent, new Set(["a2"])), {
      cellarId: "home",
      canEdit: true,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.moved, ["a1", "b1"]);
    assert.deepEqual(result.failed, ["a2"]);
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => s.cellarItemId),
      ["a1", "b1"],
    );
  });
});

describe("finishBottles", () => {
  test("finishes one bottle per tile, and Undo puts them back", async () => {
    const sent: Sent[] = [];
    const result = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: true, bottles: tiles },
    );
    assert.equal(result.ok, true);
    assert.deepEqual(
      sent.map((s) => [s.cellarItemId, s.input]),
      [
        ["a1", "empty"],
        ["b1", "empty"],
      ],
    );
    if (!result.ok) return;
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["home", "a1", { emptyAt: null }],
        ["home", "b1", { emptyAt: null }],
      ],
    );
  });

  test("a friend's shelf finishes nothing", async () => {
    const sent: Sent[] = [];
    const result = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: false, bottles: tiles },
    );
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });
});
