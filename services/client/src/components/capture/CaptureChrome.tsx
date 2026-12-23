"use client";

import {
  createContext,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { useNavigate } from "@/components/app/useNavigate";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useNoCamera } from "./add/no-camera";

/**
 * Close, for the capture surface (X06): the tab bar steps aside there, so
 * this is the way out — back to the page ＋ was tapped on when there is one
 * in the app's own history, else to `fallbackHref` (a cold open of `/add`
 * lands on Home; a cellar's add page goes back to the cellar).
 */
export function CaptureClose({
  fallbackHref = "/",
  className,
}: {
  fallbackHref?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  return (
    <IconButton
      aria-label="Close"
      variant="ghost"
      className={cn("-ml-2 shrink-0", className)}
      onClick={() => {
        if (canGoBack()) navigate.back();
        else navigate.push(fallbackHref);
      }}
    >
      <Close />
    </IconButton>
  );
}

/**
 * The surface's header row (Capture-Camera 01): Close at the left, the title
 * centred — a plain heading, or the "Add to … ▾" button — and an optional
 * action at the right.
 */
export function CaptureHeader({
  leading,
  title,
  trailing,
}: {
  leading?: ReactNode;
  title: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    // F-69 (WALK-A-4): Close's 44 px circle sits at x = 4, where AppBar's Back
    // does (a 16 px gutter less its -12), not on the screen's edge: 12 here
    // less Close's own -8. The right side mirrors it (CAPTURE-47). A side
    // grows with what is in it, or at large text Close covers the title (H-195).
    // R-464: with no room for its words beside them (few rem across: a small
    // phone at large text), the title has the row under them.
    <div className="@container grid min-h-14 grid-cols-[minmax(44px,auto)_minmax(0,1fr)_minmax(44px,auto)] items-center gap-1 px-3">
      <div className="flex justify-start">{leading}</div>
      <div className="flex min-w-0 justify-center @max-[15rem]:order-last @max-[15rem]:col-span-3">
        {typeof title === "string" ? (
          <h1 className="t-head min-w-0 truncate text-ink">{title}</h1>
        ) : (
          <h1 className="m-0 flex min-w-0 justify-center">{title}</h1>
        )}
      </div>
      {/* Empty, it is where the camera puts `Light` (R8 §5: X, title, Light;
          an empty slot keeps the title still on a camera with no torch). */}
      <div
        className="flex justify-end @max-[15rem]:col-start-3"
        data-slot={trailing === undefined ? "capture-light-slot" : undefined}
      >
        {trailing}
      </div>
    </div>
  );
}

/** A no-feed page inside reports itself up every scope around it. */
const CaptureScopeContext = createContext<((delta: number) => void) | null>(
  null,
);

/**
 * The capture page's theme (Capture-Camera § Theme): dark while the camera
 * has a picture (the live viewfinder, `starting`, a carried photo), and the
 * page's own theme while a no-feed page shows (`first-ask`, `blocked`,
 * `no-camera`, `busy`, `slow-start`, `menu-no-reading`,
 * `recipe-no-reading`). It wraps the header and the dock with the camera,
 * so the whole page turns at once. A `.keep-dark` ancestor still wins, so
 * the surface around it uses a scope rather than `.keep-dark`.
 */
export function CaptureScope({
  className,
  children,
  slot = "capture-scope",
  ref,
}: {
  className?: string;
  children: ReactNode;
  slot?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const parent = useContext(CaptureScopeContext);
  const [noFeed, setNoFeed] = useState(0);
  const report = useCallback(
    (delta: number) => {
      setNoFeed((n) => n + delta);
      parent?.(delta);
    },
    [parent],
  );
  return (
    <CaptureScopeContext.Provider value={report}>
      <div
        ref={ref}
        data-slot={slot}
        data-feed={noFeed > 0 ? "none" : "picture"}
        className={cn(
          noFeed === 0 && "keep-dark",
          "bg-background text-ink",
          className,
        )}
      >
        {children}
      </div>
    </CaptureScopeContext.Provider>
  );
}

/** Mounted, a no-feed page turns every scope around it to the page theme. */
export function useNoFeedPage(active = true) {
  const report = useContext(CaptureScopeContext);
  useEffect(() => {
    if (report === null || !active) return;
    report(1);
    return () => report(-1);
  }, [report, active]);
}

/**
 * A photo already taken, in the camera's frame — carried in from another
 * surface (`lib/capture/photo-handoff.ts`) or held while the menu's place is
 * settled. Retake puts the live camera back.
 */
export function CapturePhotoPreview({
  photo,
  alt,
  onRetake,
  fit = "cover",
  children,
}: {
  photo: string;
  alt: string;
  /** `contain` shows the whole photo: a flattened menu page is tall. */
  fit?: "cover" | "contain";
  onRetake?: () => void;
  /** Overlaid at the bottom of the picture (a status line). */
  children?: ReactNode;
}) {
  // VF-10: with no camera it goes back to the no-camera screen.
  const noCamera = useNoCamera().reason !== null;
  return (
    <div
      data-slot="capture-preview"
      className="keep-dark relative aspect-[3/4] max-h-[64dvh] w-full overflow-hidden bg-raised md:rounded-lg"
    >
      {/* biome-ignore lint/performance/noImgElement: a local capture (data URL); nothing for /_next/image to optimise. */}
      <img
        src={photo}
        alt={alt}
        className={cn(
          "size-full",
          fit === "contain" ? "object-contain" : "object-cover",
        )}
      />
      {onRetake !== undefined && (
        <div className="absolute inset-x-0 top-0 flex justify-end p-3">
          <button
            type="button"
            onClick={() => {
              feedback("press");
              onRetake();
            }}
            className="t-head inline-flex min-h-11 items-center rounded-lg bg-glass px-4 text-on-glass outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-on-glass active:scale-97 motion-reduce:active:scale-100"
          >
            {noCamera ? "Choose another photo" : "Retake"}
          </button>
        </div>
      )}
      {children !== undefined && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 bg-gradient-to-t from-scrim-pk to-transparent px-4 pt-10 pb-4 text-center text-on-glass">
          {children}
        </div>
      )}
    </div>
  );
}
