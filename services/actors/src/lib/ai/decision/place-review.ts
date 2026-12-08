/**
 * The decision-backed `place_review` seam, asking `place_review_decision`.
 *
 * A stub until `verifiers` fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { PlaceReviewer } from "../../place-review.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const placeReviewDecision: DecisionBuilder<PlaceReviewer> = () => null;
