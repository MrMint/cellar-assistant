/**
 * The decision-backed `recipe_photo` seam, asking `recipe_decision`.
 *
 * A stub until a later stream (E.4, gated on P10) fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { RecipePhotoExtractor } from "../../recipe-photo-ai.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const recipePhotoDecision: DecisionBuilder<RecipePhotoExtractor> = () =>
  null;
