/**
 * DSA-91, Cellars-desktop `item-bottle`: "This bottle"'s Move. It offers
 * only your other cellars, never a finished bottle, and its write cannot
 * land anywhere else.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { moveFromDialog, thisBottleMoveTargets } from "./ThisBottleDialog";

const cellars = [
  { id: "home", name: "Home" },
  { id: "office", name: "Office" },
];
const bottle = { id: "b1", cellarId: "home", emptyAt: null };

describe("This bottle's Move", () => {
  test("offers your other cellars, not the bottle's own", () => {
    assert.deepEqual(thisBottleMoveTargets(cellars, bottle), [
      { id: "office", name: "Office" },
    ]);
  });

  test("a finished bottle offers no move", () => {
    assert.deepEqual(
      thisBottleMoveTargets(cellars, { ...bottle, emptyAt: "2026-01-01" }),
      [],
    );
  });

  test("a move to a cellar that is not one of yours sends nothing", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return { data: undefined, error: undefined } as never;
    };
    const result = await moveFromDialog(update, {
      bottle,
      to: "someone-elses",
      cellars,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("a move of a finished bottle sends nothing", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return { data: undefined, error: undefined } as never;
    };
    const result = await moveFromDialog(update, {
      bottle: { ...bottle, emptyAt: "2026-01-01" },
      to: "office",
      cellars,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("a move to one of your other cellars sends the bottle's cellar", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return {
        data: { updateCellarItem: { __typename: "CellarItem" } },
        error: undefined,
      } as never;
    };
    const result = await moveFromDialog(update, {
      bottle,
      to: "office",
      cellars,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(sent, [
      { cellarId: "home", cellarItemId: "b1", input: { cellarId: "office" } },
    ]);
  });
});
