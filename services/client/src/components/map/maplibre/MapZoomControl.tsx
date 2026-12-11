"use client";

import type { ReactNode } from "react";
import { Add, Decrease, ICON_STROKE, MyLocation } from "@/components/app/icons";
import { cn } from "@/lib/utils";

/**
 * A filled map control (DSB-5, A74): the surface fill and the 3:1 edge in
 * both themes, so over dark tiles it still reads as a button.
 */
const CONTROL =
  "flex flex-col overflow-hidden rounded-lg border border-edge-2 bg-surface-1 text-ink shadow-md";

function ControlButton({
  label,
  shortcut,
  onClick,
  children,
}: {
  label: string;
  shortcut: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={shortcut}
      onClick={onClick}
      className="flex size-11 items-center justify-center outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-accent"
    >
      {children}
    </button>
  );
}

/**
 * Map-desktop's zoom and locate (DSB-5): + and − as one filled group, Go to
 * my location below it as its own filled square, at the map's foot right.
 */
export function MapZoomControl({
  onZoomIn,
  onZoomOut,
  onLocate,
  className,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocate: () => void;
  className?: string;
}) {
  return (
    <div
      data-slot="map-zoom"
      className={cn("flex flex-col items-end gap-2", className)}
    >
      <fieldset
        aria-label="Zoom"
        className={cn(CONTROL, "m-0 min-w-0 divide-y divide-edge p-0")}
      >
        <ControlButton label="Zoom in" shortcut="+" onClick={onZoomIn}>
          <Add aria-hidden strokeWidth={ICON_STROKE} />
        </ControlButton>
        <ControlButton label="Zoom out" shortcut="-" onClick={onZoomOut}>
          <Decrease aria-hidden strokeWidth={ICON_STROKE} />
        </ControlButton>
      </fieldset>
      <div className={CONTROL}>
        <ControlButton
          label="Go to my location"
          shortcut="L"
          onClick={onLocate}
        >
          <MyLocation aria-hidden strokeWidth={ICON_STROKE} />
        </ControlButton>
      </div>
    </div>
  );
}
