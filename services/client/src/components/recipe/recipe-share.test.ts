/**
 * F-108: who a recipe share link opens for. A friends-only recipe opens for
 * its author's friends, so only the author may be told "your friends".
 * H5-123 (LST-65): the sheet is titled "Share", so the line under it no
 * longer repeats "Share ·"; it says who opens the link, in the board's words.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RecipeShareBlockedBody,
  recipeKindWord,
  recipeShareBlocked,
  recipeShareSubtitle,
} from "./RecipeShare";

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

describe("recipe Share on a draft or private recipe (F-191)", () => {
  test("a draft draws Still a draft with Edit recipe, not a toast", () => {
    const blocked = recipeShareBlocked({
      recipeId: "r1",
      privacy: "PUBLIC",
      isDraft: true,
      isOwner: true,
    });
    assert.equal(blocked?.title, "Still a draft");
    assert.deepEqual(blocked?.action, {
      label: "Edit recipe",
      href: "/recipes/r1/edit",
    });
  });

  test("a private recipe draws Only you can see it with Who sees it", () => {
    const blocked = recipeShareBlocked({
      recipeId: "r1",
      privacy: "PRIVATE",
      isOwner: true,
    });
    assert.equal(blocked?.title, "Only you can see it");
    assert.equal(blocked?.action.label, "Who sees it");
    assert.equal(blocked?.glyph, "lock");
  });

  test("a shareable recipe, or someone else's, is not blocked", () => {
    assert.equal(
      recipeShareBlocked({ recipeId: "r1", privacy: "FRIENDS", isOwner: true }),
      null,
    );
    assert.equal(
      recipeShareBlocked({
        recipeId: "r1",
        privacy: "PRIVATE",
        isOwner: false,
      }),
      null,
    );
  });

  test("the body is a status with one primary that goes to the editor", () => {
    const blocked = recipeShareBlocked({
      recipeId: "r1",
      isDraft: true,
      isOwner: true,
    });
    assert.ok(blocked);
    const html = renderToStaticMarkup(
      createElement(RecipeShareBlockedBody, { blocked }),
    );
    assert.match(html, /role="status"/);
    assert.match(html, /Still a draft/);
    assert.match(html, /href="\/recipes\/r1\/edit"[^>]*>Edit recipe</);
  });
});
