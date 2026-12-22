/**
 * C2's item-page writes, each with the wrong write it must never make:
 *
 * - Move (MC-move, L13): only the owner of the bottle, only into a cellar the
 *   page offered (yours or co-owned), never "into" the cellar it is in. The
 *   call names the bottle's own cellar as the source and the target in
 *   `input.cellarId`; Undo moves it back.
 * - Remove my rating (L7): only for an item you rated and do not own a
 *   bottle of; it deletes your own review by its id, and Undo re-creates it
 *   with the same score and note.
 * - Check in: only your own bottle that is not finished; Undo removes
 *   exactly the entry the check-in minted.
 * - Save the edit form (F-162, H-128): `confirmedFields` names, in the
 *   server's own words, only the guesses the person settled.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  canRemoveMyRating,
  checkInBottle,
  confirmedFields,
  finishBottle,
  moveBottle,
  movedNote,
  moveTargets,
  openBottle,
  removeBottle,
  removeMyRating,
} from "./item-writes";

type Call = { name: string; variables: Record<string, unknown> };

const recorder = (
  answer: (name: string) => unknown = (name) => ({ __typename: name }),
) => {
  const calls: Call[] = [];
  const exec =
    (name: string, field: string) =>
    async (variables: Record<string, unknown>) => {
      calls.push({ name, variables });
      return { data: { [field]: answer(name) } };
    };
  return { calls, exec };
};

const cellars = [
  { id: "c-home", name: "Home" },
  { id: "c-garage", name: "Garage" },
];
const bottle = { id: "b-1", cellarId: "c-home", isOwner: true };

describe("moveTargets", () => {
  test("offers your other cellars, never the one the bottle is in", () => {
    assert.deepEqual(moveTargets(cellars, "c-home"), [
      { id: "c-garage", name: "Garage" },
    ]);
  });
});

describe("moveBottle", () => {
  test("moves your bottle into one of your other cellars, and Undo moves it back", async () => {
    const { calls, exec } = recorder(() => ({ __typename: "CellarItem" }));
    const result = await moveBottle(exec("move", "updateCellarItem"), {
      bottle,
      to: "c-garage",
      targets: moveTargets(cellars, bottle.cellarId),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(calls[0]?.variables, {
      cellarId: "c-home",
      cellarItemId: "b-1",
      input: { cellarId: "c-garage" },
    });
    assert.ok(result.ok);
    await result.undo();
    assert.deepEqual(calls[1]?.variables, {
      cellarId: "c-garage",
      cellarItemId: "b-1",
      input: { cellarId: "c-home" },
    });
  });

  test("refuses a bottle that is not yours, and writes nothing", async () => {
    const { calls, exec } = recorder();
    const result = await moveBottle(exec("move", "updateCellarItem"), {
      bottle: { ...bottle, isOwner: false },
      to: "c-garage",
      targets: moveTargets(cellars, bottle.cellarId),
    });
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });

  test("refuses a cellar the page did not offer (someone else's), and writes nothing", async () => {
    const { calls, exec } = recorder();
    const result = await moveBottle(exec("move", "updateCellarItem"), {
      bottle,
      to: "c-strangers",
      targets: moveTargets(cellars, bottle.cellarId),
    });
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });

  test("refuses the cellar it is already in", async () => {
    const { calls, exec } = recorder();
    const result = await moveBottle(exec("move", "updateCellarItem"), {
      bottle,
      to: "c-home",
      targets: cellars,
    });
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });

  test("says what the API refused", async () => {
    const { exec } = recorder(() => ({
      __typename: "ForbiddenError",
      message: "Not your cellar",
    }));
    const result = await moveBottle(exec("move", "updateCellarItem"), {
      bottle,
      to: "c-garage",
      targets: moveTargets(cellars, bottle.cellarId),
    });
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.message, "Not your cellar");
  });
});

describe("moveBottle and the shelf spot (CELLAR-4)", () => {
  const placed = { ...bottle, location: "Rack A" };
  const move = (exec: ReturnType<typeof recorder>["exec"]) =>
    moveBottle(exec("move", "updateCellarItem"), {
      bottle: placed,
      to: "c-garage",
      targets: moveTargets(cellars, bottle.cellarId),
    });

  test("Undo moves it back with the spot the move cleared, in one write", async () => {
    const { calls, exec } = recorder(() => ({ __typename: "CellarItem" }));
    const result = await move(exec);
    assert.ok(result.ok);
    assert.deepEqual(await result.undo(), { ok: true });
    assert.deepEqual(
      calls.slice(1).map((call) => call.variables),
      [
        {
          cellarId: "c-garage",
          cellarItemId: "b-1",
          input: { cellarId: "c-home", location: "Rack A" },
        },
      ],
    );
  });

  test("a move back that is refused says so", async () => {
    let refuse = false;
    const { calls, exec } = recorder(() =>
      refuse
        ? { __typename: "ForbiddenError", message: "Not your cellar" }
        : { __typename: "CellarItem" },
    );
    const result = await move(exec);
    assert.ok(result.ok);
    refuse = true;
    assert.equal((await result.undo()).ok, false);
    assert.equal(calls.length, 2);
  });

  test("the toast says the spot was cleared, and nothing when there was none", () => {
    assert.equal(movedNote("Rack A"), "“Rack A” was cleared.");
    assert.equal(movedNote(null), undefined);
  });
});

describe("finishBottle (OWNER-4, ITEM-6)", () => {
  const mine = { ...bottle, emptyAt: null };
  const at = "2026-12-22T18:00:00.000Z";
  /** What `emptyCellarItem` answers: finishing a sealed one opens it too. */
  const finished =
    (openAt: string, levelBeforeEmpty?: number | null) => () => ({
      __typename: "CellarItem",
      openAt,
      emptyAt: at,
      levelBeforeEmpty,
    });
  const deps = (exec: ReturnType<typeof recorder>["exec"]) => ({
    empty: exec("empty", "emptyCellarItem"),
    update: exec("update", "updateCellarItem"),
  });

  test("a sealed bottle finishes in one write, and Undo seals it again", async () => {
    const { calls, exec } = recorder(finished(at));
    const result = await finishBottle(deps(exec), mine);
    assert.ok(result.ok);
    assert.deepEqual(calls, [
      {
        name: "empty",
        variables: { cellarId: "c-home", cellarItemId: "b-1" },
      },
    ]);
    await result.undo();
    assert.deepEqual(calls[1]?.variables.input, {
      emptyAt: null,
      openAt: null,
    });
  });

  test("VJ-1: Undo leaves the level to the server, and an open one open", async () => {
    // The page may have read it sealed and full: a co-owner poured since.
    const { calls, exec } = recorder(finished("2026-12-22T17:00:00.000Z"));
    const result = await finishBottle(deps(exec), mine);
    assert.ok(result.ok);
    await result.undo();
    assert.deepEqual(calls[1]?.variables.input, { emptyAt: null });
  });

  test("R-255: finished from 0, Undo names 0; from any other level, none", async () => {
    for (const [kept, input] of [
      [null, { emptyAt: null, percentageRemaining: 0 }],
      [40, { emptyAt: null }],
    ] as const) {
      const { calls, exec } = recorder(
        finished("2026-12-22T17:00:00.000Z", kept),
      );
      const result = await finishBottle(deps(exec), mine);
      assert.ok(result.ok);
      await result.undo();
      assert.deepEqual(calls[1]?.variables.input, input);
    }
  });

  test("refuses someone else's bottle and a finished one, and writes nothing", async () => {
    const { calls, exec } = recorder();
    for (const wrong of [
      { ...mine, isOwner: false },
      { ...mine, emptyAt: "2026-12-02T18:00:00Z" },
    ]) {
      assert.equal((await finishBottle(deps(exec), wrong)).ok, false);
    }
    assert.equal(calls.length, 0);
  });
});

