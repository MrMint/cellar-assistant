"use client";

import { CloudOff, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import {
  describeLoadFailure,
  RetryButton,
  useConnectionLost,
} from "@/components/shell/ShellMessage";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useMapDesk } from "../desktop/map-desk";
import { MAP_CONTROL_EDGE } from "../maplibre/map-chrome";
import { usePlacesTileFilterTimeout } from "../maplibre/tiles";

/** FR-8 (Map board `too-many`): the server gave up on the filter here. */
export const TOO_MANY_WORDS = "Too many places for this filter here: zoom in";

/**
 * The list's load status, one rule for the phone's dock and desktop's map:
 * "loading" while the first places are on their way (not during a search,
 * which has its own spinner), "failed" when their load failed, else none.
 */
export function mapListStatus(list: {
  loading: boolean;
  failed: boolean;
  query: string;
  places: readonly unknown[];
}): "loading" | "failed" | null {
  if (list.failed) return "failed";
  return list.loading && list.query === "" && list.places.length === 0
    ? "loading"
    : null;
}

/**
 * The pill's words, from the list's status and the tiles' (F-29, FR-8).
 * W2-P1: "zoom in" wins. When the server gives up on a filter, In view's
 * query for the same filter gives up too, so "Couldn't load places / Try
 * again" would ask for a retry that cannot help; zooming in can.
 */
export function mapPillStatus(
  listStatus: "loading" | "failed" | null,
  tooMany: boolean,
): "loading" | "failed" | "too-many" | null {
  return tooMany ? "too-many" : listStatus;
}

/**
 * F-187 (Map-desktop `loading`, V2-fid-7): "Loading places" on the map, a
 * small chip at its top centre, while the list column is a skeleton. Only
 * the loading half: a failed load is said once, in the list column (F-185).
 * The renderer mounts it inside the desktop map canvas.
 *
 * F-245: it shows exactly while the panel draws its skeleton, which the
 * panel publishes on the map's desk (its opening rule holds the skeleton
 * past the first answer, so the list's own status disagreed).
 */
/**
 * W2-D12: where the desktop map's status pill sits: 16 px down the map, or,
 * under the town chips' row (`DESK_CHIP_ROW_BOTTOM`, 64 px), 76 px down.
 */
export const LOADING_CHIP_TOP = {
  plain: "top-4",
  belowTowns: "top-19",
} as const;

export function MapLoadingChip({
  belowTowns = false,
}: {
  /**
   * W2-D12: the desktop town chips' row is up (`EdgeCounts`), so the pill
   * sits under it: chrome never covers the notice.
   */
  belowTowns?: boolean;
} = {}) {
  const { listLoading } = useMapDesk();
  // F-29: the desktop map says "zoom in" in the same place when the server
  // gave up on its filter (Map-desktop `too-many`).
  const tooMany = usePlacesTileFilterTimeout();
  if (!listLoading && !tooMany) return null;
  return (
    <div
      data-slot="map-loading-chip"
      data-below-towns={belowTowns || undefined}
      className={cn(
        // W2-D12: inside the map's sides, and wrapping, so a narrow map
        // never cuts the words off.
        "pointer-events-none absolute inset-x-0 z-[12] flex justify-center px-3",
        belowTowns ? LOADING_CHIP_TOP.belowTowns : LOADING_CHIP_TOP.plain,
      )}
    >
      <MapStatusPill
        status={listLoading ? "loading" : "too-many"}
        onRetry={() => undefined}
        className="min-w-0 max-w-full"
      />
    </div>
  );
}

/**
 * The map's status pill (Map board `loading`, `error`, `too-many`; S15): one
 * pill over the map, "Loading places" while the first places are on their
 * way, "Too many places for this filter here: zoom in" when the server gave
 * up on a filtered tile (FR-8, F-29), and
 * "Couldn't load places" with an outlined Try again (L3-17) when their load
 * failed. The words are the shared load-failure pattern's (MC-error), never
 * the transport's ("[Network] Failed to fetch", STATES-2); offline adds
 * "You're offline". The pill takes the map controls' edge.
 */
export function MapStatusPill({
  status,
  onRetry,
  className,
}: {
  status: "loading" | "failed" | "too-many";
  onRetry: () => unknown;
  className?: string;
}) {
  const offline = useConnectionLost();
  const pill = `flex min-h-11 items-center gap-3 rounded-md bg-surface-1 py-1 pr-1 pl-4 shadow-md ${MAP_CONTROL_EDGE} ${className ?? ""}`;
  if (status === "too-many") {
    return (
      <div
        role="status"
        data-slot="map-status-pill"
        data-status="too-many"
        className={`${pill} pr-4`}
      >
        <span className="t-body text-ink">{TOO_MANY_WORDS}</span>
      </div>
    );
  }
  if (status === "loading") {
    return (
      <div
        role="status"
        data-slot="map-status-pill"
        data-status="loading"
        className={`${pill} pr-4`}
      >
        <Spinner aria-hidden className="size-4 text-glyph" />
        <span className="t-body text-ink">Loading places</span>
      </div>
    );
  }
  const copy = describeLoadFailure({ what: "places", offline });
  return (
    <div
      role="alert"
      data-slot="map-status-pill"
      data-status="failed"
      className={pill}
    >
      {offline ? (
        <CloudOff
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-glyph"
        />
      ) : (
        <ErrorIcon
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-glyph"
        />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="t-body text-ink">{copy.title}</span>
        {copy.body !== "" && (
          <span className="t-cap text-ink-2">{copy.body}</span>
        )}
      </span>
      <RetryButton onRetry={onRetry} className="shrink-0" />
    </div>
  );
}
