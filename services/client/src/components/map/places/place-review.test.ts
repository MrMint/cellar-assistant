import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  isReviewStatus,
  isUnshared,
  REVIEW_POLL_LIMIT_MS,
  reviewBadge,
  reviewExplanation,
  reviewVerdictNotice,
  shouldPollReview,
  UNDER_REVIEW_LINE,
  visibleSuggestions,
} from "./place-review";

describe("one wording for a place under review (F-57)", () => {
  test("the line is the canonical one, and every surface reads it", () => {
    assert.equal(UNDER_REVIEW_LINE, "Only you see it until it\u2019s checked.");
    assert.equal(reviewExplanation("PENDING", null), UNDER_REVIEW_LINE);
    for (const file of ["PlaceDetailsContent.tsx", "CreatePlaceForm.tsx"]) {
      const source = readFileSync(join(import.meta.dirname, file), "utf8");
      assert.ok(source.includes("UNDER_REVIEW_LINE"), file);
      assert.doesNotMatch(source, /Only you can see (it|this place) until/);
    }
  });
});

describe("review status (X27 / D28)", () => {
  test("only the two creator-only states are unshared", () => {
    assert.equal(isUnshared("PENDING"), true);
    assert.equal(isUnshared("REJECTED"), true);
    assert.equal(isUnshared("APPROVED"), false);
    assert.equal(isUnshared(null), false);
    assert.equal(isUnshared(undefined), false);
  });

  test("isReviewStatus is the three enum values and nothing else", () => {
    for (const value of ["PENDING", "APPROVED", "REJECTED"]) {
      assert.equal(isReviewStatus(value), true);
    }
    for (const value of ["pending", "", null, undefined, 1]) {
      assert.equal(isReviewStatus(value), false);
    }
  });

  test("a shared place carries no badge", () => {
    assert.equal(reviewBadge("APPROVED"), null);
    assert.equal(reviewBadge(null), null);
  });

  test("pending and rejected say so in words, and say who can see them", () => {
    const pending = reviewBadge("PENDING");
    assert.equal(pending?.label, "Under review");
    assert.equal(pending?.tone, "pending");
    // F-72: the badge's spoken words are the card's line, not their own.
    assert.equal(pending?.description, `Under review. ${UNDER_REVIEW_LINE}`);
    const rejected = reviewBadge("REJECTED");
    assert.equal(rejected?.label, "Not approved");
    assert.equal(rejected?.tone, "rejected");
    assert.match(rejected?.description ?? "", /only you/i);
  });

  test("a rejection is the reviewer's short reason alone, or a plain fallback (PLC-43)", () => {
    assert.equal(
      reviewExplanation("REJECTED", "Looks like a private residence."),
      "Looks like a private residence.",
    );
    assert.equal(
      reviewExplanation("REJECTED", "   "),
      "We couldn’t confirm this place.",
    );
    assert.equal(
      reviewExplanation("PENDING", null),
      "Only you see it until it’s checked.",
    );
  });
});

describe("waiting for the verdict", () => {
  test("polls a pending place, for a bounded time, and nothing else", () => {
    assert.equal(shouldPollReview("PENDING", 0, 1_000), true);
    assert.equal(
      shouldPollReview("PENDING", 0, REVIEW_POLL_LIMIT_MS + 1),
      false,
    );
    assert.equal(shouldPollReview("APPROVED", 0, 1_000), false);
    assert.equal(shouldPollReview("REJECTED", 0, 1_000), false);
  });

  test("announces only a verdict landing on a place that was pending", () => {
    assert.deepEqual(reviewVerdictNotice("PENDING", "APPROVED"), {
      message: "Approved — it's on the map for everyone",
      tone: "success",
    });
    assert.equal(reviewVerdictNotice("PENDING", "REJECTED")?.tone, "error");
    assert.equal(reviewVerdictNotice("PENDING", "PENDING"), null);
    assert.equal(reviewVerdictNotice(undefined, "APPROVED"), null);
    assert.equal(reviewVerdictNotice("REJECTED", "APPROVED"), null);
  });
});

describe("also tagged as …", () => {
  test("drops what the place has, what was just taken, and repeats", () => {
    assert.deepEqual(
      visibleSuggestions(
        ["cocktail_bar", "wine_bar", "restaurant", "cocktail_bar", "pub"],
        ["wine_bar"],
        new Set(["pub"]),
      ),
      ["cocktail_bar", "restaurant"],
    );
    assert.deepEqual(visibleSuggestions([], ["bar"], new Set()), []);
  });
});
