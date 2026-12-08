/**
 * The decision-backed `item_defaults` seam, asking `label_decision`.
 *
 * A stub until `labelread` fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { ItemDefaultsProvider } from "../../item-defaults.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const itemDefaultsDecision: DecisionBuilder<ItemDefaultsProvider> = () =>
  null;
