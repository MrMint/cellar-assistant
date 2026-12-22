/**
 * N07: the Insights tab never says "Generating" for a list that will not
 * generate. Each case is one way the old inference was wrong.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type InsightsViewInput,
  insightsLimitNotice,
  insightsView,
  LAST_UPDATE_FAILED,
  shouldRequestInsights,
} from "./insights-view.ts";

const now = new Date("2026-10-07T12:00:00.000Z");
const opts = { now, locale: "en-US", timeZone: "UTC" } as const;

const view = (over: Partial<InsightsViewInput>) =>
  insightsView(
    {
      status: "PENDING",
      failureReason: null,
      retryAt: null,
      hasInsights: false,
      itemCount: 5,
      ...over,
    },
    opts,
  );

describe("insightsView", () => {
  test("PENDING with nothing yet: the skeleton, and a poll", () => {
    assert.deepEqual(view({}), {
      generating: true,
      poll: true,
      notice: null,
      hint: null,
      off: false,
    });
  });

  test("UNAVAILABLE is AI off (LST-90): a quiet line, never the red card", () => {
    const result = view({ status: "UNAVAILABLE" });
    assert.equal(result.off, true);
    assert.equal(result.generating, false);
    assert.equal(result.poll, false);
    assert.equal(result.notice, null);
  });

  test("AI off by capability (LST-90): off even when insights were written", () => {
    for (const status of ["READY", "PENDING", "FAILED", "IDLE"] as const) {
      const result = view({ status, hasInsights: true, aiOffered: false });
      assert.equal(result.off, true, status);
      assert.equal(result.notice, null, status);
      assert.equal(result.poll, false, status);
    }
    assert.equal(view({ status: "READY", aiOffered: true }).off, false);
    assert.equal(
      view({ status: "NOT_ENOUGH_ENTRIES", aiOffered: false }).off,
      false,
    );
  });

  test("H-43: without an explicit now it reads the app clock, not the wall", () => {
    const fixtureDay = "2030-01-01T00:00:00.000Z";
    const holder = globalThis as { document?: { cookie: string } };
    const before = holder.document;
    holder.document = {
      cookie: `ca-fixture-now=${encodeURIComponent(fixtureDay)}`,
    };
    try {
      // A refresh one minute after the fixture instant: soon on the app clock,
      // years off on the wall clock.
      const result = insightsView({
        status: "PENDING",
        failureReason: null,
        retryAt: "2030-01-01T00:01:00.000Z",
        hasInsights: false,
        itemCount: 5,
      });
      assert.equal(result.generating, true);
    } finally {
      holder.document = before;
    }
  });

  test("FAILED on a spent allowance says when, and does not poll", () => {
    const result = view({
      status: "FAILED",
      failureReason: "USER_CAP",
      retryAt: "2026-10-07T15:40:00.000Z",
    });
    assert.equal(result.generating, false);
    assert.equal(result.poll, false);
    assert.equal(result.notice?.kind, "user-cap");
    // MC-quota: the kit's words, with the reset.
    assert.equal(result.notice?.title, "You've used your AI insights for now");
    assert.match(result.notice?.message ?? "", /after 3:40 PM/);
  });

  test("FAILED with no reason: the owner can try again, a visitor can't (LISTS-18)", () => {
    const visitor = view({ status: "FAILED" });
    assert.equal(visitor.notice?.title, "Couldn't generate insights");
    assert.equal(visitor.notice?.canRetry, false);
    const owner = view({ status: "FAILED", isOwner: true });
    assert.equal(owner.notice?.title, "Couldn't generate insights");
    assert.equal(owner.notice?.canRetry, true);
  });

  test("FAILED NOTHING_READ asks for more detail on the entries", () => {
    assert.match(
      view({ status: "FAILED", failureReason: "NOTHING_READ" }).notice
        ?.message ?? "",
      /names or notes/,
    );
  });

  test("a refresh held by the daily limit keeps the old insights and says when", () => {
    const result = view({
      hasInsights: true,
      retryAt: "2026-10-08T09:00:00.000Z",
    });
    assert.equal(result.generating, false);
    assert.equal(result.poll, false);
    assert.match(result.hint ?? "", /tomorrow after 9:00 AM/);
  });

  test("a refresh far off shows no skeleton even with nothing generated yet", () => {
    const result = view({ retryAt: "2026-10-08T09:00:00.000Z" });
    assert.equal(result.generating, false);
    assert.equal(result.poll, false);
  });

  test("NOT_ENOUGH_ENTRIES and IDLE are quiet hints", () => {
    assert.match(
      view({ status: "NOT_ENOUGH_ENTRIES", itemCount: 2 }).hint ?? "",
      /at least 3/,
    );
    assert.equal(
      view({ status: "NOT_ENOUGH_ENTRIES", itemCount: 0 }).hint,
      null,
    );
    assert.match(
      view({ status: "IDLE" }).hint ?? "",
      /No insights written yet/,
    );
  });

  test("L12: the owner's IDLE list of 3+ shows the working card while it writes", () => {
    const owner = view({ status: "IDLE", isOwner: true, itemCount: 3 });
    assert.equal(owner.generating, true);
    assert.equal(owner.poll, false);
    assert.equal(owner.hint, null);
    // A visitor's IDLE list is quiet: nothing is written for them.
    const visitor = view({ status: "IDLE", isOwner: false, itemCount: 3 });
    assert.equal(visitor.generating, false);
  });

  test("no line assumes the viewer is the list's creator", () => {
    // A shared list is read by friends too; none of these is theirs to act on.
    for (const over of [
      { status: "NOT_ENOUGH_ENTRIES" as const, itemCount: 2 },
      { status: "IDLE" as const },
      { hasInsights: true },
      { hasInsights: true, retryAt: "2026-10-08T09:00:00.000Z" },
      { status: "FAILED" as const, failureReason: "NOTHING_READ" as const },
      { status: "FAILED" as const },
    ]) {
      const result = view(over);
      const words = `${result.hint ?? ""} ${result.notice?.title ?? ""} ${result.notice?.message ?? ""}`;
      assert.doesNotMatch(words, /\byour\b|\bRank\b|\bAdd a few\b/i);
    }
  });

  test("W3-10 / F-97: a failed update under a standing read is one quiet line, never the failure card", () => {
    for (const failureReason of [null, "NOTHING_READ", "USER_CAP"] as const) {
      assert.deepEqual(
        view({ status: "FAILED", hasInsights: true, failureReason }),
        {
          generating: false,
          poll: false,
          notice: null,
          hint: LAST_UPDATE_FAILED,
          off: false,
        },
      );
    }
    // With nothing written yet, the failure is still the news.
    assert.notEqual(view({ status: "FAILED" }).notice, null);
  });

  test("READY is nothing but the insights", () => {
    assert.deepEqual(view({ status: "READY", hasInsights: true }), {
      generating: false,
      poll: false,
      notice: null,
      hint: null,
      off: false,
    });
  });

  test("an older API without a status falls back to the old inference", () => {
    assert.equal(view({ status: null }).generating, true);
    assert.equal(view({ status: null, itemCount: 2 }).generating, false);
  });
});

describe("shouldRequestInsights (L12)", () => {
  const ask = (over: Partial<Parameters<typeof shouldRequestInsights>[0]>) =>
    shouldRequestInsights({
      status: "IDLE",
      itemCount: 3,
      isOwner: true,
      ...over,
    });

  test("the owner's IDLE list of 3 or more asks", () => {
    assert.equal(ask({}), true);
    assert.equal(ask({ itemCount: 40 }), true);
  });

  test("a stranger's list never asks: the write is the owner's", () => {
    assert.equal(ask({ isOwner: false }), false);
  });

  test("under 3 entries, or any status but IDLE, never asks", () => {
    assert.equal(ask({ itemCount: 2 }), false);
    for (const status of [
      "PENDING",
      "READY",
      "FAILED",
      "UNAVAILABLE",
      "NOT_ENOUGH_ENTRIES",
      null,
    ] as const) {
      assert.equal(ask({ status }), false, String(status));
    }
  });
});

describe("insightsLimitNotice (MC-quota)", () => {
  test("a quota refusal names the limit, with the reset (LISTS-18)", () => {
    const notice = insightsLimitNotice(
      {
        code: "BUDGET_EXCEEDED",
        reason: "USER_CAP",
        retryAt: "2026-10-07T15:40:00.000Z",
      },
      opts,
    );
    assert.equal(notice.title, "You've used your AI insights for now");
    assert.match(notice.message, /after 3:40 PM/);
  });

  test("any other refusal is the plain couldn't-write notice", () => {
    const notice = insightsLimitNotice(
      { code: "FORBIDDEN", reason: null, retryAt: null },
      opts,
    );
    assert.notEqual(notice.title, "You've used your AI insights for now");
  });
});
