/**
 * The decision seams' half of `AI_PROVIDER=fixture`: a scripted `Decider` for
 * the local and board stacks, installed by `installAI` when the stack runs the
 * fixture provider and `GOOGLE_AI_API_KEY` is unset (a real key still wins).
 *
 * It makes no call. It reads the same scenario the generative fixture reads
 * (`./fixture.ts`: the first image's sha256 in `images`, else the scenario the
 * harness wrote with `ai scenario <name>`) and answers from that scenario's
 * `decisions` map in `fixture-answers.json`, keyed by decision seam, then by
 * question key:
 *
 * ```json
 * "decisions": {
 *   "photo_decision": {
 *     "kind": { "type": "choice", "value": "LABEL", "p": 0.97 },
 *     "item_type": { "type": "choice", "value": "WINE", "p": 0.95 }
 *   },
 *   "duplicate_decision": {
 *     "*": { "type": "choice", "probabilities": { "Los Arcos Blanco Tequila": 0.55 } }
 *   }
 * }
 * ```
 *
 * - A scripted answer gives `p` the way the Model contract reads it:
 *   `probabilities[value]` for a `choice`, P(true) for a `noul`, the chosen
 *   level's probability for a `score`. The rest of the mass is spread evenly
 *   over the other options or levels.
 * - A `choice` names an option by its id or by text its description holds
 *   (case-insensitive), because some option ids are minted per request (a
 *   duplicate check's candidate ids). `$1`, `$2`, … name the options in the
 *   order offered. A reference that matches no option, or several, is
 *   skipped, so one answer can cover several reads (`queue`); a choice none
 *   of whose references match abstains.
 * - `"*"` answers every question the seam's entry does not name.
 * - A seam's entry may be a list: successive calls from one call site (the
 *   same set of question keys) take successive entries, and every call
 *   site's list restarts whenever the harness writes the scenario again, so
 *   the two theme shots of a step see the same answers (FR-10).
 *
 * Anything unscripted abstains the way the contract says abstention looks: a
 * `choice` spread evenly over its options, a `noul` at a low P(true), a
 * `score` spread evenly over its levels (top-level p under every floor). It
 * never errors for want of an answer and never invents an option.
 */
import type { DecisionSeam } from "../../actors/budget-actor.ts";
import type {
  Decider,
  DecisionAnswer,
  DecisionQuestion,
  DecisionRequest,
  DecisionResponse,
} from "./decider-types.ts";
import {
  FIXTURE_ANSWERS,
  type FixtureAnswers,
  type ScenarioSource,
  type ScriptedAnswer,
  type ScriptedDecision,
  scenarioFileSource,
  scenarioName,
  sha256,
} from "./fixture.ts";

/** P(true) of an unscripted `noul`: low, so "no", never an invented yes. */
const ABSTAIN_NOUL_P = 0.1;

/** What the responses and the ledger name; never a real model. */
export const FIXTURE_DECIDER_NAME = "fixture-decisions";

const abstain = (question: DecisionQuestion): DecisionAnswer => {
  switch (question.type) {
    case "noul":
      return {
        type: "noul",
        value: false,
        probability: ABSTAIN_NOUL_P,
        confidence: 1 - ABSTAIN_NOUL_P,
      };
    case "choice": {
      const ids = Object.keys(question.options);
      const each = ids.length === 0 ? 0 : 1 / ids.length;
      return {
        type: "choice",
        value: ids[0] ?? "",
        probabilities: Object.fromEntries(ids.map((id) => [id, each])),
        confidence: each,
      };
    }
    case "score": {
      const n = question.levels.length;
      const each = n === 0 ? 0 : 1 / n;
      return {
        type: "score",
        // A tie goes to the lower level (L45).
        value: 0,
        expected: n === 0 ? 0 : (n - 1) / 2,
        probabilities: Array.from({ length: n }, () => each),
        confidence: each,
      };
    }
  }
};

/** An option id from a reference: the id, `$n`, or text one description holds. */
const resolveOption = (
  options: Readonly<Record<string, string>>,
  ref: string,
): string | null => {
  const ids = Object.keys(options);
  if (ids.includes(ref)) return ref;
  const ordinal = /^\$(\d+)$/.exec(ref);
  if (ordinal !== null) return ids[Number(ordinal[1]) - 1] ?? null;
  const needle = ref.toLowerCase();
  const matches = ids.filter((id) =>
    (options[id] ?? "").toLowerCase().includes(needle),
  );
  return matches.length === 1 ? (matches[0] ?? null) : null;
};

