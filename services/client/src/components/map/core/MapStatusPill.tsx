"use client";

import { CloudOff, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import {
  describeLoadFailure,
  RetryButton,
  useConnectionLost,
} from "@/components/shell/ShellMessage";
import { Spinner } from "@/components/ui/spinner";
import { MAP_CONTROL_EDGE } from "../maplibre/map-chrome";

/**
 * The map's status pill (Map board `loading`, `error`; S15): one pill over
 * the map, "Loading places" while the first places are on their way, and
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
  status: "loading" | "failed";
  onRetry: () => unknown;
  className?: string;
}) {
  const offline = useConnectionLost();
  const pill = `flex min-h-11 items-center gap-3 rounded-md bg-surface-1 py-1 pr-1 pl-4 shadow-md ${MAP_CONTROL_EDGE} ${className ?? ""}`;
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
