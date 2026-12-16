/**
 * `gemini-decision-1` over Google's Decisions API — the one `Decider`.
 *
 * `POST {GOOGLE_AI_BASE}/v1beta/decisions` with `{ model, input, questions }`,
 * every key snake_case, authenticated with an AI Studio key in the
 * `x-goog-api-key` header (never the query string: a URL reaches error
 * messages, traces and access logs). The model is on the Gemini Developer API
 * only; Vertex answers 404 for it as of 2026-12-07 (L1), so this provider is
 * installed from `GOOGLE_AI_API_KEY` whatever `AI_PROVIDER` says (L4).
 *
 * Answers are probabilities and output tokens are never billed, so a call
 * costs its input tokens and nothing else (`usage.total_input_tokens`).
 *
 * ## Errors, and which are retried
 *
 * The class is the outbox's retry schedule (`./http.ts`), and this adds one
 * in-process retry loop on top for what is plainly momentary:
 *
 * | status | here | thrown |
 * |---|---|---|
 * | 408, 429, 5xx | retried, up to `maxAttempts` | `ConflictError` |
 * | 402 | **never retried** | `ConflictError(…, "AI_BILLING")` (L31) |
 * | other 4xx | not retried | `ValidationError` |
 *
 * A 402 is the account out of credit: asking again in a second cannot help,
 * and the outbox's own backoff is what resumes the work after a top-up.
 *
 * A `prompt_feedback.block_reason` is a refusal, raised as
 * {@link DecisionBlockedError} — a `ConflictError`, the same class the
 * generative seams raise for a safety block (`geminiText`). Never an empty
 * answer.
 *
 * **The key never appears in an error.** It travels only in a header, and
 * every message thrown from here is scrubbed of it as well, in case a server
 * ever echoes it back in a body.
 */
import { ConflictError, ValidationError } from "@cellar-assistant/contracts";
import type {
  Decider,
  DecisionAnswer,
  DecisionBlock,
  DecisionQuestion,
  DecisionRequest,
  DecisionResponse,
} from "./decider-types.ts";
import { defaultFetch, isRecord, postJson } from "./http.ts";
import { noModelResponse } from "./no-response.ts";
import type { FetchLike } from "./types.ts";

/** L42: the base URL lives here; `google-ai.ts` is not touched. */
export const GOOGLE_AI_BASE = "https://generativelanguage.googleapis.com";

export const DECISION_MODEL = "gemini-decision-1";

export const DECISIONS_URL = `${GOOGLE_AI_BASE}/v1beta/decisions`;

/** Wire format, snake_case as the API (and its SDKs) spell it. */
export type WireBlock =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "image";
      readonly data: string;
      readonly mime_type: string;
      readonly resolution: "low" | "medium" | "high";
    };

export type WireQuestion =
  | {
      readonly type: "noul";
      readonly instructions: string;
      readonly criteria: {
        readonly true_description: string;
        readonly false_description: string;
      };
    }
  | {
      readonly type: "choice";
      readonly instructions: string;
      readonly criteria: Readonly<Record<string, string>>;
    }
  | {
      readonly type: "score";
      readonly instructions: string;
      readonly criteria: readonly string[];
    };

export type WireBody = {
  readonly model: string;
  readonly input: readonly WireBlock[];
  readonly questions: Readonly<Record<string, WireQuestion>>;
};

/** A filter blocked the prompt; nothing was answered. Retried like a refusal. */
export class DecisionBlockedError extends ConflictError {
  readonly blockReason: string;
  constructor(blockReason: string) {
    super(
      `google-ai decisions blocked the prompt (block_reason: ${blockReason}). ` +
        "This is a refusal or a safety block, not an empty answer.",
    );
    this.blockReason = blockReason;
  }
}

export type GeminiDecisionsConfig = {
  readonly apiKey: string;
  readonly timeoutMs: number;
  /** Attempts in all, for 408/429/5xx. Default 3. */
  readonly maxAttempts?: number;
  /** Injected by tests; the backoff between attempts. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** The decision model; default `DECISION_MODEL`. The evals pass another. */
  readonly model?: string;
};

const QUESTION_KEY = /^[a-z][a-z0-9_]*$/;
const OPTION_ID = /^[A-Za-z0-9_]{1,128}$/;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 255;
const BACKOFF_MS = 500;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isRetriedStatus = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

/** Per `choice` question: wire id → caller's id, when the ids were mapped. */
type IdMaps = ReadonlyMap<string, ReadonlyMap<string, string>>;

