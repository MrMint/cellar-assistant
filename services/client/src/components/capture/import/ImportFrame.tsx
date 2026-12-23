"use client";

import type { ReactNode } from "react";
import { ChevronLeft } from "@/components/app/icons";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";

/**
 * The browser's Back takes the sheet's history entry off even when the sheet
 * then stays, so the next Back would leave the page without closing it
 * (R-268). This holds one for that Back.
 */
function BackEntry({ onBack }: { onBack: () => void }) {
  useOverlayLayer(true, onBack);
  return null;
}

/** The dialog (a phone: the whole screen) both ways of importing stand in. */
export function ImportFrame({
  title,
  wide = false,
  entry = 0,
  backLabel = "Back to Add",
  onClose,
  side,
  children,
}: {
  title: string;
  /** The file's table has six columns: 1080 (Finish-many `desk-import`). */
  wide?: boolean;
  /** Raised each time a Back was refused: it needs an entry of its own. */
  entry?: number;
  backLabel?: string;
  /** `toAdd`: the header's Back, which opens Add again. */
  onClose: (toAdd: boolean) => void;
  side?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  // LB39: from `md` Back is the round one with an outline.
  const outlined = wide || desktop;
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose(false);
      }}
      title={title}
      hideTitle
      // CAPTURE-20: a phone gets the whole screen, still a sheet so its Back
      // and its swipe close it here.
      className={
        desktop
          ? cn(
              "gap-0 p-0",
              // R-572: centred beside the 88 px rail, 16 px clear of each side.
              wide
                ? "sm:max-w-[min(1080px,calc(100%-7.5rem))]"
                : "sm:max-w-[min(880px,calc(100%-7.5rem))]",
            )
          : "h-dvh rounded-none data-[vaul-drawer-direction=bottom]:max-h-dvh"
      }
    >
      {entry > 0 && <BackEntry key={entry} onBack={() => onClose(false)} />}
      <div
        data-slot="import-screen"
        className={cn(
          "flex flex-col",
          // The sheet pads its body; this screen pads its own.
          desktop ? "max-h-[min(844px,calc(85dvh-2px))]" : "-mx-4 h-full",
        )}
      >
        {/* VF-7: neither end of the column gives way to the rows between. From
            md the right padding is the dialog's X (56 px) and a gap (R-122). */}
        <header className="flex min-h-18 shrink-0 items-center gap-1 pt-4 pr-18 pb-2 pl-3 max-md:pr-4">
          <Button
            variant={outlined ? "outline" : "ghost"}
            size="icon"
            className={cn(outlined && "mr-2 shrink-0 rounded-full")}
            aria-label={backLabel}
            onClick={() => onClose(true)}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Button>
          <h2
            className={cn(
              "text-ink max-md:grow",
              wide ? "t-screen min-w-0" : "t-title md:shrink-0",
            )}
          >
            {title}
          </h2>
          {side}
        </header>
        {children}
      </div>
    </ResponsiveDialog>
  );
}
