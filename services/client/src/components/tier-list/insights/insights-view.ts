/**
 * What the Insights tab shows for a list's `insightsStatus` — N07.
 *
 * The panel used to decide this itself: no `aiInsights` and three or more
 * entries meant a "Generating Insights" skeleton, polled eight times and then
 * left on screen for good. That was the wrong answer whenever generation
 * could not happen (no AI provider, a spent allowance, a dead-lettered
 * delivery), and the panel could not know. The server now says
 * (`TierList.insightsStatus`), and this turns the status into a view model.
 *
 * Every line is worded for whoever is looking — the creator, or a friend
 * reading a shared list — so none of them says "your" or asks for an edit
 * only the creator could make. (A per-user limit, the one outcome that is
 * about a person, only ever reaches the creator: the actor redacts it for
 * everyone else.)
 *
 * Pure — no React, no router — so the markup can change (the shadcn
 * migration) without touching the rules, and the rules are tested as data.
 */

import type { AiOutcome } from "@/lib/ai/outcome";
import { aiOutcome, retryPhrase } from "@/lib/ai/outcome";
import type { ActorErrorReason } from "@/lib/api/errors";
import { now as clockNow } from "@/lib/clock";

export type InsightsStatus =
  | "NOT_ENOUGH_ENTRIES"
  | "UNAVAILABLE"
  | "PENDING"
  | "FAILED"
  | "READY"
  | "IDLE";

/** The fewest entries insights run on (`MIN_GROUNDED_ENTRIES` server-side). */
export const MIN_INSIGHT_ENTRIES = 3;

/** A refresh further off than this is not worth polling for. */
const POLL_HORIZON_MS = 2 * 60_000;

export type InsightsViewInput = {
  /** `null` from an API older than N07 — derived the old way, but bounded. */
  readonly status: InsightsStatus | null;
  readonly failureReason: ActorErrorReason | null;
  readonly retryAt: string | null;
  readonly hasInsights: boolean;
  readonly itemCount: number;
  /**
   * L12: whether the viewer owns the list — the one person whose first open
   * writes it (`shouldRequestInsights`). Absent reads as a visitor.
   */
  readonly isOwner?: boolean;
  /**
   * LST-90: whether the deployment offers generated insights
   * (`viewer.aiCapabilities.tierListInsights`). Absent reads as offered, as
   * `isOffered` does before the answer arrives.
   */
  readonly aiOffered?: boolean;
};

export type InsightsView = {
  /** The skeleton card: only while an answer is genuinely on its way. */
  readonly generating: boolean;
  /** Whether the page should re-fetch to pick the answer up. */
  readonly poll: boolean;
  /** A status card in place of the skeleton (unavailable, a limit, a failure). */
  readonly notice: AiOutcome | null;
  /** One quiet line: what will happen next, when nothing is wrong. */
  readonly hint: string | null;
  /**
   * LST-90: the AI is off here. The card says so quietly ("AI is off",
   * Settings) and the charts carry on; never the red failure card.
   */
  readonly off: boolean;
};

const quiet = (hint: string | null = null): InsightsView => ({
  generating: false,
  poll: false,
  notice: null,
  hint,
  off: false,
});

const OFF: InsightsView = { ...quiet(), off: true };

/** W3-10: the quiet note under a read whose latest update failed. */
export const LAST_UPDATE_FAILED =
  "The last update didn't finish. This is the previous read.";

