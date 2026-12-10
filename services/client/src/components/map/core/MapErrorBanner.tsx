"use client";

import { IconButton } from "@/components/app/IconButton";
import { Close, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";

interface MapErrorBannerProps {
  /**
   * The app's own words for an error it can dismiss ("Location is off for
   * this site…"). A failed places fetch's message is a transport's and is
   * never shown (STATES-2).
   */
  message: string;
  /** Omitted for a failed places fetch: it retries rather than dismisses. */
  onDismiss?: () => void;
}

/**
 * The map's error, placed by `MapBottomStack` (and over the phone's dock):
 * the one-line card with Dismiss, for an error the app can dismiss.
 *
 * A failed places fetch (no `onDismiss`) draws nothing here (F-185,
 * V2-fid-5): the list says it once, with Try again — desktop's list column
 * ("Couldn't load places", MapPanel) and, on a phone, the dock's pill at the
 * top of the map (`MapStatusPill`, PLC-10, STATES-2, MC-error). A second
 * card over the map's foot doubled it.
 */
export function MapErrorBanner({ message, onDismiss }: MapErrorBannerProps) {
  if (!onDismiss) return null;
  return (
    <div
      role="alert"
      data-slot="map-error"
      className="flex items-start gap-3 rounded-md border border-destructive/60 bg-surface-2 py-3 pr-1.5 pl-4 text-destructive shadow-md"
    >
      <ErrorIcon
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="mt-0.5 size-4 shrink-0"
      />
      <p className="t-cap min-w-0 flex-1 self-center">{message}</p>
      <IconButton
        aria-label="Dismiss"
        size="sm"
        onClick={() => {
          feedback("press");
          onDismiss();
        }}
        className="-my-1.5 shrink-0 text-destructive hover:text-destructive"
      >
        <Close />
      </IconButton>
    </div>
  );
}
