/**
 * The metered provider — X1c's half of model-spend accounting that runs inside
 * the actor host.
 *
 * `install.test.ts` holds the property that every seam is metered.
 * `budget-actor.test.ts` holds what the singleton does with a reservation.
 * This is the piece in between: what gets declared, when, and what happens to
 * the call when the answer is no.
 *
 *   bun run --filter @cellar-assistant/actors test lib/ai/budget
 */
import type { Ctx, ReserveResult } from "@cellar-assistant/contracts";
import {
  BudgetExceededError,
  ConflictError,
  ValidationError,
} from "@cellar-assistant/contracts";
import { describe, expect, it, vi } from "vitest";
import type {
  ModelReleaseInput,
  ModelReserveInput,
  ModelSettleInput,
} from "../../actors/budget-actor.ts";
import { DECISION_SEAM_NAMES } from "../../actors/budget-actor.ts";
import type { ModelBudget, SeamModels } from "./budget.ts";
import {
  DECISION_IMAGE_TOKENS,
  EMBEDDING_IMAGE_TEXT_TOKENS,
  estimateDecisionTokens,
  estimateImageTokens,
  estimateTextTokens,
  measuredTokens,
  meteredDeciderFor,
  meteredProviderFor,
  OUTPUT_TOKEN_ESTIMATES,
} from "./budget.ts";
import type {
  Decider,
  DecisionRequest,
  DecisionResponse,
} from "./decider-types.ts";
import { noModelResponse } from "./no-response.ts";
import type { AIProvider, GenerateContentResponse } from "./types.ts";

const ctx: Ctx = {
  viewerId: "11111111-1111-4111-8111-111111111111",
  kind: "user",
  requestId: "r-1",
};

const MODELS: SeamModels = {
  low: "gemini-3.1-flash-lite",
  medium: "gemini-3.5-flash-lite",
  high: "gemini-3.5-flash",
  embedding: "text-embedding-004",
};

type Recorder = {
  readonly budget: ModelBudget;
  readonly reserved: ModelReserveInput[];
  readonly settled: ModelSettleInput[];
  readonly released: ModelReleaseInput[];
  /** Every ctx either hop was called with, in call order. */
  readonly ctxs: Ctx[];
};

const recorder = (
  options: {
    allowed?: boolean;
    settleThrows?: boolean;
    releaseThrows?: boolean;
    usageId?: string | null;
    refusal?: ReserveResult["refusal"];
    retryAt?: string | null;
  } = {},
): Recorder => {
  const reserved: ModelReserveInput[] = [];
  const settled: ModelSettleInput[] = [];
  const released: ModelReleaseInput[] = [];
  const ctxs: Ctx[] = [];
  return {
    reserved,
    settled,
    released,
    ctxs,
    budget: {
      reserve: async (c, input) => {
        ctxs.push(c);
        reserved.push(input);
        return {
          allowed: options.allowed ?? true,
          effectiveCostCents: 0,
          currentSpendCents: 3,
          limitCents: 500,
          requestCount: 12,
          freeTierLimit: 0,
          isEnabled: true,
          reason: (options.allowed ?? true) ? "charged" : "budget exhausted",
          usageId: options.usageId === undefined ? "u-1" : options.usageId,
          ...(options.refusal === undefined
            ? {}
            : { refusal: options.refusal }),
          ...(options.retryAt === undefined
            ? {}
            : { retryAt: options.retryAt }),
        };
      },
      settle: async (c, input) => {
        ctxs.push(c);
        settled.push(input);
        if (options.settleThrows === true) throw new Error("sidecar down");
      },
      release: async (c, input) => {
        ctxs.push(c);
        released.push(input);
        if (options.releaseThrows === true) throw new Error("sidecar down");
      },
    },
  };
};

const provider = (
  metadata: Partial<GenerateContentResponse["metadata"]> = {},
): { provider: AIProvider; calls: number } => {
  const state = { calls: 0 };
  const impl: AIProvider = {
    name: "vertex-ai",
    getAvailableQualities: () => ["low", "medium", "high"],
    async generateContent() {
      state.calls += 1;
      return {
        content: "{}",
        metadata: {
          model: "gemini-3.5-flash-lite",
          provider: "vertex-ai",
          processingTime: 1,
          ...metadata,
        },
      };
    },
    async generateEmbeddings() {
      state.calls += 1;
      return {
        embeddings: [1, 2, 3],
        metadata: {
          model: "text-embedding-004",
          dimensions: 3,
          provider: "vertex-ai",
        },
      };
    },
  };
  return {
    provider: impl,
    get calls() {
      return state.calls;
    },
  };
};

