/**
 * The decision-backed `place_review` seam, asking `place_review_decision`.
 *
 * A stub, final for the decisions build: its gate, P6, failed on 2026-12-07
 * (L47). Accuracy was below today's reviewer at every floor, and a
 * duplicate-suspected listing was approved at every floor. It returns `null`,
 * so `installSeams` keeps today's generative place review (L5, L11), and the
 * decider's key changes nothing here. The numbers are in
 * `src/eval/models/README.md` § "P6 · place review".
 */
import type { PlaceReviewer } from "../../place-review.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const placeReviewDecision: DecisionBuilder<PlaceReviewer> = () => null;
