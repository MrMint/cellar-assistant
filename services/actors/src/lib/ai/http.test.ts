/**
 * Which error class `postJson` raises, and therefore how long the outbox
 * spends retrying a model call that was never going to work.
 *
 * `image-mime.ts` states the convention this asserts: `ConflictError` makes the
 * outbox retry, `ValidationError` dead-letters on the first attempt. The
 * classification lives here because here is the last place the HTTP status
 * still exists — two frames up there is only an error class.
 *
 * Measured on the live `cellar-stack` outbox before this change: five
 * `MenuScanActor.process` rows, each a provider **400**, each 10 attempts, each
 * 17m22s wall — exactly `backoffMs`' sum. None of the ten could have differed
 * from the first.
 */
import { ConflictError, ValidationError } from "@cellar-assistant/contracts";
import { describe, expect, it, vi } from "vitest";
import { isTransientStatus, postJson, withImageContext } from "./http.ts";
import { requireImageMime } from "./image-mime.ts";
import { isNoModelResponse, mayHaveBeenBilled } from "./no-response.ts";
import type { FetchLike } from "./types.ts";

/** A `fetch` that answers one canned status, with a body worth reporting. */
const answering = (status: number, body = '{"error":"nope"}'): FetchLike =>
  (async () => new Response(body, { status })) as unknown as FetchLike;

const call = (fetchImpl: FetchLike): Promise<unknown> =>
  postJson({
    url: "http://provider.test/api/chat",
    body: { prompt: "p" },
    timeoutMs: 1_000,
    provider: "ollama",
    what: "generateContent",
    fetchImpl,
  });

describe("isTransientStatus", () => {
  it("treats server errors, timeouts and rate limits as worth retrying", () => {
    for (const status of [500, 502, 503, 504, 408, 429]) {
      expect(isTransientStatus(status)).toBe(true);
    }
  });

  it("treats the other client errors as permanent", () => {
    for (const status of [400, 401, 403, 404, 413, 422]) {
      expect(isTransientStatus(status)).toBe(false);
    }
  });

  it("errs toward retrying anything it does not recognise as a client error", () => {
    // Not reachable through `!response.ok`, but the predicate is exported and
    // the safe direction is "retry", never "bury".
    expect(isTransientStatus(200)).toBe(true);
  });
});

