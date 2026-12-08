/**
 * The decision-backed `menu_match` seam, asking `menu_match_decision`.
 *
 * A stub until `verifiers` fills it: it returns `null`, so `installSeams` keeps
 * today's generative implementation (L5). A builder that needs the
 * generative provider returns `null` when `deps.generative` is `null` (L18).
 */
import type { MenuMatchVerifier } from "../../menu-ai.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const menuMatchDecision: DecisionBuilder<MenuMatchVerifier> = () => null;
