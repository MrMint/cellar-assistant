/**
 * Google's Decisions API (`gemini-decision-1`) for the model evals — a thin
 * wrapper over the actor host's own provider, `lib/ai/gemini-decisions.ts`
 * (decisions build A.7, L42), called **unmetered**. It keeps the probe
 * scripts' snake_case types and converts both ways, so they do not change,
 * and it catches the provider's block error to keep `DecisionResult.blocked`.
 *
 * Unlike `vertex.ts` this signs in with an **AI Studio API key**
 * (`GOOGLE_AI_API_KEY`, or `GEMINI_API_KEY` as a local alias, L4), not ADC: as of 2026-12-07 the model exists only on the
 * Gemini Developer API (`v1beta`). Vertex answers 404 for
 * `publishers/google/models/gemini-decision-1` on both `v1` and `v1beta1`.
 *
 * Wire format (aistudio.google.com/docs/decisions-api, read 2026-12-07):
 * `POST /v1beta/decisions` with `{ model, input, questions }`; every key is
 * snake_case, in the SDKs too. Answers are probabilities only, and output
 * tokens are always 0, so a call costs its input tokens and nothing else.
 */
import type {
  DecisionAnswer,
  DecisionBlock,
  DecisionQuestion,
} from "../../lib/ai/decider-types.ts";
import {
  createGeminiDecider,
  DecisionBlockedError,
  DECISION_MODEL as PRODUCTION_DECISION_MODEL,
} from "../../lib/ai/gemini-decisions.ts";

/** `DECISION_MODEL=gemini-decision-2 bun …` runs a probe on another model. */
export const DECISION_MODEL =
  process.env.DECISION_MODEL ?? PRODUCTION_DECISION_MODEL;
/** USD per million input tokens, paid tier; output is never billed. */
export const DECISION_USD_PER_MTOK = 0.1;

export type ContentBlock =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "image";
      readonly data: string;
      readonly mime_type: string;
      readonly resolution?: "low" | "medium" | "high" | "ultra_high";
    };

export type Question =
  | {
      readonly type: "noul";
      readonly instructions: string;
      readonly criteria?: {
        readonly true_description: string;
        readonly false_description: string;
      };
    }
  | {
      readonly type: "choice";
      readonly instructions: string;
      /** Option id → description; 2 to 255 options, ids up to 128 chars. */
      readonly criteria: Readonly<Record<string, string>>;
    }
  | {
      readonly type: "score";
      readonly instructions: string;
      /** Lowest level first; 2 to 255 levels. */
      readonly criteria: readonly string[];
    };

export type Answer =
  | {
      readonly type: "noul";
      readonly noul: number;
      readonly confidence: number;
    }
  | {
      readonly type: "choice";
      readonly choice: string;
      readonly probabilities: Readonly<Record<string, number>>;
      readonly confidence: number;
    }
  | {
      readonly type: "score";
      readonly score: number;
      readonly probabilities: Readonly<Record<string, number>>;
      readonly confidence: number;
    };

export type DecisionResult = {
  readonly answers: Readonly<Record<string, Answer>>;
  readonly inputTokens: number;
  readonly usd: number;
  readonly ms: number;
  /** Set when a filter blocked the request; `answers` is then empty. */
  readonly blocked?: string;
};

/** The request body, built apart from the call so a dry run can print it. */
export const decisionBody = (
  input: readonly ContentBlock[],
  questions: Readonly<Record<string, Question>>,
) => ({ model: DECISION_MODEL, input, questions });

const toBlock = (block: ContentBlock): DecisionBlock => {
  if (block.type === "text") return { kind: "text", text: block.text };
  if (block.resolution === "ultra_high") {
    throw new Error(
      "decisions: resolution ultra_high is not supported by the provider seam " +
        "(low, medium or high)",
    );
  }
  return {
    kind: "image",
    bytes: new Uint8Array(Buffer.from(block.data, "base64")),
    mimeType: block.mime_type,
    resolution: block.resolution ?? "medium",
  };
};

const toQuestion = (key: string, question: Question): DecisionQuestion => {
  switch (question.type) {
    case "noul":
      if (question.criteria === undefined) {
        throw new Error(`decisions: noul question ${key} needs criteria`);
      }
      return {
        type: "noul",
        instructions: question.instructions,
        whenTrue: question.criteria.true_description,
        whenFalse: question.criteria.false_description,
      };
    case "choice":
      return {
        type: "choice",
        instructions: question.instructions,
        options: question.criteria,
      };
    case "score":
      return {
        type: "score",
        instructions: question.instructions,
        levels: question.criteria,
      };
  }
};

const toAnswer = (answer: DecisionAnswer): Answer => {
  switch (answer.type) {
    case "noul":
      return {
        type: "noul",
        noul: answer.probability,
        confidence: answer.confidence,
      };
    case "choice":
      return {
        type: "choice",
        choice: answer.value,
        probabilities: answer.probabilities,
        confidence: answer.confidence,
      };
    case "score":
      return {
        type: "score",
        // The wire score (the weighted mean level), as the probes read it.
        score: answer.expected,
        probabilities: Object.fromEntries(
          answer.probabilities.map((p, level) => [String(level), p]),
        ),
        confidence: answer.confidence,
      };
  }
};

export const decide = async (
  input: readonly ContentBlock[],
  questions: Readonly<Record<string, Question>>,
): Promise<DecisionResult> => {
  const key = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY;
  if (key === undefined || key === "") {
    throw new Error(
      "GOOGLE_AI_API_KEY (or GEMINI_API_KEY) is not set (an AI Studio API key)",
    );
  }
  const decider = createGeminiDecider({
    apiKey: key,
    model: DECISION_MODEL,
    timeoutMs: 120_000,
    // The probes fan out; give a rate limit room to clear.
    maxAttempts: 6,
  });
  const started = Date.now();
  try {
    const response = await decider.decide({
      input: input.map(toBlock),
      questions: Object.fromEntries(
        Object.entries(questions).map(([k, q]) => [k, toQuestion(k, q)]),
      ),
    });
    return {
      answers: Object.fromEntries(
        Object.entries(response.answers).map(([k, a]) => [k, toAnswer(a)]),
      ),
      inputTokens: response.inputTokens,
      usd: (response.inputTokens * DECISION_USD_PER_MTOK) / 1e6,
      ms: Date.now() - started,
    };
  } catch (error) {
    if (error instanceof DecisionBlockedError) {
      return {
        answers: {},
        inputTokens: 0,
        usd: 0,
        ms: Date.now() - started,
        blocked: error.blockReason,
      };
    }
    throw error;
  }
};
