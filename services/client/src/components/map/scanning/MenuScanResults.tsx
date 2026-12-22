"use client";

/**
 * `82450ad1:src/components/map/scanning/MenuScanResults.tsx`, restored.
 *
 * - `getScanResults` (scan + `place_menu_items(where menu_scan_id)`) →
 *   `menuScan(id:)` with every extracted line (`MenuScan.menuItems`, G19) and
 *   each line's matched item (G18) — sake and tea matches included.
 * - Kept from D5: a line's pending AI suggestion shows under it with Accept /
 *   Reject (`actOnMenuScanSuggestion`), in the old "Suggested match" alert;
 *   a failed scan shows the API's one-sentence `processingError`.
 * - "Not found" and "not yours" are one state (§1.6), as before.
 *
 * N06a ("menu-scan truth"), with the rules in `scan-progress.ts`:
 * - the page re-reads until `matchStatus` settles — not just until
 *   extraction completes, which is before any line is matched — on a
 *   backing-off schedule that gives up after a few minutes with a
 *   "Check again" (no subscriptions);
 * - the headline is "8 read · 2 matched · 3 to check · 3 new" — only a
 *   confirmed line is matched — and says "matching…" instead of guessing
 *   while the run is still going. A menu longer than the loaded page is
 *   counted by the server (`MenuScan.matchCounts`), re-read after each
 *   Accept / Reject;
 * - Accept turns the line "Matched" at once, and an accepted suggestion
 *   stays the line's match: the old page waited for `place_menu_items` to
 *   learn the match through an outbox hop (and for a cocktail it never
 *   does), so the line re-rendered "not yet matched". Accept / Reject stays
 *   the one way to confirm an AI match (decision D6).
 *
 * FR-2 (QA fix round): "Not this" / "That's it" each show an Undo toast that
 * puts the line back on its question (`RESET`, F-11); the ⋯ menu offers
 * "Delete scan" through a ConfirmSheet, since the photo and the lines go
 * with it (F-47); and a scan still reading two minutes after it was taken
 * says "Couldn't read this menu" with Retry and Delete instead of spinning
 * (F-5, `isStuckReading`).
 *
 * X07: the lines are the shared `MenuLineList` — grouped by type, cased for
 * reading, each opening the same actions as on the place page — with the
 * suggestion's Accept / Reject as the row's status. The suggestion is asked
 * as a question ("Is it Barolo 2016?") with no percentage, and the read's
 * detection confidence is no longer printed under every line.
 */

import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useMutation, useQuery } from "urql";
import { AppBar } from "@/components/app/AppBar";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { AI, Check, ErrorIcon, NoResults } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { Page } from "@/components/app/Page";
import { CountFilters } from "@/components/app/parts/CountStrip";
import { useNavigate } from "@/components/app/useNavigate";
import { Timestamp } from "@/components/common/Timestamp";
import { MenuLineList } from "@/components/menu-lines/MenuLineList";
import {
  MenuLineNote,
  MenuLineReasons,
} from "@/components/menu-lines/MenuLineRow";
import { menuLineReasons } from "@/components/menu-lines/menu-lines";
import { Button } from "@/components/ui/button";
import { useReread } from "@/hooks/useReread";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { menuLineText } from "@/utilities/menu-line-text";
import {
  type MenuItemView,
  matchedItemHref,
  menuItemFrom,
  type SuggestionView,
  suggestionFrom,
} from "../adapter";
import {
  ActOnSuggestionMutation,
  DeleteMenuScanMutation,
  MENU_ITEMS_PAGE_SIZE,
  ScanResultsQuery,
  StopMenuScanMutation,
  SUGGESTIONS_PAGE_SIZE,
} from "../queries";
import { HeaderRenameOffer } from "./HeaderRenameOffer";
import { MenuLineSkeleton, ScanSteps } from "./ScanSteps";
import {
  isScanSettled,
  isStuckReading,
  type LineMatch,
  lineMatch,
  type PendingDecision,
  type ScanProgress,
  STUCK_READING_MS,
  scanHeadline,
  scanPhase,
} from "./scan-progress";
import { usePollWhile } from "./use-poll-while";

