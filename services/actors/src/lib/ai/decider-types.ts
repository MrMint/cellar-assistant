/**
 * The `Decider` seam: closed questions to `gemini-decision-1`, answered with
 * probabilities and never with text (decisions build, § Model contract).
 *
 * A generative seam asks a model to *write* — JSON, a sentence — and then has
 * to check what it wrote. A decision asks it to *pick*: true or false
 * (`noul`), one of a closed set of ids (`choice`), or a level on a scale
 * (`score`). The answer is a distribution, so a caller can hold back when the
 * model is unsure instead of reading an invented value.
 *
 * Every decision call goes through a {@link MeteredDecider} bound to one
 * decision seam (`meteredDeciderFor`, `./budget.ts`), the same way every
 * generative call goes through a metered `ProviderFor`.
 */
import type { Ctx } from "@cellar-assistant/contracts";
import type { DecisionSeam } from "../../actors/budget-actor.ts";
import type { ImageLoader } from "./images.ts";
import type { ProviderFor } from "./types.ts";

export type { DecisionSeam } from "../../actors/budget-actor.ts";

export type DecisionImage = {
  readonly kind: "image";
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly resolution: "low" | "medium" | "high";
};

export type DecisionBlock =
  | { readonly kind: "text"; readonly text: string }
  | DecisionImage;

export type DecisionQuestion =
  | {
      readonly type: "noul";
      readonly instructions: string;
      readonly whenTrue: string;
      readonly whenFalse: string;
    }
  | {
      readonly type: "choice";
      readonly instructions: string;
      /**
       * Option id → description; 2 to 255 options. Ids that are not
       * `[A-Za-z0-9_]{1,128}` (vocabulary values with spaces or accents) are
       * mapped inside the provider and back; a caller never sees the mapping.
       */
      readonly options: Readonly<Record<string, string>>;
    }
  | {
      readonly type: "score";
      readonly instructions: string;
      /** Lowest first; the answer's `value` is an index into this. */
      readonly levels: readonly string[];
    };

export type DecisionAnswer =
  | {
      readonly type: "noul";
      readonly value: boolean;
      /** P(true) (L37). */
      readonly probability: number;
      readonly confidence: number;
    }
  | {
      readonly type: "choice";
      readonly value: string;
      readonly probabilities: Readonly<Record<string, number>>;
      readonly confidence: number;
    }
  | {
      readonly type: "score";
      /** The most probable level's index; a tie goes to the lower level (L45). */
      readonly value: number;
      /**
       * The probability-weighted mean level, as the wire's `score` reports
       * it: a float in [0, levels - 1], not an index (L45).
       */
      readonly expected: number;
      /** Index-aligned with the question's `levels`. */
      readonly probabilities: readonly number[];
      readonly confidence: number;
    };

export type DecisionRequest = {
  readonly input: readonly DecisionBlock[];
  /** Keys are `[a-z][a-z0-9_]*`. */
  readonly questions: Readonly<Record<string, DecisionQuestion>>;
  readonly signal?: AbortSignal;
};

export type DecisionResponse = {
  /** One answer per question key, always all of them. */
  readonly answers: Readonly<Record<string, DecisionAnswer>>;
  /**
   * What the API billed (`usage.total_input_tokens`); 0 when it reported
   * nothing, in which case the metering leaves its estimate standing.
   */
  readonly inputTokens: number;
  readonly model: string;
};

export interface Decider {
  readonly name: "gemini-decisions";
  decide(request: DecisionRequest): Promise<DecisionResponse>;
}

/** A decider bound to one decision seam's meter, per turn — like `ProviderFor`. */
export type MeteredDecider = (ctx: Ctx) => Decider;

/**
 * Builds a moved generative seam's decision-backed implementation (L18).
 *
 * `generative` is the seam's own metered provider, or `null` when
 * `AI_PROVIDER` is unset; a builder that needs it returns `null` then. A
 * builder returning `null` leaves today's generative implementation in place.
 */
export type DecisionBuilder<Impl> = (deps: {
  readonly decider: (seam: DecisionSeam) => MeteredDecider;
  readonly generative: ProviderFor | null;
  readonly loadImages: ImageLoader;
}) => Impl | null;