const answerChoice = (
  question: Extract<DecisionQuestion, { type: "choice" }>,
  scripted: Extract<ScriptedAnswer, { type: "choice" }>,
): DecisionAnswer | null => {
  const listed: readonly (readonly [string, number])[] =
    "probabilities" in scripted
      ? Object.entries(scripted.probabilities)
      : [[scripted.value, scripted.p]];
  const given = new Map<string, number>();
  for (const [ref, p] of listed) {
    const id = resolveOption(question.options, ref);
    if (id !== null) given.set(id, p);
  }
  if (given.size === 0) return null;
  const ids = Object.keys(question.options);
  const rest = ids.filter((id) => !given.has(id)).length;
  const left = Math.max(0, 1 - [...given.values()].reduce((a, b) => a + b, 0));
  const probabilities = Object.fromEntries(
    ids.map((id) => [id, given.get(id) ?? left / rest]),
  );
  let value = ids[0] ?? "";
  for (const id of ids) {
    if ((probabilities[id] ?? 0) > (probabilities[value] ?? 0)) value = id;
  }
  return {
    type: "choice",
    value,
    probabilities,
    confidence: probabilities[value] ?? 0,
  };
};

const answerScore = (
  question: Extract<DecisionQuestion, { type: "score" }>,
  scripted: Extract<ScriptedAnswer, { type: "score" }>,
): DecisionAnswer | null => {
  const n = question.levels.length;
  const at = scripted.value;
  if (!Number.isInteger(at) || at < 0 || at >= n) return null;
  const probabilities = Array.from({ length: n }, (_, i) =>
    i === at ? scripted.p : (1 - scripted.p) / (n - 1),
  );
  return {
    type: "score",
    value: at,
    expected: probabilities.reduce((sum, p, level) => sum + p * level, 0),
    probabilities,
    confidence: scripted.p,
  };
};

const answer = (
  question: DecisionQuestion,
  scripted: ScriptedAnswer | undefined,
): DecisionAnswer => {
  if (question.type === "choice" && scripted?.type === "choice") {
    return answerChoice(question, scripted) ?? abstain(question);
  }
  if (question.type === "score" && scripted?.type === "score") {
    return answerScore(question, scripted) ?? abstain(question);
  }
  if (question.type === "noul" && scripted?.type === "noul") {
    const value = scripted.value ?? scripted.p >= 0.5;
    return {
      type: "noul",
      value,
      probability: scripted.p,
      confidence: value ? scripted.p : 1 - scripted.p,
    };
  }
  return abstain(question);
};

export type FixtureDeciderOptions = {
  readonly answers?: FixtureAnswers;
  readonly scenario?: ScenarioSource;
};

/**
 * A scripted decider for one decision seam. A `DecisionRequest` does not say
 * which seam asks, so `installAI` makes one per seam, each behind its own
 * meter.
 */
export const createFixtureDecider = (
  seam: DecisionSeam,
  options: FixtureDeciderOptions = {},
): Decider => {
  const answers = options.answers ?? FIXTURE_ANSWERS;
  const readScenario = options.scenario ?? scenarioFileSource;
  // Where each call site is in a listed answer, for the scenario file as last
  // read. A call site is the set of question keys it asks: one label photo
  // asks `photo_decision` twice (the router's kind + item_type, then item
  // defaults' type-first item_type alone), and each must walk the list once
  // per photo, or the answers a photo gets depend on how its reads interleave
  // with the next photo's (FD-D3: two theme shots of one step disagreed).
  let cursor: { stamp: string | null; next: Map<string, number> } = {
    stamp: null,
    next: new Map(),
  };

  const pick = (request: DecisionRequest): ScriptedDecision | undefined => {
    const image = request.input.find((block) => block.kind === "image");
    const byImage =
      image?.kind === "image" ? answers.images[sha256(image.bytes)] : undefined;
    const raw = byImage === undefined ? readScenario() : null;
    const name = byImage ?? scenarioName(raw);
    const entry =
      name === null ? undefined : answers.scenarios[name]?.decisions?.[seam];
    if (entry === undefined || !Array.isArray(entry)) {
      return entry as ScriptedDecision | undefined;
    }
    const list = entry as readonly ScriptedDecision[];
    const stamp = `${name}\n${raw ?? ""}`;
    if (cursor.stamp !== stamp) cursor = { stamp, next: new Map() };
    const site = Object.keys(request.questions).sort().join("\n");
    const at = cursor.next.get(site) ?? 0;
    cursor.next.set(site, at + 1);
    return list[at % list.length];
  };

  return {
    // The ledger's `provider` says which decider booked the call; the type
    // names only the real one (`decider-types.ts`).
    name: FIXTURE_DECIDER_NAME as Decider["name"],
    async decide(request: DecisionRequest): Promise<DecisionResponse> {
      const scripted = pick(request);
      return {
        answers: Object.fromEntries(
          Object.entries(request.questions).map(([key, question]) => [
            key,
            answer(question, scripted?.[key] ?? scripted?.["*"]),
          ]),
        ),
        inputTokens: 0,
        model: FIXTURE_DECIDER_NAME,
      };
    },
  };
};
