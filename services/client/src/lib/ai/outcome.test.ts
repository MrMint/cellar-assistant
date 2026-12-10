/**
 * N07's mapper, as a table. The property that matters most is the negative
 * one: no outcome ever carries the actor's own message, which is where
 * "Set AI_PROVIDER=ollama…" used to reach a person.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ActorErrorReason } from "@/lib/api/errors";
import { type AiFailureLike, aiOutcome, retryPhrase } from "./outcome.ts";

const now = new Date("2026-10-07T12:00:00.000Z");
const opts = { now, locale: "en-US", timeZone: "UTC" } as const;

const failure = (over: Partial<AiFailureLike>): AiFailureLike => ({
  code: "CONFLICT",
  reason: null,
  retryAt: null,
  ...over,
});

describe("aiOutcome", () => {
  test("AI_UNCONFIGURED is unavailable: no retry, no operator text, the fallback offered", () => {
    const outcome = aiOutcome(failure({ reason: "AI_UNCONFIGURED" }), {
      ...opts,
      fallback: "fill in the details yourself",
    });
    assert.equal(outcome.kind, "unavailable");
    assert.equal(outcome.canRetry, false);
    assert.match(outcome.message, /fill in the details yourself/);
    assert.doesNotMatch(
      `${outcome.title} ${outcome.message}`,
      /AI_PROVIDER|ollama|provider|configur/i,
    );
  });

  test("AI_BILLING is unavailable like AI_UNCONFIGURED: no retry, never billing words (FR-4)", () => {
    const plain = aiOutcome(failure({ reason: "AI_BILLING" }), opts);
    assert.equal(plain.kind, "unavailable");
    assert.equal(plain.canRetry, false);
    assert.equal(plain.tone, "neutral");
    const named = aiOutcome(failure({ reason: "AI_BILLING" }), {
      ...opts,
      paused: "reading labels",
      fallback: "fill in the details yourself",
    });
    assert.equal(named.title, "Reading labels is paused");
    assert.match(named.message, /fill in the details yourself/);
    for (const outcome of [plain, named]) {
      assert.doesNotMatch(
        `${outcome.title} ${outcome.message}`,
        /bill|credit|money|pay|didn't go through|try again/i,
      );
    }
  });

  test("IMAGE_SEARCH_UNAVAILABLE reads the same as any unavailable feature", () => {
    assert.equal(
      aiOutcome(failure({ reason: "IMAGE_SEARCH_UNAVAILABLE" })).kind,
      "unavailable",
    );
  });

  test("USER_CAP says when, in the viewer's terms", () => {
    const sameDay = aiOutcome(
      failure({
        code: "BUDGET_EXCEEDED",
        reason: "USER_CAP",
        retryAt: "2026-10-07T15:40:00.000Z",
      }),
      opts,
    );
    assert.equal(sameDay.kind, "user-cap");
    assert.equal(sameDay.message, "You can try again after 3:40 PM.");
    assert.equal(sameDay.retryAt, "2026-10-07T15:40:00.000Z");
    assert.equal(sameDay.tone, "warning");

    const nextDay = aiOutcome(
      failure({
        code: "BUDGET_EXCEEDED",
        reason: "USER_CAP",
        retryAt: "2026-10-08T09:05:00.000Z",
      }),
      opts,
    );
    assert.equal(nextDay.message, "You can try again tomorrow after 9:05 AM.");
  });

  test("SERVICE_BUDGET names the month, or just 'later' when nothing clears it", () => {
    assert.match(
      aiOutcome(
        failure({
          code: "BUDGET_EXCEEDED",
          reason: "SERVICE_BUDGET",
          retryAt: "2026-11-01T00:00:00.000Z",
        }),
        opts,
      ).message,
      /Try again after Nov 1\./,
    );
    assert.match(
      aiOutcome(
        failure({ code: "BUDGET_EXCEEDED", reason: "SERVICE_BUDGET" }),
        opts,
      ).message,
      /Try again later\./,
    );
  });

  test("a budget refusal with no reason (an older API) is treated as service-wide", () => {
    assert.equal(
      aiOutcome(failure({ code: "BUDGET_EXCEEDED" }), opts).kind,
      "service-budget",
    );
  });

  test("NOTHING_READ asks for a better photo, not a retry", () => {
    const outcome = aiOutcome(failure({ reason: "NOTHING_READ" }), opts);
    assert.equal(outcome.kind, "nothing-read");
    assert.equal(outcome.canRetry, false);
  });

  test("LOOKS_LIKE_MENU offers the menu scan, not a retry (X05)", () => {
    const outcome = aiOutcome(
      failure({ code: "VALIDATION", reason: "LOOKS_LIKE_MENU" }),
      opts,
    );
    assert.equal(outcome.kind, "looks-like-menu");
    assert.equal(outcome.title, "Looks like a menu");
    assert.equal(outcome.canRetry, false);
    assert.notEqual(outcome.tone, "danger");
  });

  test("a transport failure or a transient CONFLICT is retryable", () => {
    assert.equal(aiOutcome(failure({ code: "TRANSPORT" })).canRetry, true);
    assert.equal(aiOutcome(failure({ code: "CONFLICT" })).kind, "retryable");
  });

  test("a reason this build does not know falls back to the code", () => {
    const unknown = "SOMETHING_NEW" as ActorErrorReason;
    assert.equal(
      aiOutcome(failure({ code: "VALIDATION", reason: unknown })).kind,
      "rejected",
    );
  });

  test("never carries the actor's message — there is no field for it", () => {
    for (const reason of [
      null,
      "AI_UNCONFIGURED",
      "AI_BILLING",
      "USER_CAP",
      "SERVICE_BUDGET",
      "NOTHING_READ",
      "LOOKS_LIKE_MENU",
    ] as const) {
      for (const code of [
        "CONFLICT",
        "VALIDATION",
        "BUDGET_EXCEEDED",
        "TRANSPORT",
      ] as const) {
        const outcome = aiOutcome({ code, reason, retryAt: null }, opts);
        assert.doesNotMatch(
          `${outcome.title} ${outcome.message}`,
          /AI_PROVIDER|ollama|Something went wrong/i,
        );
      }
    }
  });
});

describe("aiOutcome: what the person handed over", () => {
  test("a refused text search never talks about a photo", () => {
    const outcome = aiOutcome(failure({ code: "VALIDATION" }), {
      ...opts,
      subject: "search",
    });
    assert.equal(outcome.kind, "rejected");
    assert.doesNotMatch(outcome.message, /photo/i);
    assert.match(
      aiOutcome(failure({ code: "VALIDATION" }), opts).message,
      /photo/,
    );
  });

  test("the fallback ends every message, a spent allowance included", () => {
    for (const over of [
      { reason: "USER_CAP" as const, code: "BUDGET_EXCEEDED" as const },
      { code: "CONFLICT" as const },
    ]) {
      assert.match(
        aiOutcome(failure(over), { ...opts, fallback: "type it in" }).message,
        /You can type it in\.$/,
      );
    }
  });
});

describe("retryPhrase", () => {
  test("is null for a missing, unparseable or past time", () => {
    assert.equal(retryPhrase(null, opts), null);
    assert.equal(retryPhrase("soon", opts), null);
    assert.equal(retryPhrase("2026-10-07T11:00:00.000Z", opts), null);
  });

  test("without `now`, reads the app clock (the fixture day), not the wall clock (H-43)", () => {
    const g = globalThis as { document?: { cookie: string } };
    const had = "document" in g;
    const before = g.document;
    // lib/clock's now() is the ca-fixture-now instant outside production.
    g.document = { cookie: "ca-fixture-now=2026-10-07T12:00:00.000Z" };
    try {
      assert.equal(
        retryPhrase("2026-10-07T15:40:00.000Z", {
          locale: "en-US",
          timeZone: "UTC",
        }),
        "after 3:40 PM",
      );
    } finally {
      if (had) g.document = before;
      else delete g.document;
    }
  });
});
