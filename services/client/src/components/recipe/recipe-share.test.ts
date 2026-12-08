/**
 * F-108: who a recipe share link opens for. A friends-only recipe opens for
 * its author's friends, so only the author may be told "your friends".
 * H5-123 (LST-65): the sheet is titled "Share", so the line under it no
 * longer repeats "Share ·"; it says who opens the link, in the board's words.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { recipeKindWord, recipeShareSubtitle } from "./RecipeShare";

describe("recipeShareSubtitle", () => {
  test("public: anyone with the link", () => {
    assert.equal(recipeShareSubtitle("PUBLIC"), "Anyone with the link");
  });

  test("friends-only, shared by its author: your friends", () => {
    assert.equal(
      recipeShareSubtitle("FRIENDS", { isOwner: true }),
      "Your friends can open the link",
    );
  });

  test("friends-only, shared by someone else: the author's friends", () => {
    assert.equal(
      recipeShareSubtitle("FRIENDS", { isOwner: false, authorName: "Sam" }),
      "Sam’s friends can open the link",
    );
    assert.equal(
      recipeShareSubtitle("FRIENDS", { isOwner: false }),
      "The author’s friends can open the link",
    );
  });
});

describe("recipeKindWord", () => {
  test("the preview card's kicker", () => {
    assert.equal(recipeKindWord("cocktail"), "Cocktail");
    assert.equal(recipeKindWord("food"), "Food");
    assert.equal(recipeKindWord(undefined), "Recipe");
  });
});
