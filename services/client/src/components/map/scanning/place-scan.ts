"use client";

/**
 * The place page's Menu section reads the viewer's newest scan of this place
 * (O-7, Q-99): a scan still reading shows in the section, a failed one says
 * so with Try again, and a read one names its date and opens its whole-menu
 * page (`/map/scans/{id}`).
 *
 * No new document: `ScanHistoryQuery` (`myMenuScans`, newest first) is the
 * scan history's own read; the place's scan is the first row whose place is
 * this one. Twenty rows reach any scan a viewer just made.
 */

import { useCallback, useMemo } from "react";
import { useQuery } from "urql";
import { useReread } from "@/hooks/useReread";
import { unwrapResult } from "@/lib/api/result";
import { ScanHistoryQuery } from "../queries";

/** A scan as the section needs it. */
export type PlaceScanRow = {
  readonly id: string;
  readonly placeId: string | null;
  readonly processingStatus: string;
  readonly scannedAt: string | null;
  readonly processedAt: string | null;
  /** Its owner stopped it while it read (H5-86): the section skips it. */
  readonly stopped?: boolean;
};

export type PlaceScanState =
  | { readonly kind: "none" }
  | { readonly kind: "reading"; readonly id: string; readonly slow: boolean }
  | { readonly kind: "failed"; readonly id: string }
  | { readonly kind: "read"; readonly id: string; readonly at: string | null };

/** How long a scan reads before the section says it is taking a while. */
export const PLACE_SCAN_SLOW_MS = 2 * 60_000;

/** Rows read: the newest few of the viewer's scans. */
export const PLACE_SCAN_ROWS = 20;

/**
 * The viewer's newest scan of this place, as the section shows it (pure).
 * `rows` is newest first, as `myMenuScans` returns them.
 */
export const placeScanState = (
  rows: readonly PlaceScanRow[],
  placeId: string,
  now: number,
): PlaceScanState => {
  // A stopped scan is no scan (Places-Place `scanStop`): the section goes
  // back to what it showed before, an older read scan included.
  const scan = rows.find(
    (row) => row.placeId === placeId && row.stopped !== true,
  );
  if (scan === undefined) return { kind: "none" };
  switch (scan.processingStatus) {
    case "pending":
    case "processing": {
      const started =
        scan.scannedAt === null ? Number.NaN : Date.parse(scan.scannedAt);
      return {
        kind: "reading",
        id: scan.id,
        slow: Number.isFinite(started) && now - started >= PLACE_SCAN_SLOW_MS,
      };
    }
    case "failed":
      return { kind: "failed", id: scan.id };
    default:
      return {
        kind: "read",
        id: scan.id,
        at: scan.processedAt ?? scan.scannedAt,
      };
  }
};

/**
 * The section's read: the newest scans, and `recheck` to read them again
 * (Check again, and after a scan started here settles).
 */
export function usePlaceScanRows(): {
  rows: readonly PlaceScanRow[];
  recheck: () => void;
} {
  const [{ data }] = useQuery({
    query: ScanHistoryQuery,
    variables: { first: PLACE_SCAN_ROWS },
    requestPolicy: "cache-and-network",
  });
  const reread = useReread(ScanHistoryQuery, { first: PLACE_SCAN_ROWS });
  const rows = useMemo(() => {
    const read = unwrapResult(data?.myMenuScans, "MenuScanConnection");
    if (!read.ok) return [];
    return read.data.edges.map(({ node }): PlaceScanRow => ({
      id: node.id,
      placeId: node.place?.id ?? null,
      processingStatus: node.processingStatus,
      scannedAt: node.scannedAt ?? null,
      processedAt: node.processedAt ?? null,
      stopped: node.stopped,
    }));
  }, [data]);
  const recheck = useCallback(() => void reread(), [reread]);
  return { rows, recheck };
}
