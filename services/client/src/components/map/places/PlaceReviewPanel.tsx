"use client";

/**
 * X27 / D28 on the place page: the creator's view of a place under review.
 *
 * - **Pending** — "Under review", who can see it, and Edit. While
 *   the page is open it re-reads the place every few seconds (bounded), and
 *   says so when the verdict lands — "Approved — it's on the map for
 *   everyone", or "Not approved — see why below".
 * - **Rejected** — the reviewer's short reason, then Fix it (the edit form,
 *   which sends it for review again). Delete is in the page's ⋯ menu.
 * - **Suggestions** (any status) — "Suggested kinds": the review's suggested
 *   categories as dashed AI chips the creator taps to confirm, and a
 *   suggested description they can use; one × dismisses what is left. Nothing
 *   here is ever applied without a tap (design §3.8: suggestions are dashed
 *   and never automatic).
 *
 * Only the creator ever receives an unshared place, or any suggestions, so
 * the panel renders nothing for anyone else without needing to know who is
 * looking.
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMutation } from "urql";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  AI,
  Close,
  Edit,
  ICON_STROKE,
  Info,
  Time,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { pressFeedback } from "@/components/app/overlays/press";
import { useNavigate } from "@/components/app/useNavigate";
import { Button } from "@/components/ui/button";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import {
  AcceptPlaceSuggestionMutation,
  DeletePlaceMutation,
  DismissPlaceSuggestionsMutation,
} from "../queries";
import {
  isUnshared,
  REVIEW_POLL_INTERVAL_MS,
  type ReviewStatus,
  reviewBadge,
  reviewExplanation,
  reviewVerdictNotice,
  shouldPollReview,
  visibleSuggestions,
} from "./place-review";
import { formatCategoryLabel } from "./userPlaceCategories";

export type PlaceReviewPanelProps = {
  placeId: string;
  status: ReviewStatus;
  rejectionReason: string | null;
  /** Re-read the place (network-only). */
  refetch: () => void;
};

/**
 * The review card (Places-Place `mine`, `rejected`): "Under review" with who
 * sees it and Edit; or "Not approved" with the reviewer's short reason and
 * Fix it, the page's one solid button (D10). Delete lives in the page's ⋯
 * menu behind its ConfirmSheet (`PlaceDeleteSheet`, L1-10). Renders nothing
 * for a shared place.
 */
export function PlaceReviewPanel({
  placeId,
  status,
  rejectionReason,
  refetch,
}: PlaceReviewPanelProps) {
  useReviewPolling(status, refetch);
  if (!isUnshared(status)) return null;
  const rejected = status === "REJECTED";
  return (
    <section
      aria-label="Review"
      data-testid="place-review-panel"
      data-review-status={status}
      className="flex flex-col gap-3 rounded-lg bg-surface-1 p-4"
    >
      <h2
        id="place-review-title"
        className="t-head m-0 flex items-center gap-2 text-ink"
      >
        {/* The board's glyphs (FI3-16, FI3-18): an info circle for Not
            approved, a clock for Under review. */}
        {rejected ? (
          <Info
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-5 text-glyph"
          />
        ) : (
          <Time
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-5 text-glyph"
          />
        )}
        {reviewBadge(status)?.label}
      </h2>
      <p
        className={cn("t-body m-0", rejected ? "text-ink" : "text-ink-2")}
        data-testid="place-review-explanation"
      >
        {reviewExplanation(status, rejectionReason)}
      </p>
      <Button
        asChild
        variant={rejected ? "default" : "outline"}
        // Both full width (FI3-18): Edit is the outline, Fix it the solid.
        className="w-full"
      >
        <Link href={`/places/${placeId}/edit`} underline="none">
          <Edit aria-hidden strokeWidth={ICON_STROKE} />
          {rejected ? "Fix it" : "Edit"}
        </Link>
      </Button>
    </section>
  );
}

/**
 * Delete place, from the page's ⋯ menu (L1-10): a ConfirmSheet, then the map.
 * Only the creator is ever offered it (an unshared place); the server refuses
 * anyone else's (`deletePlace` is creator-only).
 */
