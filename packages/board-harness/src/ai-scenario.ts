// `ai scenario <name>` (L74): which scripted answer the stack's fixture AI provider gives next.
//
// The board stack runs the actor host with AI_PROVIDER=fixture
// (services/actors/src/lib/ai/fixture.ts). That provider answers each model seam from
// fixture-answers.json, under the scenario named in `<repo>/.review/ai-scenario.json` — the file
// this module writes. The actor host runs from the same worktree (bind-mounted in the lane's
// container), so the harness and the provider name one file. Every step starts with the file
// removed (`clearAiScenario`), so a step without the verb gets the provider's "nothing here", never
// the last step's answer.
//
// Each write carries a fresh stamp: the provider restarts a listed answer (the capture queue's six
// photos) whenever the file changes.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** The worktree this harness runs from: the one the lane's actor host mounts. */
const REPO_ROOT = new URL("../../../", import.meta.url);

/** Where the fixture provider reads the scenario (its SCENARIO_FILE). */
export const AI_SCENARIO_FILE = fileURLToPath(
  new URL(".review/ai-scenario.json", REPO_ROOT),
);

/**
 * The file the calls below use: the provider's, unless `BOARD_AI_SCENARIO_FILE` names another.
 * Only a test sets that. Every `reachStep` clears the scenario, so two test files running at once
 * would delete each other's (step-run.test.ts read null while board-shot.test.ts took a step).
 */
const scenarioFile = (): string =>
  process.env.BOARD_AI_SCENARIO_FILE ?? AI_SCENARIO_FILE;

/** The provider's checked-in answers; the scenario names are its keys. */
export const AI_ANSWERS_FILE = fileURLToPath(
  new URL("services/actors/src/lib/ai/fixture-answers.json", REPO_ROOT),
);

/** Every scenario the fixture provider can answer. */
export function aiScenarioNames(file: string = AI_ANSWERS_FILE): string[] {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    scenarios?: Record<string, unknown>;
  };
  return Object.keys(parsed.scenarios ?? {}).sort();
}

let stamp = 0;

/** The provider answers `name` from now on. */
export function writeAiScenario(
  name: string,
  file: string = scenarioFile(),
): void {
  mkdirSync(dirname(file), { recursive: true });
  stamp += 1;
  writeFileSync(
    file,
    `${JSON.stringify({ scenario: name, at: `${Date.now()}-${stamp}` })}\n`,
  );
}

/** No scenario: the provider answers each seam's "nothing here". */
export function clearAiScenario(file: string = scenarioFile()): void {
  if (existsSync(file)) rmSync(file);
}

/** The scenario the provider reads now, or null. */
export function currentAiScenario(
  file: string = scenarioFile(),
): string | null {
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    scenario?: unknown;
  };
  return typeof parsed.scenario === "string" ? parsed.scenario : null;
}
