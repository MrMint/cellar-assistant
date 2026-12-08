/**
 * The Gemini decider against a fake transport: what it sends, how it reads
 * the answers back, and which failures are retried, refused or billed.
 *
 *   bun run --bun vitest run src/lib/ai/gemini-decisions.test.ts
 */
import {
  type ActorError,
  ConflictError,
  ValidationError,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import type { DecisionRequest } from "./decider-types.ts";
import {
  createGeminiDecider,
  DECISIONS_URL,
  DecisionBlockedError,
} from "./gemini-decisions.ts";
import { isNoModelResponse, mayHaveBeenBilled } from "./no-response.ts";
import type { FetchLike } from "./types.ts";

const KEY = "AIzaSy-test-key-0123456789";

type Sent = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
};

/** Answers each call with the next scripted response; records what it got. */
const transport = (
  ...script: ReadonlyArray<{ status: number; body: unknown } | Error>
): { fetch: FetchLike; sent: Sent[] } => {
  const sent: Sent[] = [];
  let n = 0;
  const fetch: FetchLike = async (url, init) => {
    sent.push({
      url,
      headers: init?.headers ?? {},
      body: JSON.parse(init?.body ?? "{}") as Record<string, unknown>,
    });
    const next = script[Math.min(n, script.length - 1)];
    n += 1;
    if (next === undefined) throw new Error("no script");
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      text: async () =>
        typeof next.body === "string" ? next.body : JSON.stringify(next.body),
    };
  };
  return { fetch, sent };
};

