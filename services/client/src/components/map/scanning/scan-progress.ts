/**
 * N06a — "menu-scan truth": what a scan's two statuses mean to the screens
 * that show it, kept out of the markup so the shadcn migration (D20) swaps the
 * components and keeps this.
 *
 * Two statuses, because the pipeline has two halves. `processingStatus` is
 * extraction and turns `completed` the moment the model has read the photo —
 * before the lines are filed on the place, and before any line is matched.
 * `matchStatus` (`MenuScan.matchStatus`) is the match run. Everything that used
 * to treat `completed` as "done" raced the second half: the scanner fired the
 * place page's refetch while the menu was still empty, and the results page
 * called every line "not yet matched" while the job was still deciding.
 */

import type {
  MenuItemView,
  ScanMatchStatus,
  ScanStatus as ScanProcessingStatus,
  SuggestionView,
} from "../adapter";

export type { ScanMatchStatus, ScanProcessingStatus };

export type ScanProgress = {
  readonly processingStatus: ScanProcessingStatus;
  readonly matchStatus: ScanMatchStatus;
};

/** Nothing will change any more without somebody doing something. */
export const isMatchSettled = (status: ScanMatchStatus): boolean =>
  status === "completed" || status === "failed" || status === "skipped";

/**
 * The whole pipeline is finished: extraction failed (there is nothing to
 * match), or the match run has settled.
 */
export const isScanSettled = (scan: ScanProgress): boolean =>
  scan.processingStatus === "failed" || isMatchSettled(scan.matchStatus);

/** Extraction is finished; the match run may still be going. */
export const isExtractionDone = (scan: ScanProgress): boolean =>
  scan.processingStatus === "completed" || scan.processingStatus === "failed";

export type ScanPhase = "uploading" | "reading" | "matching" | "done";

/**
 * The step the scanner's progress shows. `null` is "no scan yet": the file is
 * still uploading, before `createMenuScan` has answered.
 */
export const scanPhase = (scan: ScanProgress | null): ScanPhase => {
  if (scan === null) return "uploading";
  if (!isExtractionDone(scan)) return "reading";
  return isScanSettled(scan) ? "done" : "matching";
};

/**
 * "Scan Complete!" auto-advances into the results (N06a): as soon as the
 * extraction has read at least one line, the results page is the better
 * screen — it shows the lines and the match run landing on them. A scan that
 * failed, or read nothing, stays on the scanner, whose message and "Scan
 * Another Menu" are the useful next step there.
 */
export const shouldOpenResults = (
  scan: ScanProgress & { readonly itemsDetected: number | null },
): boolean =>
  scan.processingStatus === "completed" && (scan.itemsDetected ?? 0) > 0;

/* -------------------------------------------------------------------------- */
/* Polling                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * How often to re-read while the pipeline works: quickly at first, since a
 * typical scan settles in 5–20 s, then backing off so a slow model run does
 * not hammer the API. Capped, not unbounded — see `POLL_GIVE_UP_MS`.
 */
export const pollDelayMs = (attempt: number): number =>
  Math.min(2_000 * 1.5 ** Math.max(0, attempt - 4), 15_000);

/**
 * Stop polling after this long and say so, rather than spin forever: the
 * outbox retries a failed step for ~17 minutes, and nobody watches a spinner
 * for that. A manual refresh restarts the clock.
 */
export const POLL_GIVE_UP_MS = 3 * 60_000;

/**
 * F-5 (FR-2): a scan still reading this long after it was taken has stuck —
 * the model is unreachable, say, while the outbox keeps retrying for ~17
 * minutes — and the page says "Couldn't read this menu" with Retry and
 * Delete instead of a spinner. Measured from the scan's own `scannedAt`
 * (stamped at upload), so a reload does not restart the clock the way the
 * poll's give-up does.
 */
export const STUCK_READING_MS = 2 * 60_000;

/** Whether a scan is still reading after {@link STUCK_READING_MS}. */
export const isStuckReading = (
  scan: {
    readonly processingStatus: ScanProcessingStatus;
    readonly scannedAt: string | null | undefined;
  },
  nowMs: number,
): boolean => {
  if (
    scan.processingStatus !== "pending" &&
    scan.processingStatus !== "processing"
  ) {
    return false;
  }
  const taken = scan.scannedAt ? Date.parse(scan.scannedAt) : Number.NaN;
  return Number.isFinite(taken) && nowMs - taken > STUCK_READING_MS;
};

/* -------------------------------------------------------------------------- */
/* One line's match, and the headline                                          */
/* -------------------------------------------------------------------------- */

/**
 * A decision the viewer has made and the server has not confirmed yet.
 * `RESET` is an Undo (F-11): the suggestion is open again, whatever the
 * server last said about it.
 */
export type PendingDecision = "ACCEPT" | "REJECT" | "RESET";

export type LineMatch =
  | {
      readonly kind: "matched";
      readonly name: string;
      readonly href: string | null;
      /** True until the server has recorded the acceptance. */
      readonly optimistic: boolean;
    }
  | { readonly kind: "suggested"; readonly suggestion: SuggestionView }
  | { readonly kind: "new" };