interface MenuScanResultsProps {
  scanId: string;
}

/** MAP-29: `forYou` is the lines with a reason, whatever their match. */
type LineFilter = LineMatch["kind"] | "forYou";

/** A calm notice row: what happened, and at most one way on. */
function Notice({
  tone,
  children,
  action,
  className,
}: {
  tone: "neutral" | "danger";
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      data-slot="notice"
      data-tone={tone}
      className={cn(
        "t-body flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-2.5",
        tone === "neutral" && "border-edge text-ink",
        tone === "danger" && "border-danger text-ink",
        className,
      )}
    >
      {/* A 12rem basis, not 0: with an action beside it the text claims its
          own width first and the action wraps below, instead of squeezing it. */}
      <div className="min-w-0 flex-[1_1_12rem]">{children}</div>
      {action}
    </div>
  );
}

/**
 * The bar: "Menu scan" over the place's name (Places-Menus 01, 03), with
 * "Delete scan" in its ⋯ once there is a scan to delete (F-47).
 */
function ScanBar({
  placeName,
  onDelete,
}: {
  placeName?: string | null;
  onDelete?: () => void;
}) {
  return (
    <AppBar
      parent="/map"
      overflow={
        onDelete
          ? [{ label: "Delete scan", onSelect: onDelete, destructive: true }]
          : []
      }
      title={
        <span className="flex min-w-0 flex-col">
          <span className="t-head truncate text-ink">Menu scan</span>
          {placeName && (
            <span className="t-cap truncate text-ink-2">{placeName}</span>
          )}
        </span>
      }
    />
  );
}

/**
 * F-11, F-76 (FR-2): a menu line's Undo puts it back on its question. A
 * refused reset (the choice's last hop still being saved, a dropped
 * connection) keeps the line as it was and offers Undo again in a toast, so
 * "try again" is a tap rather than a dead end.
 */
export async function undoLineChoice({
  reset,
  revert,
  done,
  retry,
  say = notify,
}: {
  /** Sends the reset; answers the refusal's words, or `null` once it held. */
  reset: () => Promise<string | null>;
  /** Shows the line's choice again. */
  revert: () => void;
  done: () => void;
  /** Undo once more. */
  retry: () => void;
  say?: typeof notify;
}): Promise<void> {
  const failure = await reset();
  if (failure === null) {
    done();
    return;
  }
  revert();
  say("Couldn’t undo that", {
    tone: "error",
    description: failure,
    actionLabel: "Try again",
    undo: retry,
  });
}

/**
 * A scan that could not be read (Places-Menus `failed`, PLC-47): one short
 * line, Retake as the one solid button (the capture's menu mode, on this
 * place when it has one) and the way back as text. No pipeline or support
 * text: the reader can do nothing with it.
 */
export function ScanReadFailed({
  place,
}: {
  place: { readonly id: string; readonly name: string } | null;
}) {
  const retake = retakeHref(place);
  return (
    <EmptyState
      illustration={<ErrorIcon aria-hidden className="size-7 text-glyph" />}
      title="Couldn't read this menu"
      description="Try a sharper photo, closer in."
      action={
        <div className="flex flex-col items-center gap-2">
          <Button asChild>
            <Link href={retake} underline="none">
              Retake
            </Link>
          </Button>
          {place !== null && (
            <Button variant="ghost" asChild>
              <Link href={`/places/${place.id}`} underline="none">
                Back to {place.name}
              </Link>
            </Button>
          )}
        </div>
      }
    />
  );
}

/** The retake link: the capture's menu mode, on this place when it has one. */
const retakeHref = (place: { readonly id: string } | null): string =>
  place === null
    ? "/add?mode=menu"
    : `/add?mode=menu&place=${encodeURIComponent(place.id)}`;