export function PlaceDeleteSheet({
  placeId,
  placeName,
  open,
  onOpenChange,
}: {
  placeId: string;
  placeName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [deleteState, deletePlace] = useMutation(DeletePlaceMutation);

  const onDelete = async () => {
    const response = await deletePlace({ placeId });
    const result = response.error
      ? { ok: false as const, error: failureFromTransport(response.error) }
      : unwrapResult(response.data?.deletePlace, "DeletedPlace");
    if (!result.ok) {
      notify("Couldn't delete this place", {
        tone: "error",
        description: result.error.message,
      });
      return;
    }
    // Close first, then leave once the sheet's Back has landed: a replace in
    // the same tick is undone by that Back, and the page stays (F-45).
    // Commit the close before afterHistorySettles' deferred replace (F-37).
    flushSync(() => onOpenChange(false));
    notify(`Deleted ${placeName}`, { tone: "success" });
    afterHistorySettles(() => navigate.replace("/map"));
  };

  return (
    <ConfirmSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${placeName}?`}
      description="Nobody else can see it yet. Your photos and menu scans of it go too. This can't be undone."
      confirmLabel="Delete"
      onConfirm={() => void onDelete()}
      pending={deleteState.fetching}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Waiting for the verdict                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Re-read a pending place on an interval until it is decided or the poll
 * limit passes, and announce the verdict when it lands while the page is
 * open. Pauses while the tab is hidden.
 */
function useReviewPolling(status: ReviewStatus, refetch: () => void) {
  const startedAt = useRef<number | null>(null);
  const previous = useRef<ReviewStatus | null>(null);

  useEffect(() => {
    const notice = reviewVerdictNotice(previous.current, status);
    previous.current = status;
    if (notice !== null) notify(notice.message, { tone: notice.tone });
  }, [status]);

  useEffect(() => {
    if (status !== "PENDING") {
      startedAt.current = null;
      return;
    }
    startedAt.current ??= Date.now();
    const started = startedAt.current;
    const timer = window.setInterval(() => {
      if (!shouldPollReview(status, started, Date.now())) {
        window.clearInterval(timer);
        return;
      }
      if (document.visibilityState === "visible") refetch();
    }, REVIEW_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [status, refetch]);
}

/* -------------------------------------------------------------------------- */
/* Also tagged as …                                                            */
/* -------------------------------------------------------------------------- */

/**
 * "Suggested kinds" (Places-Place `mine`): the review's offered kinds as
 * dashed chips the creator taps to confirm, and a suggested description;
 * one × dismisses what is left. Nothing is applied without a tap (§3.8).
 * Only the creator ever receives suggestions, so it renders nothing for
 * anyone else.
 */
export function PlaceSuggestions({
  placeId,
  categories,
  description,
  suggestedCategories,
  suggestedDescription,
  refetch,
}: {
  placeId: string;
  categories: readonly string[];
  description: string | null;
  suggestedCategories: readonly string[];
  suggestedDescription: string | null;
  refetch: () => void;
}) {
  // Optimistic: a tapped chip leaves the row at once, and comes back only if
  // the server refused it.
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const [descriptionTaken, setDescriptionTaken] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [, accept] = useMutation(AcceptPlaceSuggestionMutation);
  const [dismissState, dismiss] = useMutation(DismissPlaceSuggestionsMutation);

  const chips = visibleSuggestions(suggestedCategories, categories, taken);
  const offerDescription =
    !descriptionTaken &&
    suggestedDescription !== null &&
    (description ?? "").trim() === "";
  if (dismissed || (chips.length === 0 && !offerDescription)) return null;

  const onAccept = async (
    input: { category: string } | { description: true },
    label: string,
  ) => {
    if ("category" in input) {
      setTaken((current) => {
        const next = new Set(current);
        next.add(input.category);
        return next;
      });
    } else {
      setDescriptionTaken(true);
    }
    const response = await accept({ placeId, input });
    const result = response.error
      ? { ok: false as const, error: failureFromTransport(response.error) }
      : unwrapResult(response.data?.acceptPlaceSuggestion, "Place");
    if (!result.ok) {
      if ("category" in input) {
        setTaken((current) => {
          const next = new Set(current);
          next.delete(input.category);
          return next;
        });
      } else {
        setDescriptionTaken(false);
      }
      notify("Couldn't save that", {
        tone: "error",
        description: result.error.message,
      });
      return;
    }
    notify(label, { tone: "success" });
    refetch();
  };

  const onDismiss = async () => {
    setDismissed(true);
    const response = await dismiss({ placeId });
    const result = response.error
      ? { ok: false as const, error: failureFromTransport(response.error) }
      : unwrapResult(response.data?.dismissPlaceSuggestions, "Place");
    if (!result.ok) {
      setDismissed(false);
      notify("Couldn't dismiss the suggestions", { tone: "error" });
      return;
    }
    refetch();
  };

  return (
    <section
      aria-label="Suggestions"
      className="flex flex-col gap-3"
      data-testid="place-suggestions"
    >
      <div className="flex flex-row items-center justify-between gap-2">
        <h2
          id="place-suggestions-title"
          className="t-head m-0 flex flex-row items-center gap-1.5 text-ink"
        >
          <AI
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-4 text-ai"
          />
          Suggested kinds
        </h2>
        <IconButton
          aria-label="Dismiss suggestions"
          variant="ghost"
          size="sm"
          disabled={dismissState.fetching}
          onClick={() => void onDismiss()}
        >
          <Close />
        </IconButton>
      </div>
      {chips.length > 0 && (
        <ul className="flex flex-row flex-wrap gap-2">
          {chips.map((category) => {
            const label = formatCategoryLabel(category);
            return (
              <li key={category}>
                <button
                  type="button"
                  {...pressFeedback()}
                  onClick={() =>
                    void onAccept({ category }, `Tagged as ${label}`)
                  }
                  // F-185: the dash at full ai, not ai/60 (3:1 in dark too).
                  className="relative inline-flex h-9 items-center gap-1.5 rounded-full border border-ai border-dashed px-3.5 t-cap font-medium text-ai outline-none transition-[background-color,transform] duration-(--ca-dur-micro) ease-standard after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] hover:bg-ai/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-97 motion-reduce:active:scale-100"
                >
                  <Add
                    aria-hidden
                    strokeWidth={ICON_STROKE}
                    className="size-4"
                  />
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {offerDescription && (
        <div className="flex flex-col gap-2 border-ai/60 border-l-2 pl-3">
          <p className="t-cap text-ai">Suggested description</p>
          <p className="t-body text-ink">{suggestedDescription}</p>
          <Button
            variant="secondary"
            className="self-start"
            onClick={() =>
              void onAccept({ description: true }, "Description added")
            }
          >
            Use this description
          </Button>
        </div>
      )}
    </section>
  );
}
