"use client";

/**
 * The Insights tab (Social-Placing 20 to 23, loading and off states).
 *
 * L12 / MC-quota: the first open of a list of 3 or more entries **writes**
 * its Insights. The owner's panel, seeing `insightsStatus: IDLE`, sends
 * `requestTierListInsights` once (`shouldRequestInsights`) — an explicit,
 * idempotent request; a read never writes — and shows the working card
 * meanwhile. A quota refusal is "Limit reached" with the reset
 * (`insightsLimitNotice`). A visitor's panel never asks.
 *
 * N07: whether the working card shows, whether the page polls, and what is
 * said instead is `insightsView`'s decision, from the server's
 * `insightsStatus` — never inferred from a missing `aiInsights`.
 *
 * Order, as the boards draw it (N-33, LST-21): the AI card ("Written by AI
 * · date", its title and sentence) holding Shape, the band bars; Standouts;
 * Top of each kind; Try this next (X16's grounded cards); Kinds and Cities
 * you rank highest; Added by month; the taste-profile door (FI3-7 / FR-12:
 * no "More from the AI" card; no board draws one). Nothing else (LST-22:
 * Passport and Badges live on /me/stamps). The charts never wait on the AI.
 * The sparkle and its words mark the AI, never a colour (DECISIONS 40a).
 *
 * W3-11: the working card polls at most MAX_POLLS times; when they are spent
 * and nothing has landed, it gives way to one quiet line rather than a
 * skeleton that never resolves.
 *
 * LST-90: with the AI off the card reads "AI is off" with Settings, quietly,
 * and the charts carry on; a failed attempt keeps its notice.
 * LST-32 / LST-94: under 3 entries the tab is the meter, no charts.
 *
 * F-182: the owner's READY card carries "Rewrite" (F-86,
 * `rewriteTierListInsights`): the working card shows from the tap until a
 * new write lands, and a refusal — it counts against the AI allowance — is
 * "Limit reached" with the reset, like the first write's.
 */

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AI,
  ChevronRight,
  ICON_STROKE,
  Schedule,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { AiStatus } from "@/components/common/AiStatus";
import { Timestamp } from "@/components/common/Timestamp";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import type { AiOutcome } from "@/lib/ai/outcome";
import { feedback } from "@/lib/feedback";
import { useTierListActions } from "../actions";
import { TryNextCards } from "../TryNextCards";
import type { TierListInsightsData } from "../types";
import { BandDistributionChart } from "./BandDistributionChart";
import {
  AddedByMonthChart,
  Block,
  GroupRows,
  InsightsEmpty,
  StandoutTiles,
  TasteProfileRow,
  TopOfEachKind,
} from "./InsightsSections";
import {
  addedByMonth,
  insightEntries,
  type PageEntry,
  rankedGroups,
  shape,
  standouts,
  topOfEachKind,
} from "./insights-facts";
import {
  insightsLimitNotice,
  insightsView,
  MIN_INSIGHT_ENTRIES,
  shouldRequestInsights,
} from "./insights-view";
import { useRewriteInsights } from "./useRewriteInsights";

const POLL_INTERVAL_MS = 15_000;
const MAX_POLLS = 8;
/** W3-11: what the working card gives way to once its polls are spent. */
const STILL_WRITING =
  "Still writing these. They'll show here when they're done.";

/** "Written by AI · May 31": the sparkle and its words, in ink-2. */
function WrittenByAi({ children }: { children: ReactNode }) {
  return (
    <p className="t-cap flex items-center gap-1.5 text-ink-2">
      <AI aria-hidden strokeWidth={ICON_STROKE} className="size-4 shrink-0" />
      {children}
    </p>
  );
}

/** LST-90: "AI is off", the sparkle struck through, in ink-2. */
function AiIsOff() {
  return (
    <p className="t-cap m-0 flex items-center gap-1.5 text-ink-2">
      <span aria-hidden className="relative inline-flex size-4 shrink-0">
        <AI strokeWidth={ICON_STROKE} className="size-4" />
        <span className="-translate-x-1/2 -translate-y-1/2 absolute top-1/2 left-1/2 h-px w-5 rotate-45 bg-current" />
      </span>
      AI is off
    </p>
  );
}

interface TierListInsightsPanelProps {
  insights: TierListInsightsData;
  /**
   * X16's grounded cards: the list, and whether the viewer owns it (the
   * reasons are worded for them). Absent where the page does not offer them.
   */
  grounded?: { tierListId: string; isOwner: boolean } | null;
  /** What the entries are called ("places"), for the counts. */
  noun?: string;
  /**
   * The page's own rows (`TierListData.items`): rank, city and link for Top
   * of each kind, Cities and Standouts; `addedAt` for Added by month. Without
   * them those blocks read what the insights rows carry, or are not drawn.
   */
  entries?: readonly PageEntry[] | null;
  /** The page's add ("Add a place"), for the too-few meter; owner only. */
  add?: { label: string; onAdd: () => void } | null;
  /** A Shape bar's door: Rankings showing only that band. */
  onShowBand?: (band: number) => void;
  /**
   * Where the panel sits: the Insights tab ("page", default) or the desktop
   * list's side column ("column"), whose too-few state is the board's card
   * with no add of its own (F-217).
   */
  layout?: "page" | "column";
}