const requireCount = (key: string, what: string, count: number): void => {
  if (count < MIN_OPTIONS || count > MAX_OPTIONS) {
    throw new ValidationError(
      `decision question ${JSON.stringify(key)} has ${count} ${what}; the ` +
        `API takes ${MIN_OPTIONS} to ${MAX_OPTIONS}`,
    );
  }
};

const wireBlock = (block: DecisionBlock): WireBlock =>
  block.kind === "text"
    ? { type: "text", text: block.text }
    : {
        type: "image",
        data: Buffer.from(block.bytes).toString("base64"),
        mime_type: block.mimeType,
        resolution: block.resolution,
      };

/**
 * The request body, and the id maps to read the answers back with. Throws
 * `ValidationError` on a malformed question: that is a programming error in a
 * seam, and sending it would bill a 400.
 */
export const decisionRequestBody = (
  request: Pick<DecisionRequest, "input" | "questions">,
  model: string = DECISION_MODEL,
): { readonly body: WireBody; readonly idMaps: IdMaps } => {
  const questions: Record<string, WireQuestion> = {};
  const idMaps = new Map<string, ReadonlyMap<string, string>>();
  const entries = Object.entries(request.questions);
  if (entries.length === 0) {
    throw new ValidationError("a decision request needs at least one question");
  }
  for (const [key, question] of entries) {
    if (!QUESTION_KEY.test(key)) {
      throw new ValidationError(
        `decision question key ${JSON.stringify(key)} is not [a-z][a-z0-9_]*`,
      );
    }
    switch (question.type) {
      case "noul":
        questions[key] = {
          type: "noul",
          instructions: question.instructions,
          criteria: {
            true_description: question.whenTrue,
            false_description: question.whenFalse,
          },
        };
        break;
      case "choice": {
        const options = Object.entries(question.options);
        requireCount(key, "options", options.length);
        // One illegal id maps them all, so a mapped `o3` can never collide
        // with a caller's own legal `o3`.
        const mapped = options.some(([id]) => !OPTION_ID.test(id));
        const criteria: Record<string, string> = {};
        const back = new Map<string, string>();
        options.forEach(([id, description], index) => {
          const wireId = mapped ? `o${index}` : id;
          criteria[wireId] = description;
          back.set(wireId, id);
        });
        idMaps.set(key, back);
        questions[key] = {
          type: "choice",
          instructions: question.instructions,
          criteria,
        };
        break;
      }
      case "score":
        requireCount(key, "levels", question.levels.length);
        questions[key] = {
          type: "score",
          instructions: question.instructions,
          criteria: [...question.levels],
        };
        break;
    }
  }
  return {
    body: {
      model,
      input: request.input.map(wireBlock),
      questions,
    },
    idMaps,
  };
};

const malformed = (detail: string): ConflictError =>
  new ConflictError(`google-ai decisions returned ${detail}`);

const num = (value: unknown, what: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw malformed(`a non-numeric ${what}`);
  }
  return value;
};

const readAnswer = (
  key: string,
  question: DecisionQuestion,
  raw: unknown,
  back: ReadonlyMap<string, string> | undefined,
): DecisionAnswer => {
  if (!isRecord(raw)) throw malformed(`no answer for ${key}`);
  if (raw.type !== question.type) {
    throw malformed(
      `a ${String(raw.type)} answer for ${question.type} question ${key}`,
    );
  }
  const confidence = num(raw.confidence, `${key}.confidence`);
  switch (question.type) {
    case "noul": {
      const probability = num(raw.noul, `${key}.noul`);
      return {
        type: "noul",
        value: probability >= 0.5,
        probability,
        confidence,
      };
    }
    case "choice": {
      const unmap = (wireId: string): string => {
        const id = back?.get(wireId);
        if (id === undefined) {
          throw malformed(`choice ${JSON.stringify(wireId)} for ${key}`);
        }
        return id;
      };
      if (typeof raw.choice !== "string")
        throw malformed(`no choice for ${key}`);
      const probabilities: Record<string, number> = {};
      if (isRecord(raw.probabilities)) {
        for (const [wireId, p] of Object.entries(raw.probabilities)) {
          probabilities[unmap(wireId)] = num(p, `${key}.probabilities`);
        }
      }
      return {
        type: "choice",
        value: unmap(raw.choice),
        probabilities,
        confidence,
      };
    }
    case "score": {
      // The wire `score` is the probability-weighted mean level, a float;
      // the level itself is the argmax of the distribution (L45).
      const expected = num(raw.score, `${key}.score`);
      const top = question.levels.length - 1;
      if (expected < 0 || expected > top) {
        throw malformed(`score ${expected} for ${key}`);
      }
      // Keyed by level index ("0", "1", …); an array is read the same way.
      const source = raw.probabilities;
      if (!Array.isArray(source) && !isRecord(source)) {
        throw malformed(`no probabilities for ${key}`);
      }
      const probabilities = question.levels.map((_, index) => {
        const p = Array.isArray(source) ? source[index] : source[String(index)];
        return p === undefined ? 0 : num(p, `${key}.probabilities`);
      });
      // Strictly greater, so a tie keeps the lower level.
      const value = probabilities.reduce(
        (best, p, index) => (p > (probabilities[best] ?? 0) ? index : best),
        0,
      );
      return { type: "score", value, expected, probabilities, confidence };
    }
  }
};