describe("removeBottle (OWNER-4)", () => {
  const before = { cellarId: "c-home", id: "b-1" } as never;
  const deps = (
    exec: ReturnType<typeof recorder>["exec"],
    read: () => Promise<typeof before | null> = async () => before,
  ) => ({
    read,
    remove: exec("remove", "removeItemFromCellar"),
    restore: exec("restore", "restoreCellarItem"),
  });

  test("removes that bottle, and Undo restores the row read before", async () => {
    const { calls, exec } = recorder((name) => ({
      __typename: name === "remove" ? "RemovedCellarItem" : "CellarItem",
    }));
    const result = await removeBottle(deps(exec), bottle);
    assert.ok(result.ok);
    assert.deepEqual(await result.undo(), { ok: true });
    assert.deepEqual(calls, [
      {
        name: "remove",
        variables: { cellarId: "c-home", cellarItemId: "b-1" },
      },
      { name: "restore", variables: before },
    ]);
  });

  test("refuses someone else's bottle, and one it could not read first", async () => {
    const { calls, exec } = recorder();
    const theirs = await removeBottle(deps(exec), {
      ...bottle,
      isOwner: false,
    });
    const unread = await removeBottle(
      deps(exec, async () => null),
      bottle,
    );
    assert.equal(theirs.ok, false);
    assert.equal(unread.ok, false);
    assert.equal(calls.length, 0);
  });

  test("says what the API refused", async () => {
    const { exec } = recorder(() => ({
      __typename: "ForbiddenError",
      message: "Not your cellar",
    }));
    const result = await removeBottle(deps(exec), bottle);
    assert.ok(!result.ok);
    assert.equal(result.message, "Not your cellar");
  });
});

