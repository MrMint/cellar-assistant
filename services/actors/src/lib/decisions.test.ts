/**
 * The nine decider slots: each starts unconfigured and says so, and each
 * setter fills its own getter and no other.
 *
 *   bun run --bun vitest run src/lib/decisions.test.ts
 */
import type { ActorError, Ctx } from "@cellar-assistant/contracts";
import { ConflictError } from "@cellar-assistant/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { DecisionSeam } from "../actors/budget-actor.ts";
import { DECISION_SEAM_NAMES } from "../actors/budget-actor.ts";
import type { MeteredDecider } from "./ai/decider-types.ts";
import { DECISION_SEAMS } from "./ai/decision-install.ts";
import {
  getDuplicateDecider,
  getFlavourProfileDecider,
  getFlavourTagDecider,
  getLabelDecider,
  getMenuMatchDecider,
  getPhotoDecider,
  getPlaceReviewDecider,
  getRecipeDecider,
  getSuggestionDecider,
  unconfiguredDecider,
} from "./decisions.ts";

const ctx: Ctx = { viewerId: null, kind: "system", requestId: "r-1" };

const GETTERS: Readonly<Record<DecisionSeam, () => MeteredDecider>> = {
  photo_decision: getPhotoDecider,
  label_decision: getLabelDecider,
  suggestion_decision: getSuggestionDecider,
  menu_match_decision: getMenuMatchDecider,
  place_review_decision: getPlaceReviewDecider,
  flavour_tag_decision: getFlavourTagDecider,
  flavour_profile_decision: getFlavourProfileDecider,
  duplicate_decision: getDuplicateDecider,
  recipe_decision: getRecipeDecider,
};

const reset = () => {
  for (const seam of DECISION_SEAM_NAMES) {
    DECISION_SEAMS[seam].install(unconfiguredDecider(seam));
  }
};

afterEach(reset);

describe("decider slots", () => {
  it("every unconfigured slot throws AI_UNCONFIGURED naming its seam", async () => {
    reset();
    for (const seam of DECISION_SEAM_NAMES) {
      const error = await GETTERS[seam]()(ctx)
        .decide({ input: [], questions: {} })
        .catch((e: unknown) => e);
      expect(error, seam).toBeInstanceOf(ConflictError);
      expect((error as ActorError).reason, seam).toBe("AI_UNCONFIGURED");
      expect((error as Error).message, seam).toContain(seam);
    }
  });

  it("each DECISION_SEAMS row fills its own getter and no other", () => {
    for (const seam of DECISION_SEAM_NAMES) {
      reset();
      const mine: MeteredDecider = () => ({
        name: "gemini-decisions",
        decide: async () => ({ answers: {}, inputTokens: 0, model: seam }),
      });
      DECISION_SEAMS[seam].install(mine);
      for (const other of DECISION_SEAM_NAMES) {
        expect(GETTERS[other]() === mine, `${seam} -> ${other}`).toBe(
          other === seam,
        );
      }
    }
  });
});