/** Read a parsed response body into the caller's terms. */
export const decisionResponse = (
  raw: unknown,
  request: Pick<DecisionRequest, "questions">,
  idMaps: IdMaps,
): DecisionResponse => {
  if (!isRecord(raw)) throw malformed("a non-object response");
  const feedback = raw.prompt_feedback;
  if (isRecord(feedback) && typeof feedback.block_reason === "string") {
    throw new DecisionBlockedError(feedback.block_reason);
  }
  const answers: Record<string, DecisionAnswer> = {};
  const rawAnswers = isRecord(raw.answers) ? raw.answers : {};
  for (const [key, question] of Object.entries(request.questions)) {
    answers[key] = readAnswer(key, question, rawAnswers[key], idMaps.get(key));
  }
  const usage = isRecord(raw.usage) ? raw.usage.total_input_tokens : undefined;
  return {
    answers,
    inputTokens: typeof usage === "number" && usage > 0 ? usage : 0,
    model: typeof raw.model === "string" ? raw.model : DECISION_MODEL,
  };
};

/** Take the key out of a message, in place, keeping the error's identity. */
const scrub = (error: unknown, key: string): unknown => {
  if (error instanceof Error && key !== "" && error.message.includes(key)) {
    error.message = error.message.split(key).join("[redacted]");
    if (error.stack !== undefined) {
      error.stack = error.stack.split(key).join("[redacted]");
    }
  }
  return error;
};

export const createGeminiDecider = (
  config: GeminiDecisionsConfig,
  fetchImpl: FetchLike = defaultFetch,
): Decider => {
  const maxAttempts = Math.max(1, config.maxAttempts ?? 3);
  const sleep = config.sleep ?? defaultSleep;

  return {
    name: "gemini-decisions",
    async decide(request: DecisionRequest): Promise<DecisionResponse> {
      const { body, idMaps } = decisionRequestBody(request, config.model);
      for (let n = 1; ; n++) {
        // `postJson` keeps only the class of a failed status; 402 and the
        // retry decision need the number itself, so the transport records it.
        let status: number | undefined;
        const recording: FetchLike = async (input, init) => {
          const response = await fetchImpl(input, init);
          status = response.status;
          return response;
        };
        let raw: unknown;
        try {
          raw = await postJson({
            url: DECISIONS_URL,
            body,
            headers: { "x-goog-api-key": config.apiKey },
            timeoutMs: config.timeoutMs,
            provider: "google-ai",
            what: "decisions",
            fetchImpl: recording,
            ...(request.signal === undefined ? {} : { signal: request.signal }),
          });
        } catch (error) {
          if (status === 402) {
            // Refused before anything ran: not billed, so the reservation
            // goes back (D17), and never retried here (L31). `postJson`
            // already raised it through `billingRefused`, which logged the
            // alert's line (FR-5); this only words it for the decider.
            throw scrub(
              noModelResponse(
                new ConflictError(
                  "google-ai decisions refused for billing (402): the AI " +
                    "Studio account behind GOOGLE_AI_API_KEY has no paid " +
                    "credit left. Top it up; deliveries resume on their " +
                    `backoff. ${error instanceof Error ? error.message : String(error)}`,
                  "AI_BILLING",
                ),
              ),
              config.apiKey,
            );
          }
          const retry =
            status !== undefined &&
            isRetriedStatus(status) &&
            n < maxAttempts &&
            request.signal?.aborted !== true;
          // In place, so the error keeps its class and its no-response mark.
          if (!retry) throw scrub(error, config.apiKey);
        }
        if (raw !== undefined) return decisionResponse(raw, request, idMaps);
        await sleep(BACKOFF_MS * 2 ** (n - 1));
      }
    },
  };
};