/**
 * What one menu line is, given everything the page knows about it.
 *
 * Precedence, and why:
 * 1. the line's own verified match on `place_menu_items` — the server's
 *    settled answer;
 * 2. an accepted suggestion, or one the viewer has just accepted. An
 *    acceptance reaches `place_menu_items` through an outbox hop
 *    (`PlaceActor.verifyMenuItemMatch`), and a cocktail's never does — it
 *    lands on `menu_item_recipes`, which this page does not read — so going
 *    by `matched_item` alone re-rendered an accepted line as "not yet
 *    matched". The acceptance *is* the match;
 * 3. the first suggestion still awaiting a decision, skipping any the viewer
 *    has just rejected, so the next candidate shows straight away. One the
 *    viewer has just undone (`RESET`) is awaiting a decision again, even
 *    while the line still carries the match its acceptance gave it — the
 *    clearing is an outbox hop behind;
 * 4. otherwise, the line is new to the catalog.
 */
export const lineMatch = (
  item: Pick<MenuItemView, "id" | "matched_item">,
  suggestions: readonly SuggestionView[],
  decisions: ReadonlyMap<string, PendingDecision> = new Map(),
  itemHref: (
    matched: NonNullable<MenuItemView["matched_item"]>,
  ) => string | null = () => null,
): LineMatch => {
  const mine = suggestions.filter((s) => s.place_menu_item_id === item.id);
  const undone = (s: SuggestionView) => decisions.get(s.id) === "RESET";
  const matchUndone = mine.some(
    (s) =>
      undone(s) &&
      s.suggested !== null &&
      s.suggested.id === item.matched_item?.id,
  );
  if (item.matched_item && !matchUndone) {
    return {
      kind: "matched",
      name: item.matched_item.name,
      href: itemHref(item.matched_item),
      optimistic: false,
    };
  }
  const accepted = mine.find(
    (s) =>
      (s.accepted === true && decisions.get(s.id) !== "REJECT" && !undone(s)) ||
      (s.pending && decisions.get(s.id) === "ACCEPT"),
  );
  if (accepted) {
    return {
      kind: "matched",
      name: accepted.suggested?.name ?? accepted.menu_item_name,
      href: accepted.suggested?.href ?? null,
      optimistic: accepted.accepted !== true,
    };
  }
  const open = mine.find(
    (s) => undone(s) || (s.pending && !decisions.has(s.id)),
  );
  if (open) return { kind: "suggested", suggestion: open };
  return { kind: "new" };
};

export type ScanHeadline = {
  readonly read: number;
  /** Confirmed lines only — never a suggestion still awaiting a decision. */
  readonly matched: number;
  readonly fresh: number;
  /** Lines with a suggestion still waiting on Accept / Reject. */
  readonly toConfirm: number;
  /** The one line the summary card leads with. */
  readonly text: string;
};

/** `MenuScan.matchCounts`: the server's count over every line of the scan. */
export type ServerMatchCounts = {
  readonly lines: number;
  readonly matched: number;
  readonly toConfirm: number;
};

export type HeadlineCounts = {
  /**
   * The server's count, used when the page has not loaded every line (or
   * every suggestion) — counting the loaded rows would undercount a long menu.
   */
  readonly server?: ServerMatchCounts | null;
  /**
   * True when every line and every suggestion is on the page. The page's own
   * count is then exact and also reflects a decision the viewer has just
   * made, before any refetch, so it wins over `server`.
   */
  readonly complete?: boolean;
};

/**
 * "8 read · 2 matched · 3 to confirm · 3 new" — the honest headline (N06a).
 *
 * `read` is what extraction read (`itemsDetected`), not how many rows the
 * page has loaded. *Matched* means confirmed: a verified match, or a
 * suggestion somebody accepted. A suggestion still awaiting Accept / Reject
 * is *to confirm* — counting it as matched read "3 matched" beside "3
 * suggested matches to confirm". *New* is the rest. Counting before the match
 * run has settled would call every line new, so until then the headline
 * says it is still matching instead of guessing.
 */
export const scanHeadline = (
  scan: ScanProgress & { readonly itemsDetected: number },
  lines: readonly LineMatch[],
  counts: HeadlineCounts = {},
): ScanHeadline => {
  const useServer = counts.server != null && counts.complete !== true;
  const server = counts.server;
  const lineCount = useServer && server ? server.lines : lines.length;
  const read = Math.max(scan.itemsDetected, lineCount, lines.length);
  const matched =
    useServer && server
      ? server.matched
      : lines.filter((line) => line.kind === "matched").length;
  const toConfirm =
    useServer && server
      ? server.toConfirm
      : lines.filter((line) => line.kind === "suggested").length;
  const fresh = Math.max(0, read - matched - toConfirm);
  const readText = `${read} read`;
  if (scan.processingStatus === "failed") {
    return { read: 0, matched: 0, fresh: 0, toConfirm: 0, text: "Not read" };
  }
  if (!isExtractionDone(scan)) {
    return { read: 0, matched: 0, fresh: 0, toConfirm: 0, text: "Reading…" };
  }
  if (scan.matchStatus === "skipped") {
    return { read, matched, fresh, toConfirm, text: readText };
  }
  if (!isMatchSettled(scan.matchStatus)) {
    return { read, matched, fresh, toConfirm, text: `${readText} · matching…` };
  }
  const parts = [readText, `${matched} matched`];
  if (toConfirm > 0) parts.push(`${toConfirm} to confirm`);
  parts.push(`${fresh} new`);
  return { read, matched, fresh, toConfirm, text: parts.join(" · ") };
};