describe("postJson picks the class from the status", () => {
  it("a 402 is AI_BILLING and logs the billing alert's line, with no key or body (FR-5)", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = await postJson({
        url: "https://aiplatform.googleapis.com/v1/x:generateContent?key=SECRET-KEY",
        body: { prompt: "p" },
        headers: { authorization: "Bearer SECRET-TOKEN" },
        timeoutMs: 1_000,
        provider: "vertex-ai",
        what: "generateContent",
        fetchImpl: answering(402, '{"account":"acct-12345 SECRET-KEY"}'),
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).reason).toBe("AI_BILLING");
      expect(isNoModelResponse(error)).toBe(true);
      const lines = logged.mock.calls.map((args) => String(args[0]));
      const billing = lines.filter((line) =>
        line.startsWith("[ai.billing_refused]"),
      );
      expect(billing).toEqual([
        '[ai.billing_refused] vertex-ai generateContent refused for billing (402) {"ai.provider":"vertex-ai","ai.what":"generateContent"}',
      ]);
    } finally {
      logged.mockRestore();
    }
  });

  it("a 400 is permanent: it dead-letters instead of burning ten attempts", async () => {
    await expect(call(answering(400))).rejects.toBeInstanceOf(ValidationError);
  });

  it("bad credentials and a missing model are permanent too", async () => {
    await expect(call(answering(401))).rejects.toBeInstanceOf(ValidationError);
    await expect(call(answering(404))).rejects.toBeInstanceOf(ValidationError);
  });

  it("a 503 stays retryable — the provider is unwell, not wrong", async () => {
    await expect(call(answering(503))).rejects.toBeInstanceOf(ConflictError);
  });

  it("a 429 stays retryable: backoff is the correct response to throttling", async () => {
    await expect(call(answering(429))).rejects.toBeInstanceOf(ConflictError);
  });

  it("reports the status and the body either way", async () => {
    // The class decides the schedule; it must not cost the operator detail.
    await expect(call(answering(400, '{"error":"bad image"}'))).rejects.toThrow(
      /failed \(400\).*bad image/s,
    );
  });

  it("an unreachable provider is retryable, not permanent", async () => {
    const refused: FetchLike = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as FetchLike;
    await expect(call(refused)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("D17: which failures prove no model answered", () => {
  const caught = (promise: Promise<unknown>) =>
    promise.then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: unknown) => error,
    );

  it("marks an unreachable provider and every HTTP error status", async () => {
    const refused: FetchLike = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as FetchLike;
    const unreachable = await caught(call(refused));
    expect(isNoModelResponse(unreachable)).toBe(true);
    // The request may have reached the provider before the transport failed.
    expect(mayHaveBeenBilled(unreachable)).toBe(true);
    for (const status of [400, 401, 404, 429, 500, 503]) {
      const error = await caught(call(answering(status)));
      expect(isNoModelResponse(error)).toBe(true);
      // An error status is a refusal: nothing ran, nothing to bill.
      expect(mayHaveBeenBilled(error)).toBe(false);
    }
  });

  it("N09: the caller's signal aborts the request; the cost stays booked, nothing counts as an answer", async () => {
    let sent: AbortSignal | undefined;
    const hanging: FetchLike = ((
      _url: string,
      init?: { signal?: AbortSignal },
    ) =>
      new Promise((_, reject) => {
        sent = init?.signal;
        init?.signal?.addEventListener("abort", () =>
          reject(new Error("This operation was aborted")),
        );
      })) as unknown as FetchLike;
    const controller = new AbortController();
    const pending = caught(
      postJson({
        url: "http://provider.test/api/chat",
        body: { prompt: "p" },
        timeoutMs: 60_000,
        provider: "ollama",
        what: "generateContent",
        fetchImpl: hanging,
        signal: controller.signal,
      }),
    );
    controller.abort();
    const error = await pending;
    expect(sent?.aborted).toBe(true);
    expect(error).toBeInstanceOf(ConflictError);
    expect(String((error as Error).message)).toContain("cancelled");
    expect(isNoModelResponse(error)).toBe(true);
    expect(mayHaveBeenBilled(error)).toBe(true);
  });

  it("N09: an already-aborted signal sends nothing, so nothing can be billed", async () => {
    let calls = 0;
    const counting: FetchLike = (async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    }) as unknown as FetchLike;
    const error = await caught(
      postJson({
        url: "http://provider.test/api/chat",
        body: { prompt: "p" },
        timeoutMs: 1_000,
        provider: "ollama",
        what: "generateContent",
        fetchImpl: counting,
        signal: AbortSignal.abort(),
      }),
    );
    expect(calls).toBe(0);
    expect(isNoModelResponse(error)).toBe(true);
    expect(mayHaveBeenBilled(error)).toBe(false);
  });

  it("does not mark a 200 whose body could not be read — that was an answer", async () => {
    const error = await caught(call(answering(200, "not json")));
    expect(error).toBeInstanceOf(ConflictError);
    expect(isNoModelResponse(error)).toBe(false);
  });

  it("keeps the mark, the class and the reason through withImageContext", async () => {
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    const error = await caught(
      withImageContext([image], () => call(answering(400))),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(isNoModelResponse(error)).toBe(true);
  });

  it("marks an image refused before the request was sent", () => {
    let error: unknown;
    try {
      requireImageMime(new Uint8Array([1, 2, 3]), ["image/png"], "test");
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ValidationError);
    expect(isNoModelResponse(error)).toBe(true);
  });

  it("does not mark an ordinary error", () => {
    expect(isNoModelResponse(new ConflictError("x"))).toBe(false);
    expect(isNoModelResponse("a string")).toBe(false);
    expect(isNoModelResponse(null)).toBe(false);
  });
});
