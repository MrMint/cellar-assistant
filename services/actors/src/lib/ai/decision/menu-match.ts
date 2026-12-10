/**
 * The decision-backed `menu_match` seam, asking `menu_match_decision`.
 *
 * A stub, final for the decisions build: its gate, P3, failed on 2026-12-07
 * (L47). No floor gave at least 21.9% accepts at no more than 4.1% wrong over
 * the 73 band lines, and p50 was 2.4 s at four in flight. It returns `null`,
 * so `installSeams` keeps today's generative menu matching (L5, L11), and
 * the decider's key changes nothing here. The numbers are in
 * `src/eval/models/README.md` § "P3 · menu-match verifier".
 */
import type { MenuMatchVerifier } from "../../menu-ai.ts";
import type { DecisionBuilder } from "../decider-types.ts";

export const menuMatchDecision: DecisionBuilder<MenuMatchVerifier> = () => null;