const review = { id: "r-mine", score: 4.5, text: '{"root":"note"}' };

describe("canRemoveMyRating", () => {
  test("only for an item you rated and own no bottle of", () => {
    assert.equal(
      canRemoveMyRating({ myReview: review, ownsBottle: false }),
      true,
    );
    assert.equal(
      canRemoveMyRating({ myReview: review, ownsBottle: true }),
      false,
    );
    assert.equal(
      canRemoveMyRating({ myReview: null, ownsBottle: false }),
      false,
    );
  });
});

describe("removeMyRating", () => {
  test("deletes your own review by its id; Undo re-creates it under the same id, score and note (F-148)", async () => {
    const { calls, exec } = recorder((name) =>
      name === "delete"
        ? { __typename: "DeletedItemReview", id: "r-mine" }
        : { __typename: "ItemReview", id: "r-new" },
    );
    const result = await removeMyRating(
      {
        deleteReview: exec("delete", "deleteItemReview"),
        addReview: exec("add", "addItemReview"),
      },
      { itemId: "i-1", type: "BEER", myReview: review, ownsBottle: false },
    );
    assert.ok(result.ok);
    assert.deepEqual(calls[0], {
      name: "delete",
      variables: { itemId: "i-1", type: "BEER", reviewId: "r-mine" },
    });
    const undone = await result.undo();
    assert.equal(undone.ok, true);
    assert.deepEqual(calls[1], {
      name: "add",
      variables: {
        itemId: "i-1",
        type: "BEER",
        input: { reviewId: "r-mine", score: 4.5, text: '{"root":"note"}' },
      },
    });
  });

  test("Undo keeps a review with no note as one with no note", async () => {
    const { calls, exec } = recorder((name) =>
      name === "delete"
        ? { __typename: "DeletedItemReview", id: "r-mine" }
        : { __typename: "ItemReview", id: "r-new" },
    );
    const result = await removeMyRating(
      {
        deleteReview: exec("delete", "deleteItemReview"),
        addReview: exec("add", "addItemReview"),
      },
      {
        itemId: "i-1",
        type: "BEER",
        myReview: { ...review, text: null },
        ownsBottle: false,
      },
    );
    assert.ok(result.ok);
    await result.undo();
    assert.deepEqual(calls[1]?.variables.input, {
      reviewId: "r-mine",
      score: 4.5,
    });
  });

  test("refuses an item you own a bottle of (Delete is the way), and writes nothing", async () => {
    const { calls, exec } = recorder();
    const result = await removeMyRating(
      {
        deleteReview: exec("delete", "deleteItemReview"),
        addReview: exec("add", "addItemReview"),
      },
      { itemId: "i-1", type: "BEER", myReview: review, ownsBottle: true },
    );
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });

  test("refuses when you have no rating, and writes nothing", async () => {
    const { calls, exec } = recorder();
    const result = await removeMyRating(
      {
        deleteReview: exec("delete", "deleteItemReview"),
        addReview: exec("add", "addItemReview"),
      },
      { itemId: "i-1", type: "BEER", myReview: null, ownsBottle: false },
    );
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });
});