/**
 * MAP-29: under a matched line, the strongest reason it's for you, then what
 * it matched where the name differs; "Matched" only when there is neither.
 */
export function MatchedStatus({
  line,
  name,
  href,
}: {
  line: MenuItemView;
  name: string;
  href?: string | null;
}) {
  const lineName = menuLineText(line.menu_item_name);
  const same = name.trim().toLowerCase() === lineName.trim().toLowerCase();
  if (same && menuLineReasons(line).length === 0) {
    return <MenuLineNote icon={Check}>Matched</MenuLineNote>;
  }
  return (
    <div className="flex flex-col gap-1">
      <MenuLineReasons line={line} limit={1} />
      {!same && (
        <MenuLineNote icon={Check}>
          <span className="sr-only">Matched to </span>
          {href ? (
            // 24px tall at least (WCAG 2.5.8): the line sits on the row's
            // own open button.
            <Link
              href={href}
              underline="none"
              className="inline-flex min-h-6 items-center text-ink-2"
            >
              {name}
            </Link>
          ) : (
            name
          )}
        </MenuLineNote>
      )}
    </div>
  );
}

/** CAPTURE-32: a scan with no drinks offers another photo at the same place. */
export function NoDrinks({
  place,
  unfiled,
}: {
  place: { readonly id: string } | null;
  /** Read, but never filed on a place, so there are no lines to show. */
  unfiled: boolean;
}) {
  return (
    <EmptyState
      illustration={<NoResults aria-hidden className="size-7 text-glyph" />}
      title="No drinks on this menu"
      description={
        unfiled
          ? "The lines weren't saved to a place."
          : "Nothing on it read as a drink."
      }
      action={
        <Button asChild>
          <Link href={retakeHref(place)} underline="none">
            Scan again
          </Link>
        </Button>
      }
    />
  );
}

/**
 * A scan still reading two minutes after it was taken (F-5, FR-2): it has
 * stuck, so the page says so, with Retry (a fresh photo) as the one solid
 * button and Delete beside it, rather than a spinner that never ends.
 */
export function ScanStuck({
  place,
  onRetry,
  onDelete,
}: {
  place: { readonly id: string } | null;
  onRetry?: () => void;
  onDelete: () => void;
}) {
  return (
    <EmptyState
      illustration={<ErrorIcon aria-hidden className="size-7 text-glyph" />}
      title="Couldn't read this menu"
      description="It's taking too long. Take the photo again, or delete this scan."
      action={
        <div className="flex flex-col items-center gap-2">
          <Button asChild>
            <Link href={retakeHref(place)} underline="none" onClick={onRetry}>
              Retake
            </Link>
          </Button>
          <Button variant="outline" onClick={onDelete}>
            Delete scan
          </Button>
        </div>
      }
    />
  );
}