export function TierListInsightsPanel({
  insights,
  grounded = null,
  noun = "entries",
  entries: pageEntries = null,
  add = null,
  onShowBand,
  layout = "page",
}: TierListInsightsPanelProps) {
  const router = useRouter();
  const pollCount = useRef(0);
  const ai = insights.aiInsights;
  const itemCount = insights.items.length;
  const isOwner = grounded?.isOwner ?? false;
  const status = insights.status ?? null;
  const { requestInsightsAction } = useTierListActions();
  /** The list this panel has already asked for: one request per list. */
  const asked = useRef<string | null>(null);
  /** The request's refusal, when it was refused (MC-quota). */
  const [refusal, setRefusal] = useState<AiOutcome | null>(null);
  const tierListId = grounded?.tierListId ?? null;
  const rewriteInsights = useRewriteInsights();
  /**
   * F-182: the write a Rewrite started from (its `generatedAt`, "" when
   * there is none yet: LISTS-18's Try again), or null.
   */
  const [rewritingFrom, setRewritingFrom] = useState<string | null>(null);
  const rewritable = status === "READY" || status === "FAILED";
  const generatedAt = ai?.generatedAt ?? "";
  const rewriting =
    rewritingFrom !== null && rewritable && generatedAt === rewritingFrom;
  // Once the server says it is on its way, a FAILED after it is a new answer,
  // not this request still waiting.
  useEffect(() => {
    if (status === "PENDING") setRewritingFrom(null);
  }, [status]);

  // L12: the owner's first open of an IDLE list of 3+ writes it — once.
  const request = useCallback(
    async (id: string) => {
      const result = await requestInsightsAction(id);
      if (result.success) {
        router.refresh();
        return;
      }
      setRefusal(insightsLimitNotice(result.failure));
    },
    [requestInsightsAction, router],
  );
  useEffect(() => {
    if (tierListId === null) return;
    if (!shouldRequestInsights({ status, itemCount, isOwner })) return;
    if (asked.current === tierListId) return;
    asked.current = tierListId;
    void request(tierListId);
  }, [isOwner, itemCount, request, status, tierListId]);

  const aiOffered = isOffered(useAiCapabilities(), "tierListInsights");
  const computed = insightsView({
    aiOffered,
    status,
    failureReason: insights.failureReason ?? null,
    retryAt: insights.retryAt ?? null,
    hasInsights: ai !== null,
    itemCount,
    isOwner,
  });
  const polledView =
    refusal !== null
      ? {
          ...computed,
          generating: false,
          poll: false,
          notice: refusal,
          hint: null,
        }
      : rewriting
        ? // Until the refresh shows PENDING, poll as the working card would.
          {
            ...computed,
            generating: true,
            poll: true,
            notice: null,
            hint: null,
          }
        : computed;
  // W3-11: the polls for this state are spent and nothing landed: one quiet
  // line, not a skeleton left on screen for good.
  const pollKey = `${status}:${ai?.generatedAt ?? ""}:${rewritingFrom ?? ""}`;
  const [pollsSpentFor, setPollsSpentFor] = useState<string | null>(null);
  const view =
    pollsSpentFor === pollKey && polledView.poll
      ? {
          ...polledView,
          generating: false,
          poll: false,
          hint: polledView.generating ? STILL_WRITING : polledView.hint,
        }
      : polledView;
  // F-192 (H5-106): a FAILED attempt over an earlier read still shows that
  // read, and Rewrite is the way to try again (the actor takes both).
  const canRewrite =
    isOwner &&
    tierListId !== null &&
    rewritable &&
    ai !== null &&
    !view.generating &&
    !view.off;
  const rewrite = async () => {
    if (tierListId === null) return;
    feedback("press");
    setRefusal(null);
    setRewritingFrom(generatedAt);
    const result = await rewriteInsights(tierListId);
    if (result.success) {
      router.refresh();
      return;
    }
    setRewritingFrom(null);
    feedback("refuse");
    setRefusal(insightsLimitNotice(result.failure));
  };
  /** LISTS-18: Try again on a failed write, or on a refused request. */
  const retry = () => {
    if (tierListId === null) return;
    if (rewritable) {
      void rewrite();
      return;
    }
    feedback("press");
    setRefusal(null);
    void request(tierListId);
  };
  const shouldPoll = view.poll;

  // Poll only while the server says an answer is on its way, and never more
  // than MAX_POLLS times however long that takes.
  useEffect(() => {
    pollCount.current = 0;
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (pollCount.current >= MAX_POLLS) {
        clearInterval(timer);
        setPollsSpentFor(pollKey);
        return;
      }
      pollCount.current += 1;
      router.refresh();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [shouldPoll, router, pollKey]);

  const entries = useMemo(
    () => insightEntries(insights.items, pageEntries),
    [insights.items, pageEntries],
  );
  const facts = useMemo(
    () => ({
      shape: shape(entries),
      standouts: standouts(entries),
      top: topOfEachKind(entries),
      kinds: rankedGroups(entries, "kind"),
      cities: rankedGroups(entries, "city"),
      added: addedByMonth(entries),
    }),
    [entries],
  );

  if (itemCount < MIN_INSIGHT_ENTRIES) {
    return (
      <InsightsEmpty
        count={itemCount}
        noun={noun}
        add={isOwner && layout === "page" ? add : null}
        layout={layout}
      />
    );
  }

  const shownAi = view.off ? null : ai;
  const measure = isOwner ? "In your top two bands" : "In the top two bands";
  const changedSince =
    ai?.generatedAt !== undefined &&
    insights.contentUpdatedAt !== null &&
    new Date(insights.contentUpdatedAt) > new Date(ai.generatedAt);

  return (
    <div className="flex flex-col gap-8 py-2">
      {/* The AI card: its read (or AI off, or working), then Shape */}
      <section
        aria-label="Shape"
        className="flex flex-col gap-2 rounded-md bg-card p-4"
      >
        {view.off ? (
          <div className="flex min-h-11 items-center justify-between gap-2">
            <AiIsOff />
            <Link
              href="/me/settings"
              underline="none"
              className="t-head -mr-2 flex min-h-11 items-center gap-1 rounded-sm px-2 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
            >
              Settings
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 text-ink-3"
              />
            </Link>
          </div>
        ) : view.generating ? (
          <div role="status" aria-label="Writing insights">
            <WrittenByAi>
              Reading {itemCount} {noun}
            </WrittenByAi>
            <div className="mt-3 flex flex-col gap-2" aria-hidden>
              <Skeleton className="h-7 w-3/5" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-11/12" />
            </div>
          </div>
        ) : shownAi !== null ? (
          <div className="flex min-h-11 items-center justify-between gap-2">
            <WrittenByAi>
              Written by AI ·{" "}
              <Timestamp iso={shownAi.generatedAt} precision="date" />
            </WrittenByAi>
            {canRewrite && (
              <Button
                type="button"
                variant="quiet"
                className="t-head -my-2 -mr-2.5"
                onClick={() => void rewrite()}
              >
                Rewrite
              </Button>
            )}
          </div>
        ) : null}
        {!view.generating && shownAi !== null ? (
          <>
            {shownAi.archetype && (
              <h3 className="t-screen m-0 text-ink">{shownAi.archetype}</h3>
            )}
            <p className="t-body m-0 text-ink-2">
              {shownAi.archetypeDescription ?? shownAi.palateProfile}
            </p>
            {view.hint === null && changedSince && (
              <p className="t-cap m-0 flex items-center gap-1 text-ink-3">
                <Schedule
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-3.5 shrink-0"
                />
                Changed since this was written
              </p>
            )}
          </>
        ) : (
          !view.generating && (
            <h3 className="t-screen m-0 text-ink">
              {itemCount} {noun}
            </h3>
          )
        )}
        <div className="mt-3">
          <BandDistributionChart
            rows={facts.shape}
            noun={noun}
            onShowBand={onShowBand}
          />
        </div>
      </section>

      {/* Why there are no (new) insights, when that is the news */}
      {(view.notice !== null || view.hint !== null) && (
        <div className="-mt-4 flex flex-col gap-2">
          {view.notice !== null && (
            <AiStatus outcome={view.notice} onRetry={retry} />
          )}
          {view.hint !== null && (
            <p className="t-body m-0 text-ink-3">{view.hint}</p>
          )}
        </div>
      )}

      {facts.standouts.length > 0 && (
        <StandoutTiles standouts={facts.standouts} />
      )}

      {facts.top.length > 0 && (
        <TopOfEachKind rows={facts.top} isOwner={isOwner} />
      )}

      {/* Try this next — grounded catalog cards (X16). The cards draw their
          own section, so a visitor with nothing to see gets no heading. */}
      {grounded !== null && (
        <TryNextCards
          tierListId={grounded.tierListId}
          isOwner={grounded.isOwner}
          frame={(body) => <Block title="Try this next">{body}</Block>}
        />
      )}

      {facts.kinds.length > 0 && (
        <GroupRows
          title={isOwner ? "Kinds you rank highest" : "Kinds ranked highest"}
          measure={measure}
          rows={facts.kinds}
        />
      )}

      {facts.cities.length > 0 && (
        <GroupRows
          title={isOwner ? "Cities you rank highest" : "Cities ranked highest"}
          measure={measure}
          rows={facts.cities}
        />
      )}

      {facts.added !== null && <AddedByMonthChart added={facts.added} />}

      {isOwner && <TasteProfileRow />}
    </div>
  );
}
