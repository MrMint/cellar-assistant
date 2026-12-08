/**
 * A bare caller for Google's Decisions API (`gemini-decision-1`), for model
 * evals only. Not imported by the actor host.
 *
 * Unlike `vertex.ts` this signs in with an **AI Studio API key**
 * (`GEMINI_API_KEY`), not ADC: as of 2026-12-07 the model exists only on the
 * Gemini Developer API (`v1beta`). Vertex answers 404 for
 * `publishers/google/models/gemini-decision-1` on both `v1` and `v1beta1`.
 *
 * Wire format (aistudio.google.com/docs/decisions-api, read 2026-12-07):
 * `POST /v1beta/decisions` with `{ model, input, questions }`; every key is
 * snake_case, in the SDKs too. Answers are probabilities only, and output
 * tokens are always 0, so a call costs its input tokens and nothing else.
 */

export const DECISION_MODEL = "gemini-decision-1";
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The request body, built apart from the call so a dry run can print it. */
export const decisionBody = (
  input: readonly ContentBlock[],
  questions: Readonly<Record<string, Question>>,
) => ({ model: DECISION_MODEL, input, questions });

export const decide = async (
  input: readonly ContentBlock[],
  questions: Readonly<Record<string, Question>>,
): Promise<DecisionResult> => {
  const key = process.env.GEMINI_API_KEY;
  if (key === undefined || key === "") {
    throw new Error("GEMINI_API_KEY is not set (an AI Studio API key)");
  }
  const body = JSON.stringify(decisionBody(input, questions));
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/decisions",
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body,
      },
    );
    const ms = Date.now() - started;
    if ((response.status === 429 || response.status >= 500) && attempt < 6) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    const raw = (await response.json()) as {
      answers?: Record<string, Answer>;
      usage?: { total_input_tokens?: number };
      prompt_feedback?: { block_reason?: string };
      error?: unknown;
    };
    if (!response.ok) {
      throw new Error(
        `decisions: ${response.status} ${JSON.stringify(raw).slice(0, 400)}`,
      );
    }
    const inputTokens = raw.usage?.total_input_tokens ?? 0;
    return {
      answers: raw.answers ?? {},
      inputTokens,
      usd: (inputTokens * DECISION_USD_PER_MTOK) / 1e6,
      ms,
      ...(raw.prompt_feedback?.block_reason === undefined
        ? {}
        : { blocked: raw.prompt_feedback.block_reason }),
    };
  }
};