/* -------------------------------------------------------------------------- */
/* Estimation                                                                  */
/* -------------------------------------------------------------------------- */

describe("the pre-call estimate", () => {
  it("rounds text up rather than down", () => {
    // Three characters per token, and a partial token is a token: an estimate
    // that has to refuse should never come in under the real cost.
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("abcd")).toBe(2);
    expect(estimateTextTokens("a".repeat(3000))).toBe(1000);
  });

  it("charges each image a flat tile allowance", () => {
    expect(estimateImageTokens(0)).toBe(0);
    expect(estimateImageTokens(2)).toBe(estimateImageTokens(1) * 2);
    // Above Gemini's 16-tile ceiling for a resized photograph (4128), so the
    // estimate covers the worst case rather than a typical one.
    expect(estimateImageTokens(1)).toBeGreaterThanOrEqual(4128);
  });

  it("declares the images and the prompt, before the model is called", async () => {
    const { budget, reserved } = recorder();
    const p = provider();
    const metered = meteredProviderFor(p.provider, "menu_extraction", MODELS, {
      budget,
    });

    await metered(ctx).generateContent(
      { prompt: "a".repeat(300), images: [new Uint8Array([1])] },
      "high",
    );

    const [first] = reserved;
    expect(first?.seam).toBe("menu_extraction");
    expect(first?.model).toBe(MODELS.high);
    expect(first?.provider).toBe("vertex-ai");
    expect(first?.inputTokens).toBe(100 + estimateImageTokens(1));
    expect(first?.outputTokens).toBe(OUTPUT_TOKEN_ESTIMATES.menu_extraction);
  });

  it("quotes the model an omitted quality would actually use", async () => {
    const { budget, reserved } = recorder();
    const p = provider();
    await meteredProviderFor(p.provider, "menu_match", MODELS, { budget })(
      ctx,
    ).generateContent({ prompt: "hello" });
    expect(reserved[0]?.model).toBe(MODELS.medium);
  });
});

/* -------------------------------------------------------------------------- */
/* Settlement                                                                  */
/* -------------------------------------------------------------------------- */