const sleeps: number[] = [];
const decider = (fetch: FetchLike, maxAttempts = 3) =>
  createGeminiDecider(
    {
      apiKey: KEY,
      timeoutMs: 1000,
      maxAttempts,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
    fetch,
  );

const REQUEST: DecisionRequest = {
  input: [
    { kind: "text", text: "A bottle of Rioja." },
    {
      kind: "image",
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/jpeg",
      resolution: "low",
    },
  ],
  questions: {
    is_wine: {
      type: "noul",
      instructions: "Is this wine?",
      whenTrue: "It is wine.",
      whenFalse: "It is not wine.",
    },
    country: {
      type: "choice",
      instructions: "Which country?",
      options: { SPAIN: "Spain", FRANCE: "France" },
    },
    body: {
      type: "score",
      instructions: "How full-bodied?",
      levels: ["light", "medium", "full"],
    },
  },
};

const OK = {
  status: 200,
  body: {
    model: "gemini-decision-1",
    answers: {
      is_wine: { type: "noul", noul: 0.93, confidence: 0.93 },
      country: {
        type: "choice",
        choice: "SPAIN",
        probabilities: { SPAIN: 0.8, FRANCE: 0.2 },
        confidence: 0.8,
      },
      body: {
        type: "score",
        score: 2,
        probabilities: { "0": 0.1, "1": 0.2, "2": 0.7 },
        confidence: 0.7,
      },
    },
    usage: { total_input_tokens: 412 },
  },
};

describe("the request", () => {
  it("POSTs snake_case to /v1beta/decisions with the key in a header only", async () => {
    const { fetch, sent } = transport(OK);
    await decider(fetch).decide(REQUEST);
    expect(sent).toHaveLength(1);
    const [call] = sent;
    expect(call?.url).toBe(DECISIONS_URL);
    expect(call?.url).not.toContain(KEY);
    expect(call?.headers["x-goog-api-key"]).toBe(KEY);
    expect(call?.body).toEqual({
      model: "gemini-decision-1",
      input: [
        { type: "text", text: "A bottle of Rioja." },
        {
          type: "image",
          data: "AQID",
          mime_type: "image/jpeg",
          resolution: "low",
        },
      ],
      questions: {
        is_wine: {
          type: "noul",
          instructions: "Is this wine?",
          criteria: {
            true_description: "It is wine.",
            false_description: "It is not wine.",
          },
        },
        country: {
          type: "choice",
          instructions: "Which country?",
          criteria: { SPAIN: "Spain", FRANCE: "France" },
        },
        body: {
          type: "score",
          instructions: "How full-bodied?",
          criteria: ["light", "medium", "full"],
        },
      },
    });
  });

  it("maps illegal option ids to o<index> on the wire and back in the answer", async () => {
    const { fetch, sent } = transport({
      status: 200,
      body: {
        answers: {
          style: {
            type: "choice",
            choice: "o1",
            probabilities: { o0: 0.1, o1: 0.9 },
            confidence: 0.9,
          },
        },
        usage: { total_input_tokens: 10 },
      },
    });
    const response = await decider(fetch).decide({
      input: [{ kind: "text", text: "x" }],
      questions: {
        style: {
          type: "choice",
          instructions: "Style?",
          options: { "Pinot Noir": "a", Rosé: "b" },
        },
      },
    });
    const questions = sent[0]?.body.questions as Record<
      string,
      { criteria: Record<string, string> }
    >;
    expect(questions.style?.criteria).toEqual({ o0: "a", o1: "b" });
    expect(response.answers.style).toEqual({
      type: "choice",
      value: "Rosé",
      probabilities: { "Pinot Noir": 0.1, Rosé: 0.9 },
      confidence: 0.9,
    });
  });

  it("refuses a bad question key or option count before sending anything", async () => {
    const { fetch, sent } = transport(OK);
    await expect(
      decider(fetch).decide({
        input: [],
        questions: {
          Bad: { type: "noul", instructions: "", whenTrue: "", whenFalse: "" },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      decider(fetch).decide({
        input: [],
        questions: {
          one: { type: "choice", instructions: "", options: { A: "a" } },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(sent).toHaveLength(0);
  });
});

describe("the answer", () => {
  it("maps every answer type to camelCase and takes usage.total_input_tokens", async () => {
    const { fetch } = transport(OK);
    const response = await decider(fetch).decide(REQUEST);
    expect(response).toEqual({
      model: "gemini-decision-1",
      inputTokens: 412,
      answers: {
        is_wine: {
          type: "noul",
          value: true,
          probability: 0.93,
          confidence: 0.93,
        },
        country: {
          type: "choice",
          value: "SPAIN",
          probabilities: { SPAIN: 0.8, FRANCE: 0.2 },
          confidence: 0.8,
        },
        body: {
          type: "score",
          value: 2,
          probabilities: [0.1, 0.2, 0.7],
          confidence: 0.7,
        },
      },
    });
  });

  it("a noul under one half is false, with probability still P(true)", async () => {
    const { fetch } = transport({
      status: 200,
      body: {
        answers: { is_wine: { type: "noul", noul: 0.2, confidence: 0.8 } },
      },
    });
    const response = await decider(fetch).decide({
      input: [],
      questions: { is_wine: REQUEST.questions.is_wine ?? never() },
    });
    expect(response.answers.is_wine).toEqual({
      type: "noul",
      value: false,
      probability: 0.2,
      confidence: 0.8,
    });
    expect(response.inputTokens).toBe(0);
  });

  it("a missing answer is an error, never a default", async () => {
    const { fetch } = transport({
      status: 200,
      body: { answers: {}, usage: { total_input_tokens: 5 } },
    });
    await expect(decider(fetch).decide(REQUEST)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("a prompt_feedback.block_reason raises the blocked-prompt error", async () => {
    const { fetch } = transport({
      status: 200,
      body: { prompt_feedback: { block_reason: "SAFETY" } },
    });
    const error = await decider(fetch)
      .decide(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DecisionBlockedError);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as DecisionBlockedError).blockReason).toBe("SAFETY");
  });
});

describe("failures", () => {
  it("402 is AI_BILLING, released, and never retried", async () => {
    sleeps.length = 0;
    const { fetch, sent } = transport({ status: 402, body: "no credit" });
    const error = await decider(fetch)
      .decide(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ActorError).reason).toBe("AI_BILLING");
    expect(isNoModelResponse(error)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it.each([429, 500, 503, 408])("retries %i, then answers", async (status) => {
    sleeps.length = 0;
    const { fetch, sent } = transport({ status, body: "busy" }, OK);
    const response = await decider(fetch).decide(REQUEST);
    expect(response.inputTokens).toBe(412);
    expect(sent).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
  });

  it("gives up after maxAttempts with a retriable ConflictError", async () => {
    const { fetch, sent } = transport({ status: 503, body: "down" });
    const error = await decider(fetch, 3)
      .decide(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(isNoModelResponse(error)).toBe(true);
    expect(sent).toHaveLength(3);
  });

  it("does not retry a 400", async () => {
    const { fetch, sent } = transport({ status: 400, body: "bad" });
    await expect(decider(fetch).decide(REQUEST)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(sent).toHaveLength(1);
  });

  it("sends nothing for an already-aborted call", async () => {
    const { fetch, sent } = transport(OK);
    const error = await decider(fetch)
      .decide({ ...REQUEST, signal: AbortSignal.abort() })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(isNoModelResponse(error)).toBe(true);
    expect(mayHaveBeenBilled(error)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("does not retry a transport failure, and keeps its cost booked", async () => {
    const { fetch, sent } = transport(new Error("socket hang up"));
    const error = await decider(fetch)
      .decide(REQUEST)
      .catch((e: unknown) => e);
    expect(mayHaveBeenBilled(error)).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("never puts the key in an error, even when the server echoes it", async () => {
    for (const failure of [
      { status: 400, body: `bad key ${KEY}` },
      { status: 402, body: `account for ${KEY}` },
      { status: 503, body: `retry ${KEY}` },
      new Error(`connect failed for ${KEY}`),
      { status: 200, body: `not json ${KEY}` },
    ]) {
      const { fetch } = transport(failure);
      const error = await decider(fetch, 1)
        .decide(REQUEST)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(String((error as Error).message)).not.toContain(KEY);
      expect(String((error as Error).stack)).not.toContain(KEY);
    }
  });
});

function never(): never {
  throw new Error("unreachable");
}
