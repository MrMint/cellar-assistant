/**
 * The nine decision seams' deciders, one setter and one getter each.
 *
 * One pair per seam rather than one generic getter, on purpose: the
 * model-backed-fields analysis (`services/api/src/model-backed-fields.test.ts`)
 * follows a seam "through the getter beside its setter", so a shared getter
 * would hide every seam from it.
 *
 * Each starts {@link unconfiguredDecider}: with `GOOGLE_AI_API_KEY` unset
 * nothing is installed, and a call throws `AI_UNCONFIGURED` naming the seam
 * (L5: unconfigured is not failure, and never an empty answer).
 * `installAI` replaces them with metered deciders (`DECISION_SEAMS`,
 * `./ai/decision-install.ts`).
 */
import { ConflictError } from "@cellar-assistant/contracts";
import type { DecisionSeam, MeteredDecider } from "./ai/decider-types.ts";

/** No decider: a `ConflictError` naming the fix, never an answer. */
export const unconfiguredDecider =
  (seam: DecisionSeam): MeteredDecider =>
  () => ({
    name: "gemini-decisions",
    decide: async () => {
      throw new ConflictError(
        `no decider is configured, so ${seam} cannot be asked — ` +
          "GOOGLE_AI_API_KEY is unset, and `gemini-decision-1` runs only on an " +
          "AI Studio key. See services/actors/README.md.",
        "AI_UNCONFIGURED",
      );
    },
  });

let photo: MeteredDecider = unconfiguredDecider("photo_decision");

export const setPhotoDecider = (next: MeteredDecider): void => {
  photo = next;
};

export const getPhotoDecider = (): MeteredDecider => photo;

let label: MeteredDecider = unconfiguredDecider("label_decision");

export const setLabelDecider = (next: MeteredDecider): void => {
  label = next;
};

export const getLabelDecider = (): MeteredDecider => label;

let suggestion: MeteredDecider = unconfiguredDecider("suggestion_decision");

export const setSuggestionDecider = (next: MeteredDecider): void => {
  suggestion = next;
};

export const getSuggestionDecider = (): MeteredDecider => suggestion;

let menuMatch: MeteredDecider = unconfiguredDecider("menu_match_decision");

export const setMenuMatchDecider = (next: MeteredDecider): void => {
  menuMatch = next;
};

export const getMenuMatchDecider = (): MeteredDecider => menuMatch;

let placeReview: MeteredDecider = unconfiguredDecider("place_review_decision");

export const setPlaceReviewDecider = (next: MeteredDecider): void => {
  placeReview = next;
};

export const getPlaceReviewDecider = (): MeteredDecider => placeReview;

let flavourTag: MeteredDecider = unconfiguredDecider("flavour_tag_decision");

export const setFlavourTagDecider = (next: MeteredDecider): void => {
  flavourTag = next;
};

export const getFlavourTagDecider = (): MeteredDecider => flavourTag;

let flavourProfile: MeteredDecider = unconfiguredDecider(
  "flavour_profile_decision",
);

export const setFlavourProfileDecider = (next: MeteredDecider): void => {
  flavourProfile = next;
};

export const getFlavourProfileDecider = (): MeteredDecider => flavourProfile;

let duplicate: MeteredDecider = unconfiguredDecider("duplicate_decision");

export const setDuplicateDecider = (next: MeteredDecider): void => {
  duplicate = next;
};

export const getDuplicateDecider = (): MeteredDecider => duplicate;

let recipe: MeteredDecider = unconfiguredDecider("recipe_decision");

export const setRecipeDecider = (next: MeteredDecider): void => {
  recipe = next;
};

export const getRecipeDecider = (): MeteredDecider => recipe;