describe("settlement writes the measurement over the estimate", () => {
  it("uses the provider's own split when it reports one", async () => {
    const { budget, settled } = recorder();
    const p = provider({ inputTokens: 1234, outputTokens: 56 });
    await meteredProviderFor(p.provider, "recipe_photo", MODELS, { budget })(
      ctx,
    ).generateContent({ prompt: "x" });

    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({
      usageId: "u-1",
      seam: "recipe_photo",
      inputTokens: 1234,
      outputTokens: 56,
      // The model the call actually ran on, not the one quoted beforehand —
      // a provider may route a tier elsewhere, and the invoice follows the
      // model that ran.
      model: "gemini-3.5-flash-lite",
    });
  });

  it("splits a total against the input estimate when that is all there is", () => {
    const response = {
      content: "{}",
      metadata: {
        model: "m",
        provider: "openai-compatible" as const,
        processingTime: 1,
        tokensUsed: 900,
      },
    };
    // The input side is the half we can estimate well — it is a string we
    // built — so the residual is the output.
    expect(measuredTokens(response, 800)).toEqual({
      inputTokens: 800,
      outputTokens: 100,
    });
    // A total below the estimate means the estimate was high, not that the
    // model generated negative tokens.
    expect(measuredTokens(response, 1000)).toEqual({
      inputTokens: 900,
      outputTokens: 0,
    });
  });

  it("does not settle when the provider reports nothing", async () => {
    const { budget, settled } = recorder();
    const p = provider();
    await meteredProviderFor(p.provider, "place_review", MODELS, { budget })(
      ctx,
    ).generateContent({ prompt: "x" });
    expect(settled).toEqual([]);
  });

  it("does not settle an embedding — the estimate was already exact", async () => {
    const { budget, reserved, settled } = recorder();
    const p = provider();
    await meteredProviderFor(p.provider, "embedding", MODELS, { budget })(
      ctx,
    ).generateEmbeddings({ content: "pinot noir", type: "text" });

    expect(reserved[0]?.outputTokens).toBe(0);
    expect(reserved[0]?.model).toBe(MODELS.embedding);
    expect(settled).toEqual([]);
  });

  it("reserves an embedding's images at their per-image price, not as free text", async () => {
    const { budget, reserved } = recorder();
    const p = provider();
    const content = "Clos de Vougeot";
    await meteredProviderFor(p.provider, "embedding", MODELS, { budget })(
      ctx,
    ).generateEmbeddings({
      content,
      type: "text",
      images: [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])],
    });
    // $0.00012 an image at $0.20 per million text tokens.
    expect(EMBEDDING_IMAGE_TEXT_TOKENS).toBe(600);
    expect(reserved[0]?.inputTokens).toBe(
      estimateTextTokens(content) + 3 * 600,
    );
    expect(reserved[0]?.metadata).toMatchObject({ images: 3 });
  });

  it("a failed settlement does not fail the call it was settling", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { budget } = recorder({ settleThrows: true });
      const p = provider({ inputTokens: 10, outputTokens: 2 });
      // The model already ran and the money is already spent; throwing here
      // would discard paid-for work and, through the outbox, pay again.
      await expect(
        meteredProviderFor(p.provider, "item_defaults", MODELS, { budget })(
          ctx,
        ).generateContent({ prompt: "x" }),
      ).resolves.toMatchObject({ content: "{}" });
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("skips settlement when the reservation wrote no row", async () => {
    const { budget, settled } = recorder({ usageId: null });
    const p = provider({ inputTokens: 10, outputTokens: 2 });
    await meteredProviderFor(p.provider, "menu_match", MODELS, { budget })(
      ctx,
    ).generateContent({ prompt: "x" });
    expect(settled).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* Refusal                                                                     */
/* -------------------------------------------------------------------------- */

describe("a denial is a throw, never a manufactured answer", () => {
  it("throws BudgetExceededError and never reaches the provider", async () => {
    const { budget } = recorder({ allowed: false });
    const p = provider();
    const metered = meteredProviderFor(p.provider, "menu_extraction", MODELS, {
      budget,
    });

    await expect(metered(ctx).generateContent({ prompt: "x" })).rejects.toThrow(
      BudgetExceededError,
    );
    expect(p.calls).toBe(0);
  });

  it("refuses an embedding rather than returning a zero vector", async () => {
    const { budget } = recorder({ allowed: false });
    const p = provider();
    /*
     * `unconfiguredEmbedder` throws for exactly this reason and says so: a
     * zero vector is cosine distance 1.0 from everything, so search would
     * return an arbitrary ordering and look like it worked. A budget refusal
     * that returned one would be the same failure, arriving from the
     * accounting layer instead of the configuration.
     */
    await expect(
      meteredProviderFor(p.provider, "embedding", MODELS, { budget })(
        ctx,
      ).generateEmbeddings({ content: "pinot noir", type: "text" }),
    ).rejects.toThrow(BudgetExceededError);
    expect(p.calls).toBe(0);
  });

  it("says which seam and why, and that it is a refusal", async () => {
    const { budget } = recorder({ allowed: false });
    const p = provider();
    await expect(
      meteredProviderFor(p.provider, "tier_list_insights", MODELS, { budget })(
        ctx,
      ).generateContent({ prompt: "x" }),
    ).rejects.toThrow(
      /ai_model\/tier_list_insights refused: budget exhausted.*refusal, not an answer/s,
    );
  });
});

/* -------------------------------------------------------------------------- */
/* Reservation ids                                                             */
/* -------------------------------------------------------------------------- */

describe("N09: a caller that stopped waiting is not metered", () => {
  it("reserves nothing and calls nothing when the signal has already fired", async () => {
    const rec = recorder();
    const p = provider();
    const metered = meteredProviderFor(p.provider, "place_review", MODELS, {
      budget: rec.budget,
    });

    const error = await metered(ctx)
      .generateContent({ prompt: "x", signal: AbortSignal.abort() }, "low")
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(Error);
    expect(rec.reserved).toHaveLength(0);
    expect(rec.settled).toHaveLength(0);
    expect(p.calls).toBe(0);
  });
});

describe("reservation ids", () => {
  it("are distinct per call even within one ctx", async () => {
    const { budget, reserved } = recorder();
    const p = provider();
    const metered = meteredProviderFor(p.provider, "menu_match", MODELS, {
      budget,
    });
    for (let i = 0; i < 4; i += 1) {
      await metered(ctx).generateContent({ prompt: "x" });
    }
    expect(new Set(reserved.map((r) => r.reservationId)).size).toBe(4);
  });

  /**
   * The request id is the client's `x-request-id`, or an outbox row id that
   * every redelivery repeats, so it may not be part of a reservation's
   * identity. It still travels with the row, for tracing.
   */
  it("name the seam, are not derived from the request, and carry it for tracing", async () => {
    const { budget, reserved } = recorder();
    const p = provider();
    const metered = meteredProviderFor(p.provider, "recipe_photo", MODELS, {
      budget,
    });
    await metered(ctx).generateContent({ prompt: "x" });
    await metered(ctx).generateEmbeddings({ content: "x", type: "text" });
    for (const reservation of reserved) {
      expect(reservation.reservationId).toMatch(
        /^ai_model:recipe_photo:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      expect(reservation.reservationId).not.toContain(ctx.requestId);
      expect(reservation.metadata?.requestId).toBe(ctx.requestId);
    }
  });

  /**
   * The defect, reproduced: a fresh module instance is what a restarted (or a
   * second) actor host is, and the old id was `requestId` plus a module
   * counter that started again at 1 — so the same delivery, redelivered after
   * a restart, minted the same ids and `BudgetActor` answered them from the
   * previous attempt's rows.
   */
  it("differ across a restart for the same request", async () => {
    const firstIdAfterBoot = async (): Promise<string | undefined> => {
      vi.resetModules();
      const fresh = await import("./budget.ts");
      const { budget, reserved } = recorder();
      await fresh
        .meteredProviderFor(provider().provider, "menu_match", MODELS, {
          budget,
        })(ctx)
        .generateContent({ prompt: "x" });
      return reserved[0]?.reservationId;
    };
    const before = await firstIdAfterBoot();
    const after = await firstIdAfterBoot();
    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });
});

/* -------------------------------------------------------------------------- */
/* Whose call it is                                                            */
/* -------------------------------------------------------------------------- */

describe("the caller's ctx", () => {
  /**
   * `BudgetActor` attributes a charge to `ctx.viewerId` and refuses an
   * anonymous user ctx outright, so both hops have to carry the ctx the seam
   * was called with. Nothing asserted it: reserving under a system ctx left
   * every test here green (mutation audit, 2026-09-27).
   */
  it("reaches both hops unchanged, for content and for embeddings", async () => {
    const { budget, ctxs } = recorder();
    const p = provider({ inputTokens: 10, outputTokens: 2 });
    const metered = meteredProviderFor(p.provider, "menu_match", MODELS, {
      budget,
    });

    await metered(ctx).generateContent({ prompt: "x" });
    await metered(ctx).generateEmbeddings({ content: "x", type: "text" });

    // reserve + settle for the content call, reserve for the embedding.
    expect(ctxs).toEqual([ctx, ctx, ctx]);
  });
});

/* -------------------------------------------------------------------------- */
/* N07: typed refusals                                                         */
/* -------------------------------------------------------------------------- */

describe("a refusal says whose limit it was and when to ask again", () => {
  it("carries USER_CAP and the window's retryAt onto the error", async () => {
    const { budget } = recorder({
      allowed: false,
      refusal: "USER_CAP",
      retryAt: "2026-10-07T15:40:00.000Z",
    });
    const metered = meteredProviderFor(
      provider().provider,
      "item_defaults",
      MODELS,
      { budget },
    );
    const error = await metered(ctx)
      .generateContent({ prompt: "x" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BudgetExceededError);
    expect(error).toMatchObject({
      code: "BUDGET_EXCEEDED",
      reason: "USER_CAP",
      retryAt: "2026-10-07T15:40:00.000Z",
    });
  });

  it("treats a refusal an older host did not classify as service-wide", async () => {
    const { budget } = recorder({ allowed: false });
    const error = await meteredProviderFor(
      provider().provider,
      "embedding",
      MODELS,
      { budget },
    )(ctx)
      .generateEmbeddings({ content: "x", type: "text" })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ reason: "SERVICE_BUDGET", retryAt: null });
  });
});

/* -------------------------------------------------------------------------- */
/* D17: only calls that got a model response count                             */
/* -------------------------------------------------------------------------- */

const failing = (error: unknown): AIProvider => ({
  name: "vertex-ai",
  getAvailableQualities: () => ["low", "medium", "high"],
  async generateContent() {
    throw error;
  },
  async generateEmbeddings() {
    throw error;
  },
});

describe("D17: a call that got no model response gives its reservation back", () => {
  it("releases the row when the provider was never reached, and rethrows", async () => {
    const { budget, released, settled } = recorder({ usageId: "u-9" });
    const unreachable = noModelResponse(
      new ConflictError("connect ECONNREFUSED"),
    );
    await expect(
      meteredProviderFor(failing(unreachable), "menu_extraction", MODELS, {
        budget,
      })(ctx).generateContent({ prompt: "x" }),
    ).rejects.toBe(unreachable);
    expect(released).toEqual([{ usageId: "u-9", seam: "menu_extraction" }]);
    expect(settled).toEqual([]);
  });

  it("keeps the cost of a request that left and got no answer", async () => {
    // A timeout: no answer, so the allowance comes back (D17); the provider
    // may still have run it, so the money stays booked.
    const { budget, released } = recorder({ usageId: "u-7" });
    const timedOut = noModelResponse(new ConflictError("timed out"), {
      maybeBilled: true,
    });
    await expect(
      meteredProviderFor(failing(timedOut), "item_defaults", MODELS, {
        budget,
      })(ctx).generateContent({ prompt: "x" }),
    ).rejects.toBe(timedOut);
    expect(released).toEqual([
      { usageId: "u-7", seam: "item_defaults", keepCost: true },
    ]);
  });

  it("releases an embedding's row too", async () => {
    const { budget, released } = recorder({ usageId: "u-3" });
    const refused = noModelResponse(new ValidationError("400 bad request"));
    await expect(
      meteredProviderFor(failing(refused), "embedding", MODELS, { budget })(
        ctx,
      ).generateEmbeddings({ content: "x", type: "text" }),
    ).rejects.toBe(refused);
    expect(released).toEqual([{ usageId: "u-3", seam: "embedding" }]);
  });

  it("keeps the charge when a response arrived and then failed to read", async () => {
    // An unmarked failure is one that may have been billed: the safe
    // direction for a budget is to count it.
    const { budget, released } = recorder();
    const garbled = new ConflictError("returned a body that is not JSON");
    await expect(
      meteredProviderFor(failing(garbled), "item_defaults", MODELS, {
        budget,
      })(ctx).generateContent({ prompt: "x" }),
    ).rejects.toBe(garbled);
    expect(released).toEqual([]);
  });

  it("has nothing to release when the reservation wrote no row", async () => {
    const { budget, released } = recorder({ usageId: null });
    await expect(
      meteredProviderFor(
        failing(noModelResponse(new ConflictError("timeout"))),
        "menu_match",
        MODELS,
        { budget },
      )(ctx).generateContent({ prompt: "x" }),
    ).rejects.toThrow("timeout");
    expect(released).toEqual([]);
  });

  it("a failed release does not replace the call's own error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { budget, released } = recorder({ releaseThrows: true });
      const unreachable = noModelResponse(new ConflictError("unreachable"));
      await expect(
        meteredProviderFor(failing(unreachable), "recipe_photo", MODELS, {
          budget,
        })(ctx).generateContent({ prompt: "x" }),
      ).rejects.toBe(unreachable);
      expect(released).toHaveLength(1);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

/* -------------------------------------------------------------------------- */
/* The metered decider (decisions build A.3)                                  */
/* -------------------------------------------------------------------------- */

describe("meteredDeciderFor", () => {
  const ANSWERED: DecisionResponse = {
    answers: {
      is_wine: { type: "noul", value: true, probability: 0.9, confidence: 0.9 },
    },
    inputTokens: 321,
    model: "gemini-decision-1",
  };

  const fakeDecider = (
    behaviour: () => Promise<DecisionResponse> = async () => ANSWERED,
  ): { decider: Decider; calls: DecisionRequest[] } => {
    const calls: DecisionRequest[] = [];
    return {
      calls,
      decider: {
        name: "gemini-decisions",
        decide: async (request) => {
          calls.push(request);
          return behaviour();
        },
      },
    };
  };

  const REQUEST: DecisionRequest = {
    input: [
      { kind: "text", text: "x".repeat(30) },
      {
        kind: "image",
        bytes: new Uint8Array([1]),
        mimeType: "image/jpeg",
        resolution: "medium",
      },
      {
        kind: "image",
        bytes: new Uint8Array([1]),
        mimeType: "image/jpeg",
        resolution: "high",
      },
    ],
    questions: {
      a: { type: "noul", instructions: "q", whenTrue: "t", whenFalse: "f" },
      b: {
        type: "choice",
        instructions: "q",
        options: { X: "x", Y: "y" },
      },
    },
  };

  it("reserves once per call, however many questions, at text plus per-image tokens and no output", async () => {
    const rec = recorder();
    const { decider } = fakeDecider();
    await meteredDeciderFor(decider, "label_decision", {
      budget: rec.budget,
      entityType: "item_onboarding",
    })(ctx).decide(REQUEST);

    expect(rec.reserved).toHaveLength(1);
    const [reserved] = rec.reserved;
    expect(reserved).toMatchObject({
      seam: "label_decision",
      provider: "gemini-decisions",
      model: "gemini-decision-1",
      outputTokens: 0,
      entityType: "item_onboarding",
      metadata: { requestId: "r-1", questions: 2, images: 2 },
    });
    expect(reserved?.inputTokens).toBe(estimateDecisionTokens(REQUEST));
    expect(estimateDecisionTokens(REQUEST)).toBeGreaterThanOrEqual(
      Math.ceil(30 / 3) +
        DECISION_IMAGE_TOKENS.medium +
        DECISION_IMAGE_TOKENS.high,
    );
    expect(DECISION_IMAGE_TOKENS).toEqual({
      low: 280,
      medium: 560,
      high: 1120,
    });
    expect(rec.ctxs[0]).toBe(ctx);
  });

  it("settles to the reported input tokens, with no output", async () => {
    const rec = recorder();
    const { decider } = fakeDecider();
    await meteredDeciderFor(decider, "label_decision", { budget: rec.budget })(
      ctx,
    ).decide(REQUEST);
    expect(rec.settled).toEqual([
      {
        usageId: "u-1",
        seam: "label_decision",
        provider: "gemini-decisions",
        model: "gemini-decision-1",
        inputTokens: 321,
        outputTokens: 0,
      },
    ]);
  });

  it("leaves the estimate standing when the API reported no usage", async () => {
    const rec = recorder();
    const { decider } = fakeDecider(async () => ({
      ...ANSWERED,
      inputTokens: 0,
    }));
    await meteredDeciderFor(decider, "label_decision", { budget: rec.budget })(
      ctx,
    ).decide(REQUEST);
    expect(rec.settled).toEqual([]);
  });

  it("an already-aborted call reserves nothing and calls nothing", async () => {
    const rec = recorder();
    const { decider, calls } = fakeDecider();
    const error = await meteredDeciderFor(decider, "label_decision", {
      budget: rec.budget,
    })(ctx)
      .decide({ ...REQUEST, signal: AbortSignal.abort() })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(rec.reserved).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("a refusal throws BudgetExceededError and calls nothing", async () => {
    const rec = recorder({ allowed: false, usageId: null });
    const { decider, calls } = fakeDecider();
    await expect(
      meteredDeciderFor(decider, "label_decision", { budget: rec.budget })(
        ctx,
      ).decide(REQUEST),
    ).rejects.toBeInstanceOf(BudgetExceededError);
    expect(calls).toEqual([]);
  });

  it("releases on a throw that got no answer, settles nothing, and rethrows the call's error", async () => {
    const rec = recorder();
    const thrown = noModelResponse(new ConflictError("402"));
    const { decider } = fakeDecider(async () => {
      throw thrown;
    });
    const error = await meteredDeciderFor(decider, "label_decision", {
      budget: rec.budget,
    })(ctx)
      .decide(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBe(thrown);
    expect(rec.released).toEqual([{ usageId: "u-1", seam: "label_decision" }]);
    expect(rec.settled).toEqual([]);
  });

  it("keeps the reservation for a throw after an answer may have run", async () => {
    const rec = recorder();
    const thrown = new ValidationError("malformed answer");
    const { decider } = fakeDecider(async () => {
      throw thrown;
    });
    await expect(
      meteredDeciderFor(decider, "label_decision", { budget: rec.budget })(
        ctx,
      ).decide(REQUEST),
    ).rejects.toBe(thrown);
    expect(rec.released).toEqual([]);
    expect(rec.settled).toEqual([]);
  });

  it("prices every decision seam's output at zero", () => {
    for (const seam of DECISION_SEAM_NAMES) {
      expect(OUTPUT_TOKEN_ESTIMATES[seam], seam).toBe(0);
    }
  });
});