export const insightsView = (
  input: InsightsViewInput,
  options: { now?: Date; locale?: string; timeZone?: string } = {},
): InsightsView => {
  // H-43: the app clock, so a fixture's day is the board's day.
  const now = options.now ?? new Date(clockNow());
  const status = input.status ?? legacyStatus(input);
  if (input.aiOffered === false && status !== "NOT_ENOUGH_ENTRIES") return OFF;

  // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check -- status is the API's insights status; READY and any status the server adds show the quiet panel with the insights already drawn
  switch (status) {
    case "NOT_ENOUGH_ENTRIES":
      return quiet(
        input.itemCount === 0
          ? null
          : `Insights appear once this list has at least ${MIN_INSIGHT_ENTRIES} entries.`,
      );
    case "UNAVAILABLE":
      return OFF;
    case "PENDING": {
      const at = input.retryAt === null ? null : Date.parse(input.retryAt);
      const soon = at === null || at - now.getTime() <= POLL_HORIZON_MS;
      const when = retryPhrase(input.retryAt, { ...options, now });
      if (input.hasInsights) {
        return {
          ...quiet(
            when === null
              ? "This list has changed. Updated insights are on the way."
              : `This list has changed. Insights refresh at most once a day; the next one is ${when}.`,
          ),
          poll: soon,
        };
      }
      return { ...quiet(), generating: soon, poll: soon };
    }
    case "FAILED": {
      // W3-10: a previous read still stands, so it shows alone; the failed
      // update is one quiet line under it, never the failure card beside it.
      if (input.hasInsights) return quiet(LAST_UPDATE_FAILED);
      const outcome = aiOutcome(
        {
          code: null,
          reason: input.failureReason,
          retryAt: input.retryAt,
        },
        { ...options, now },
      );
      return {
        ...quiet(),
        notice:
          outcome.kind === "user-cap"
            ? limitReached(outcome)
            : outcome.kind === "retryable" || outcome.kind === "rejected"
              ? {
                  ...outcome,
                  title: "Couldn't generate insights",
                  message:
                    "That attempt didn't finish. Insights are asked for again whenever the list changes.",
                  canRetry: false,
                }
              : outcome.kind === "nothing-read"
                ? {
                    ...outcome,
                    title: "Not enough to go on yet",
                    message:
                      "Insights need entries with names or notes; they're generated once there are a few more.",
                  }
                : outcome,
      };
    }
    case "IDLE":
      // L12: the owner's first open of a 3+ list writes it — the panel sends
      // the request, and the working card shows meanwhile.
      if (
        shouldRequestInsights({
          status,
          itemCount: input.itemCount,
          isOwner: input.isOwner ?? false,
        })
      ) {
        return { ...quiet(), generating: true };
      }
      return quiet(input.hasInsights ? null : "No insights written yet.");
    default:
      return quiet();
  }
};

/**
 * L12: whether this open should write the list's Insights — the owner's list,
 * IDLE (nothing generated or asked for yet), with 3 or more entries. A read
 * never writes; this is the one explicit, idempotent request.
 */
export const shouldRequestInsights = (input: {
  readonly status: InsightsStatus | null;
  readonly itemCount: number;
  readonly isOwner: boolean;
}): boolean =>
  input.isOwner &&
  input.status === "IDLE" &&
  input.itemCount >= MIN_INSIGHT_ENTRIES;

/** MC-quota: the kit's "Limit reached", with when it resets. */
const limitReached = (outcome: AiOutcome): AiOutcome => ({
  ...outcome,
  title: "Limit reached",
  message: outcome.message,
});

/**
 * What the panel says when its own request was refused: a quota refusal
 * (`BudgetExceededError`, reason USER_CAP) is "Limit reached" with the reset
 * (`retryAt`); anything else is the plain couldn't-write notice.
 */
export const insightsLimitNotice = (
  failure: {
    readonly code: string | null;
    readonly reason: ActorErrorReason | null;
    readonly retryAt: string | null;
  },
  options: { now?: Date; locale?: string; timeZone?: string } = {},
): AiOutcome => {
  const outcome = aiOutcome(
    { code: null, reason: failure.reason, retryAt: failure.retryAt },
    options,
  );
  if (outcome.kind === "user-cap") return limitReached(outcome);
  if (outcome.kind === "unavailable" || outcome.kind === "service-budget") {
    return outcome;
  }
  return {
    ...outcome,
    title: "Couldn't write insights",
    message: "Try again later.",
    canRetry: false,
  };
};

/**
 * An API without `insightsStatus`: the old inference, which is all there is
 * — but `poll` is still bounded by the panel's own poll budget.
 */
const legacyStatus = (input: InsightsViewInput): InsightsStatus => {
  if (input.itemCount < MIN_INSIGHT_ENTRIES) return "NOT_ENOUGH_ENTRIES";
  return input.hasInsights ? "READY" : "PENDING";
};