describe("checkInBottle", () => {
  const open = {
    id: "b-1",
    cellarId: "c-home",
    isOwner: true,
    emptyAt: null,
  };

  test("checks in to your open bottle with a minted id; Undo deletes that entry alone", async () => {
    const { calls, exec } = recorder((name) =>
      name === "checkIn"
        ? { __typename: "CheckIn", id: "k-1" }
        : { __typename: "DeletedDrinkLogPayload" },
    );
    const result = await checkInBottle(
      {
        checkIn: exec("checkIn", "checkIn"),
        deleteLog: exec("deleteLog", "deleteDrinkLog"),
        newId: () => "k-1",
      },
      open,
    );
    assert.ok(result.ok);
    assert.deepEqual(calls[0]?.variables, {
      cellarId: "c-home",
      cellarItemId: "b-1",
      checkInId: "k-1",
    });
    await result.undo();
    assert.deepEqual(calls[1]?.variables, { id: "k-1" });
  });

  test("refuses someone else's bottle and a finished one, writing nothing", async () => {
    const { calls, exec } = recorder();
    const deps = {
      checkIn: exec("checkIn", "checkIn"),
      deleteLog: exec("deleteLog", "deleteDrinkLog"),
    };
    assert.equal(
      (await checkInBottle(deps, { ...open, isOwner: false })).ok,
      false,
    );
    assert.equal(
      (await checkInBottle(deps, { ...open, emptyAt: "2026-01-01T00:00:00Z" }))
        .ok,
      false,
    );
    assert.equal(calls.length, 0);
  });
});

describe("confirmedFields (F-162, H-128)", () => {
  test("names the guesses settled in the form, in the server's own words", () => {
    assert.deepEqual(
      confirmedFields(
        ["name", "brandName", "alcohol_content_percentage", "region"],
        new Set(["attributes.alcoholContentPercentage", "brandName"]),
      ),
      ["brandName", "alcohol_content_percentage"],
    );
  });

  test("nothing settled, or a settled field that was never a guess, sends none", () => {
    assert.deepEqual(confirmedFields(["name"], new Set()), []);
    assert.deepEqual(
      confirmedFields(["name"], new Set(["attributes.region"])),
      [],
    );
  });
});

describe("openBottle (RA-14 Open one, ITM-27)", () => {
  const sealedBottle = {
    id: "b-1",
    cellarId: "c-home",
    isOwner: true,
    openAt: null,
    emptyAt: null,
  };
  const deps = (exec: ReturnType<typeof recorder>["exec"]) => ({
    open: exec("open", "openCellarItem"),
    update: exec("update", "updateCellarItem"),
  });

  test("opens your sealed bottle in its own cellar; Undo clears the open stamp", async () => {
    const { calls, exec } = recorder(() => ({ __typename: "CellarItem" }));
    const result = await openBottle(deps(exec), sealedBottle);
    assert.ok(result.ok);
    assert.deepEqual(calls, [
      { name: "open", variables: { cellarId: "c-home", cellarItemId: "b-1" } },
    ]);
    const undone = await result.undo();
    assert.ok(undone.ok);
    assert.deepEqual(calls[1], {
      name: "update",
      variables: {
        cellarId: "c-home",
        cellarItemId: "b-1",
        input: { openAt: null },
      },
    });
  });

  test("refuses, sending nothing, a bottle that is not yours, open, or finished", async () => {
    for (const wrong of [
      { ...sealedBottle, isOwner: false },
      { ...sealedBottle, openAt: "2026-12-01T00:00:00Z" },
      { ...sealedBottle, emptyAt: "2026-12-01T00:00:00Z" },
    ]) {
      const { calls, exec } = recorder();
      const result = await openBottle(deps(exec), wrong);
      assert.equal(result.ok, false);
      assert.equal(calls.length, 0);
    }
  });

  test("a refusal from the server is shown, with no Undo", async () => {
    const { exec } = recorder(() => ({
      __typename: "ForbiddenError",
      message: "Not your cellar",
    }));
    const result = await openBottle(deps(exec), sealedBottle);
    assert.deepEqual(result, { ok: false, message: "Not your cellar" });
  });
});