export function MenuScanResults({ scanId }: MenuScanResultsProps) {
  const navigate = useNavigate();
  const variables = {
    id: scanId,
    menuItems: MENU_ITEMS_PAGE_SIZE,
    suggestions: SUGGESTIONS_PAGE_SIZE,
  };
  const [{ data, fetching, error: transportError }] = useQuery({
    query: ScanResultsQuery,
    variables,
  });
  const reread = useReread(ScanResultsQuery, variables);
  const [, actOnSuggestion] = useMutation(ActOnSuggestionMutation);
  const [, deleteScan] = useMutation(DeleteMenuScanMutation);
  const [, stopScan] = useMutation(StopMenuScanMutation);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Decisions the viewer has made, shown before the server confirms them.
  const [decisions, setDecisions] = useState<
    ReadonlyMap<string, PendingDecision>
  >(() => new Map());
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<LineFilter | null>(null);

  const result = useMemo(
    () => unwrapResult(data?.menuScan, "MenuScan"),
    [data],
  );
  const scanNode = result.ok ? result.data : null;
  const progress: ScanProgress | null = scanNode
    ? {
        processingStatus: scanNode.processingStatus,
        matchStatus: scanNode.matchStatus,
      }
    : null;
  const settled = progress === null || isScanSettled(progress);

  // No subscriptions: re-read until the match run has settled.
  const refresh = useCallback(() => void reread(), [reread]);
  const { gaveUp, restart } = usePollWhile(!settled, refresh);

  // F-5: the clock is the scan's own `scannedAt`, so a reload does not
  // restart it. One timer wakes the page when the two minutes run out.
  const [now, setNow] = useState(() => Date.now());
  const reading =
    scanNode?.processingStatus === "pending" ||
    scanNode?.processingStatus === "processing";
  const scannedAt = scanNode?.scannedAt ?? null;
  useEffect(() => {
    if (!reading || scannedAt === null) return;
    const due = Date.parse(scannedAt) + STUCK_READING_MS + 1_000 - Date.now();
    if (!Number.isFinite(due) || due <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), due);
    return () => clearTimeout(timer);
  }, [reading, scannedAt]);

  if (fetching && !scanNode) {
    return (
      <Page>
        <ScanBar />
        <MenuLineSkeleton />
      </Page>
    );
  }

  const error = transportError
    ? failureFromTransport(transportError).message
    : !result.ok && data !== undefined && result.error.code !== "NOT_FOUND"
      ? result.error.message
      : null;

  if (error || !scanNode) {
    return (
      <Page>
        <ScanBar />
        {error ? (
          <EmptyState
            illustration={
              <ErrorIcon aria-hidden className="size-7 text-glyph" />
            }
            title="Couldn't open this scan"
            description={error}
            action={
              <Button variant="outline" onClick={refresh}>
                Try again
              </Button>
            }
          />
        ) : (
          <EmptyState
            illustration={
              <NoResults aria-hidden className="size-7 text-glyph" />
            }
            title="Scan not found"
            description="It's gone, or it isn't yours."
          />
        )}
      </Page>
    );
  }

  const scan = {
    id: scanNode.id,
    processing_status: scanNode.processingStatus,
    processing_error: scanNode.processingError ?? null,
    items_detected: scanNode.itemsDetected,
    place_id: scanNode.placeId ?? null,
    place: scanNode.place
      ? { id: scanNode.place.id, name: scanNode.place.name }
      : null,
    scanned_at: scanNode.scannedAt ?? null,
  };
  const items: MenuItemView[] = scanNode.menuItems.edges.map((edge) =>
    menuItemFrom(edge.node),
  );
  const suggestions = scanNode.suggestions.edges.map((edge) =>
    suggestionFrom(edge.node),
  );
  const matchByLine = new Map<string, LineMatch>(
    items.map((item) => [
      item.id,
      lineMatch(item, suggestions, decisions, matchedItemHref),
    ]),
  );
  const scanProgress: ScanProgress = {
    processingStatus: scanNode.processingStatus,
    matchStatus: scanNode.matchStatus,
  };
  // Every line and suggestion is on the page, so its own count is exact. An
  // unknown total is treated as "more than loaded": the server counts it.
  const complete =
    items.length >=
      (scanNode.menuItems.totalCount ?? Number.POSITIVE_INFINITY) &&
    suggestions.length >=
      (scanNode.suggestions.totalCount ?? Number.POSITIVE_INFINITY);
  const headline = scanHeadline(
    { ...scanProgress, itemsDetected: scan.items_detected },
    Array.from(matchByLine.values()),
    { server: scanNode.matchCounts, complete },
  );
  const failed = scanNode.processingStatus === "failed";
  const stuck = isStuckReading(
    { processingStatus: scanNode.processingStatus, scannedAt: scan.scanned_at },
    Math.max(now, Date.now()),
  );

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    const response = await deleteScan({ menuScanId: scan.id });
    setDeleting(false);
    const result = response.error
      ? {
          ok: false as const,
          message: failureFromTransport(response.error).message,
        }
      : (() => {
          const r = unwrapResult(
            response.data?.deleteMenuScan,
            "DeleteMenuScanPayload",
          );
          return r.ok
            ? { ok: true as const }
            : { ok: false as const, message: r.error.message };
        })();
    if (!result.ok) {
      setDeleteError(result.message);
      return;
    }
    setConfirmDelete(false);
    notify("Scan deleted");
    // The sheet's layer takes its Back entry off as it closes; leave once
    // that pop has landed, or it would undo the navigation.
    const away = scan.place ? `/places/${scan.place.id}` : "/";
    afterHistorySettles(() => navigate.replace(away));
  };
  const phase = scanPhase(scanProgress);

  const decide = (suggestionId: string, action: PendingDecision | null) =>
    setDecisions((current) => {
      const next = new Map(current);
      if (action === null) next.delete(suggestionId);
      else next.set(suggestionId, action);
      return next;
    });

  const handleSuggestion = async (
    suggestion: SuggestionView,
    action: PendingDecision,
  ) => {
    // Optimistic: the line flips now, and stays flipped once the server
    // agrees (the accepted suggestion is the line's match). Undone on failure.
    decide(suggestion.id, action);
    setActionError(null);
    const response = await actOnSuggestion({
      menuScanId: scan.id,
      input: { suggestionId: suggestion.id, action },
    });
    const acted = response.error
      ? {
          ok: false as const,
          message: failureFromTransport(response.error).message,
        }
      : (() => {
          const r = unwrapResult(
            response.data?.actOnMenuScanSuggestion,
            "MatchSuggestionActionPayload",
          );
          return r.ok
            ? { ok: true as const }
            : { ok: false as const, message: r.error.message };
        })();
    if (!acted.ok) {
      decide(suggestion.id, null);
      setActionError(acted.message);
      return;
    }
    // A menu longer than one page is counted by the server, whose numbers
    // only move on a re-read; the line itself already shows the decision.
    if (!complete) refresh();
    // F-11 (FR-2): a reversible choice gets Undo, which puts the line back
    // on its question.
    const name = suggestion.suggested?.name ?? "a catalog item";
    notify(action === "ACCEPT" ? `Matched to ${name}` : `Not ${name}`, {
      undo: () => {
        void undoSuggestion(suggestion, action);
      },
    });
  };

  const undoSuggestion = async (
    suggestion: SuggestionView,
    was: PendingDecision,
  ): Promise<void> => {
    decide(suggestion.id, "RESET");
    setActionError(null);
    await undoLineChoice({
      reset: async () => {
        const response = await actOnSuggestion({
          menuScanId: scan.id,
          input: { suggestionId: suggestion.id, action: "RESET" },
        });
        if (response.error) {
          return failureFromTransport(response.error).message;
        }
        const r = unwrapResult(
          response.data?.actOnMenuScanSuggestion,
          "MatchSuggestionActionPayload",
        );
        return r.ok ? null : r.error.message;
      },
      revert: () => decide(suggestion.id, was),
      done: refresh,
      retry: () => {
        void undoSuggestion(suggestion, was);
      },
    });
  };

  /**
   * Under each line: its match, or the suggestion asked as a question with
   * an inline Not this / That's it (Places-Menus 03): secondary, outlined —
   * the teal primary is the screen's main job, not a row's (CROSS-LOT).
   */
  const lineStatus = (item: MenuItemView): ReactNode => {
    const match = matchByLine.get(item.id) ?? { kind: "new" as const };
    if (match.kind === "matched") {
      return <MatchedStatus line={item} name={match.name} href={match.href} />;
    }
    if (match.kind === "suggested") {
      const suggestedName =
        match.suggestion.suggested?.name ?? "a catalog item";
      const lineName = menuLineText(item.menu_item_name);
      return (
        <div data-slot="line-suggestion" className="flex flex-col gap-2">
          <MenuLineNote icon={AI}>Is it {suggestedName}?</MenuLineNote>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              aria-label={`Not this: ${suggestedName} for ${lineName}`}
              onClick={() => handleSuggestion(match.suggestion, "REJECT")}
            >
              Not this
            </Button>
            <Button
              variant="outline"
              aria-label={`That's it: ${suggestedName} for ${lineName}`}
              onClick={() => handleSuggestion(match.suggestion, "ACCEPT")}
            >
              That&apos;s it
            </Button>
          </div>
        </div>
      );
    }
    return (
      <p className="t-cap text-ink-2">
        {settled ? "Not in the catalog yet" : "Matching…"}
      </p>
    );
  };

  const forYou = items.filter((item) => menuLineReasons(item).length > 0);
  const shownItems =
    filter === null || (filter === "forYou" && forYou.length === 0)
      ? items
      : filter === "forYou"
        ? forYou
        : items.filter(
            (item) => (matchByLine.get(item.id)?.kind ?? "new") === filter,
          );

  return (
    <Page>
      <ScanBar
        placeName={scan.place?.name}
        onDelete={() => setConfirmDelete(true)}
      />
      <ConfirmSheet
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!deleting) setConfirmDelete(open);
        }}
        title="Delete this scan?"
        description="Its photo and its lines go with it."
        confirmLabel="Delete"
        onConfirm={() => {
          void handleDelete();
        }}
        pending={deleting}
      >
        {deleteError && <Notice tone="danger">{deleteError}</Notice>}
      </ConfirmSheet>

      {!settled && !failed && !stuck && (
        <ScanSteps phase={phase} slow={gaveUp} />
      )}

      {settled && !failed && items.length > 0 && (
        <div className="flex flex-col gap-2">
          <p aria-live="polite" className="t-cap tabular text-ink-2">
            {items.length} {items.length === 1 ? "line" : "lines"}
            {scan.scanned_at && (
              <>
                {" · Read "}
                <Timestamp iso={scan.scanned_at} precision="date" />
              </>
            )}
            <span className="sr-only"> · {headline.text}</span>
          </p>
          <CountFilters<LineFilter>
            aria-label="Show lines"
            value={filter}
            onValueChange={setFilter}
            cells={[
              { value: "matched", label: "Matched", count: headline.matched },
              {
                value: "suggested",
                label: "To check",
                count: headline.toConfirm,
              },
              { value: "new", label: "New", count: headline.fresh },
              ...(forYou.length === 0
                ? []
                : [
                    {
                      value: "forYou" as const,
                      label: "For you",
                      count: forYou.length,
                    },
                  ]),
            ]}
          />
        </div>
      )}

      {scanNode.matchStatus === "failed" && !failed && (
        <Notice tone="neutral">
          Matching didn&apos;t finish, so some lines show as new.
        </Notice>
      )}
      {gaveUp && !stuck && (
        <Notice
          tone="neutral"
          action={
            <Button variant="outline" onClick={restart}>
              Check again
            </Button>
          }
        >
          This is taking longer than usual.
        </Notice>
      )}

      {/* L10: the menu's printed name, offered as a rename — never applied unconfirmed. */}
      {settled && scan.place && (
        <HeaderRenameOffer scanId={scan.id} onRenamed={refresh} />
      )}

      {actionError && <Notice tone="danger">{actionError}</Notice>}

      {failed ? (
        <ScanReadFailed place={scan.place} />
      ) : stuck ? (
        <ScanStuck
          place={scan.place}
          onRetry={() => {
            // The stuck read stops, so a late answer files no second menu.
            void stopScan({ menuScanId: scan.id });
          }}
          onDelete={() => setConfirmDelete(true)}
        />
      ) : items.length === 0 && !settled ? (
        <MenuLineSkeleton />
      ) : items.length === 0 ? (
        <NoDrinks place={scan.place} unfiled={scan.items_detected > 0} />
      ) : (
        <MenuLineList
          lines={shownItems}
          place={scan.place}
          renderStatus={lineStatus}
          onChanged={refresh}
        />
      )}
    </Page>
  );
}
