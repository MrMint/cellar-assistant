/**
 * The decision-backed `item_suggestions` seam, asking `suggestion_decision`.
 *
 * A stub until `verifiers` fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { ItemSuggestionsProvider } from "../../item-suggestions.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const itemSuggestionsDecision: DecisionBuilder<
  ItemSuggestionsProvider
> = () => null;
