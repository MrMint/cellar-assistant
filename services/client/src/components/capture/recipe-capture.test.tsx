/**
 * Recipe capture's two rules as data: a cap refusal is said once, never as a
 * retry loop (FR-8, F-16), and a routed photo is read at once only when
 * recipe reading is offered (F-17, CC-6).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ChefHat, ScrollText } from "lucide-react";
import { MenuKind, RecipeKind } from "@/components/app/icons";
import {
  isCapRefusal,
  readsRoutedPhoto,
  recipeReadCapped,
} from "./RecipeCapture";

// The server's sentences (`services/api/src/schema/failure-summary.ts`).
const USER_CAP =
  "Your allowance for AI processing is used up for now. It frees up on its own; try again a little later.";
const SERVICE_BUDGET =
  "The allowance for AI processing is used up for now. Try again later.";
const UNCLASSIFIED =
  "Processing did not finish. It is retried automatically; start a new one if it does not clear.";
const RETRYING =
  "That attempt did not complete and is being retried automatically. Check back shortly.";

const running = (lastError: string | null) =>
  ({
    kind: "running",
    jobId: "job-1",
    stage: "EXTRACT",
    attempts: 2,
    lastError,
    cancelRequested: false,
  }) as const;

describe("FR-8: a cap refusal is final and said once (F-16)", () => {
  test("both allowance sentences are cap refusals", () => {
    assert.equal(isCapRefusal(USER_CAP), true);
    assert.equal(isCapRefusal(SERVICE_BUDGET), true);
  });

  test("a refused start, worded by aiOutcome, is a cap refusal", () => {
    assert.equal(isCapRefusal("You can try again a little later."), true);
    assert.equal(
      isCapRefusal("AI features are paused for now. Try again later."),
      true,
    );
  });

  test("a transient failure is not", () => {
    for (const text of [UNCLASSIFIED, RETRYING, null, undefined, ""]) {
      assert.equal(isCapRefusal(text), false);
    }
  });

  test("a running job retrying on the cap is capped; one retrying on a blip is not", () => {
    assert.equal(recipeReadCapped(running(USER_CAP)), true);
    assert.equal(recipeReadCapped(running(RETRYING)), false);
    assert.equal(recipeReadCapped(running(null)), false);
  });

  test("a failed start on the cap is capped; other phases are not", () => {
    assert.equal(
      recipeReadCapped({ kind: "failed", reason: SERVICE_BUDGET }),
      true,
    );
    assert.equal(
      recipeReadCapped({ kind: "failed", reason: "The photo was rejected." }),
      false,
    );
    assert.equal(recipeReadCapped({ kind: "uploading" }), false);
    assert.equal(recipeReadCapped({ kind: "idle" }), false);
  });
});

describe("F-17: a routed photo is read only when reading is offered", () => {
  const photo = "data:image/png;base64,AAAA";

  test("routed here with reading on: read at once", () => {
    assert.equal(
      readsRoutedPhoto({ readNow: true, initialPhoto: photo, canRead: true }),
      true,
    );
  });

  test("routed here with reading off: nothing is uploaded or started", () => {
    assert.equal(
      readsRoutedPhoto({ readNow: true, initialPhoto: photo, canRead: false }),
      false,
    );
  });

  test("a carried photo the router did not send waits for the person", () => {
    assert.equal(
      readsRoutedPhoto({ readNow: false, initialPhoto: photo, canRead: true }),
      false,
    );
    assert.equal(
      readsRoutedPhoto({
        readNow: true,
        initialPhoto: undefined,
        canRead: true,
      }),
      false,
    );
  });
});

describe("F-20: the capture kinds' own glyphs (H-9)", () => {
  test("a recipe is the chef's hat, a menu a page of lines", () => {
    assert.equal(RecipeKind, ChefHat);
    assert.equal(MenuKind, ScrollText);
  });
});
