/**
 * The decision-backed `flavour_tags` seam, asking `flavour_tag_decision`.
 *
 * A stub until `verifiers` fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { FlavourTagSuggester } from "../../flavour-tags.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const flavourTagsDecision: DecisionBuilder<FlavourTagSuggester> = () =>
  null;
