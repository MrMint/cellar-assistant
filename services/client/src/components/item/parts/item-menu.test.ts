import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addLabel, itemMenu } from "./item-menu";

const actions = (entries: ReturnType<typeof itemMenu>) =>
  entries.map((entry) => entry.action);

describe("itemMenu (Cellars-Pour's menu, CROSS-LOT)", () => {
  const base = {
    addLabel: "Add to Home",
    editHref: null,
    ownedBottle: false,
    canMove: false,
    canRemoveRating: false,
  };

  test("everyone gets Add to a list, the add, and Share, in that order", () => {
    assert.deepEqual(actions(itemMenu(base)), ["list", "add", "share"]);
  });

  test("no add when you have no cellar to add to", () => {
    assert.deepEqual(actions(itemMenu({ ...base, addLabel: null })), [
      "list",
      "share",
    ]);
  });

  test("the creator gets Edit details", () => {
    assert.ok(
      actions(itemMenu({ ...base, editHref: "/x/edit" })).includes("edit"),
    );
  });

  test("your bottle: Move when there is another cellar, Delete last and destructive", () => {
    const entries = itemMenu({ ...base, ownedBottle: true, canMove: true });
    assert.deepEqual(actions(entries), [
      "list",
      "add",
      "share",
      "move",
      "delete",
    ]);
    assert.equal(entries.at(-1)?.destructive, true);
  });

  test("no Move without another cellar, and never for a bottle not yours", () => {
    assert.ok(
      !actions(itemMenu({ ...base, ownedBottle: true })).includes("move"),
    );
    assert.ok(!actions(itemMenu({ ...base, canMove: true })).includes("move"));
  });

  test("rated, not owned: Remove my rating last, never beside Delete (L7)", () => {
    assert.equal(
      itemMenu({ ...base, canRemoveRating: true }).at(-1)?.action,
      "removeRating",
    );
    const owned = actions(
      itemMenu({ ...base, ownedBottle: true, canRemoveRating: true }),
    );
    assert.ok(owned.includes("delete"));
    assert.ok(!owned.includes("removeRating"));
  });

  test("no bottle in the URL but one held: Mark finished and Remove, for the next-up one (H5-46, OWNER-4)", () => {
    const entries = itemMenu({
      ...base,
      heldBottle: true,
      canFinish: true,
      canRemoveRating: true,
    });
    assert.deepEqual(entries.slice(-2), [
      { action: "finish", label: "Mark finished", last: true },
      {
        action: "delete",
        label: "Remove, added by mistake",
        last: true,
        destructive: true,
      },
    ]);
    assert.ok(!actions(entries).includes("removeRating"));
    assert.ok(
      !actions(entries).includes("move"),
      "Move still needs the bottle the URL names",
    );
  });

  test("a finished bottle can only be removed", () => {
    const entries = actions(itemMenu({ ...base, ownedBottle: true }));
    assert.ok(!entries.includes("finish"));
    assert.equal(entries.at(-1), "delete");
  });
});

describe("Add a private photo (ITM-96, V1-34)", () => {
  const base = {
    addLabel: "Add to Home",
    editHref: "/x/edit",
    ownedBottle: true,
    canMove: false,
    canRemoveRating: false,
  };
  test("holding a bottle: it comes after Share, before Edit details (the board's order)", () => {
    assert.deepEqual(actions(itemMenu({ ...base, canAddPhoto: true })), [
      "list",
      "add",
      "share",
      "photo",
      "edit",
      "delete",
    ]);
  });
  test("it says whose photo it is, so it never reads as the page's", () => {
    const entry = itemMenu({ ...base, canAddPhoto: true }).find(
      (e) => e.action === "photo",
    );
    assert.equal(entry?.label, "Add a private photo");
  });
  test("no bottle of it: no photo of it", () => {
    assert.ok(!actions(itemMenu(base)).includes("photo"));
  });
});

describe("addLabel", () => {
  test("several cellars on a bottle's page: names the page's cellar (ITM-19)", () => {
    const two = [
      { id: "a", name: "Home Cellar" },
      { id: "b", name: "Garage" },
    ];
    assert.equal(addLabel(two, 2, "b"), "Add another to Garage");
    assert.equal(addLabel(two, 0, "a"), "Add to Home Cellar");
    // A page cellar you cannot add to names nothing.
    assert.equal(addLabel(two, 1, "zzz"), "Add another bottle");
  });
  test("names the one cellar, and says another when you hold one", () => {
    assert.equal(addLabel([{ id: "c", name: "Home" }], 0), "Add to Home");
    assert.equal(
      addLabel([{ id: "c", name: "Home" }], 2),
      "Add another to Home",
    );
  });
  test("several cellars: the plain verb", () => {
    const two = [
      { id: "a", name: "Home" },
      { id: "b", name: "Garage" },
    ];
    assert.equal(addLabel(two, 0), "Add to cellar");
    assert.equal(addLabel(two, 1), "Add another bottle");
  });
  test("none: no add", () => {
    assert.equal(addLabel([], 0), null);
  });
});
