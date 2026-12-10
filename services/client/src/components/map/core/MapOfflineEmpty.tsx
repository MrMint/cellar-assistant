"use client";

import { EmptyState } from "@/components/app/EmptyState";
import { ICON_STROKE, Place as PlaceGlyph } from "@/components/app/icons";
import { useConnectionLost } from "@/components/shell/ShellMessage";

/**
 * FR-23 (F-249): the list column offline with no places kept: what is
 * wrong, and what comes back. One drawing for the panel (MapPanel) and the
 * route's shell (MapShell, F-273).
 */
export function MapOfflineEmpty() {
  return (
    <EmptyState
      illustration={
        <span className="flex size-24 items-center justify-center rounded-full bg-raised text-glyph [&_svg]:size-12">
          <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
        </span>
      }
      title="You’re offline"
      description="Your places come back when you’re online again."
    />
  );
}

/**
 * F-273: the shell's list column while the connection is gone. Reaching
 * /map by an in-app navigation offline leaves the route's shell up (its
 * payload can't come), so the column says so; the shell hides its
 * placeholders at the same moment (`LoadingShell`, STATES-9).
 */
export function MapShellOffline() {
  const offline = useConnectionLost();
  if (!offline) return null;
  return (
    <div data-slot="map-shell-offline" className="flex flex-1 flex-col pt-6">
      <MapOfflineEmpty />
    </div>
  );
}
