"use client";

import { useEffect, useState } from "react";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { ItemOnboarding } from "@/components/common/OnboardingWizard/ItemOnboarding";
import { Skeleton } from "@/components/ui/skeleton";
import { CameraStreamPool } from "@/lib/camera/stream-pool-context";
import { BackLabelIntent } from "@/lib/capture/back-label-intent";
import {
  type CaptureMode,
  defaultCaptureMode,
  readCapturePrefs,
  rememberCapturePrefs,
} from "@/lib/capture/capture-prefs";
import { photoHandoff } from "@/lib/capture/photo-handoff";
import { ModeRow } from "./add/ModeRow";
import { CaptureClose, CaptureScope } from "./CaptureChrome";
import type { AddableCellar } from "./CellarPicker";
import { MenuCapture } from "./MenuCapture";
import { RecipeCapture } from "./RecipeCapture";

export type CaptureSurfaceProps = {
  /** The type a bottle is read as: the route's, or the first default. */
  type: ApiItemType;
  /** `type` came from the entry (`?type=`), so the last used does not replace it. */
  typeExplicit?: boolean;
  /** The mode an entry asked for (`?mode=`), which wins over the last used. */
  mode?: CaptureMode;
  /** The cellars the viewer may add to (the draft card's "Into" row). */
  cellars?: readonly AddableCellar[];
  /** `?draft=<id>`: reopen a bottle's read left running in the background. */
  resumeId?: string;
  /** `?cellar=<id>` beside `?draft=`: the cellar that bottle was aimed at. */
  resumeCellarId?: string;
  /** `?photo=<token>`: a photo carried in (`lib/capture/photo-handoff.ts`). */
  photoToken?: string;
  /**
   * `?place=<id>`, read as the viewer (HOM-52): where ＋ was pressed. The
   * label camera's title shows it as `At <place> ×` until it is cleared.
   */
  contextPlace?: { id: string; name: string };
  /** `?retry=<file id>`: read a failed draft's stored label again. */
  retryFileId?: string;
  /** `?replaces=<draft id>` (F-178): the failed draft a Retake replaces. */
  replaces?: string;
  /**
   * `?back=1` beside `?draft=` (H5-5): the resumed draft opens with its
   * back-label camera open. Without a draft to resume it asks nothing.
   */
  openBackLabel?: boolean;
  /**
   * FI1-17: a cellar's own add page (`PinnedCellarCapture`). The bottle goes
   * to this cellar (no picker: the board's pinned camera has none), and the
   * mode row stays, as the board draws it. `chooseType`: `/items/add`, the
   * type picked on the page; else the route's type is fixed.
   */
  pinned?: { cellarId: string; cellarName: string; chooseType: boolean };
  /** Close's way back on a cold open (a pinned cellar's page). */
  closeHref?: string;
};

type Resolved = { mode: CaptureMode; photo?: string };

/**
 * What ＋ opens (X06): **the camera**, full screen (the tab bar steps aside;
 * Close is the way out), with the mode row Bottle · Menu · Recipe right under
 * the picture. It opens on the mode an entry asked for, else the last one
 * used, else Bottle — never a guess from the picture (D25, no classifier).
 *
 * - **Bottle** is X05's snap-once flow (`ItemOnboarding`): a barcode read off
 *   the live picture, the label read at the shutter, a draft card.
 * - **Menu** scans a menu from anywhere, settling its place with "At …?"
 *   (`MenuCapture`).
 * - **Recipe** reads a recipe photo into a draft recipe (`RecipeCapture`).
 *
 * A photo can cross between them without being taken again: a label read
 * that says "menu" switches to Menu with the same photo, and a photo carried
 * in from elsewhere (photo search's fallback) opens in its mode's preview.
 *
 * The mode and a carried photo live in this browser only (the last mode in
 * `capture-prefs`, the photo in memory), so they are settled after mount and
 * no camera starts before they are: a remembered Menu must not open the
 * Bottle camera for a frame first.
 */
export function CaptureSurface({
  type,
  typeExplicit = false,
  mode: explicitMode,
  cellars,
  resumeId,
  resumeCellarId,
  photoToken,
  contextPlace,
  retryFileId,
  replaces,
  openBackLabel = false,
  pinned,
  closeHref,
}: CaptureSurfaceProps) {
  const [resolved, setResolved] = useState<Resolved | null>(null);
  // HOM-52: the `At <place>` chip's ×, for this visit (every mode).
  const [place, setPlace] = useState(contextPlace);
  // Each switch, and each carried photo, starts its mode fresh.
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (resolved !== null) return;
    const photo =
      photoToken === undefined ? undefined : photoHandoff.take(photoToken);
    setResolved({
      // A draft to resume (or a label to read again) is a bottle's,
      // whatever was used last.
      mode:
        resumeId !== undefined || retryFileId !== undefined
          ? "bottle"
          : defaultCaptureMode(explicitMode, readCapturePrefs()),
      ...(photo === undefined ? {} : { photo }),
    });
  }, [resolved, photoToken, resumeId, retryFileId, explicitMode]);

  const switchTo = (mode: CaptureMode, photo?: string) => {
    rememberCapturePrefs({ mode });
    setResolved({ mode, ...(photo === undefined ? {} : { photo }) });
    setRun((n) => n + 1);
  };

  const leading = <CaptureClose fallbackHref={closeHref} />;

  if (resolved === null) {
    return (
      <CaptureScope
        slot="capture-surface"
        className="-m-4 min-h-[calc(100%+2rem)] p-4"
      >
        <div className="mx-auto flex w-full max-w-[600px] flex-col gap-3">
          <div className="flex min-h-11 items-center gap-1">{leading}</div>
          <Skeleton className="aspect-[3/4] max-h-[64dvh] w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-md" />
        </div>
      </CaptureScope>
    );
  }

  const modeRow = (
    <ModeRow value={resolved.mode} onValueChange={(next) => switchTo(next)} />
  );

  return (
    <CaptureScope
      slot="capture-surface"
      // Capture-Camera § Theme (H5-10): dark while the camera has a picture,
      // the page's theme on a no-feed page — the surface root is a scope, so
      // a no-feed page inside turns it, bleeding over the shell's padding.
      className="-m-4 min-h-[calc(100%+2rem)] p-4"
    >
      {/* One camera stream across the modes: a switch remounts the mode's
          screen, and its camera takes the stream the last one parked. */}
      <CameraStreamPool>
        <div className="mx-auto w-full max-w-[600px]">
          {resolved.mode === "bottle" ? (
            <BackLabelIntent.Provider
              value={openBackLabel && run === 0 && resumeId !== undefined}
            >
              <ItemOnboarding
                key={run}
                type={type}
                typeExplicit={typeExplicit}
                {...(pinned === undefined
                  ? { chooseType: true, cellars }
                  : {
                      chooseType: pinned.chooseType,
                      cellarId: pinned.cellarId,
                      cellarName: pinned.cellarName,
                    })}
                resumeId={run === 0 ? resumeId : undefined}
                resumeCellarId={run === 0 ? resumeCellarId : undefined}
                retryFileId={run === 0 ? retryFileId : undefined}
                replaces={run === 0 ? replaces : undefined}
                leading={leading}
                modeRow={modeRow}
                initialPhoto={resolved.photo}
                onScanAsMenu={(photo) => switchTo("menu", photo)}
                {...(place === undefined
                  ? {}
                  : {
                      contextPlace: place,
                      onClearPlace: () => setPlace(undefined),
                    })}
              />
            </BackLabelIntent.Provider>
          ) : resolved.mode === "menu" ? (
            <MenuCapture
              key={run}
              // H5-79: ＋ pressed at a place carries it into Menu too.
              {...(place === undefined ? {} : { place })}
              leading={leading}
              modeRow={modeRow}
              initialPhoto={resolved.photo}
              // `menu-no-reading`'s Add an item: the label mode, in place.
              onAddItem={() => switchTo("bottle")}
            />
          ) : (
            <RecipeCapture
              key={run}
              leading={leading}
              modeRow={modeRow}
              initialPhoto={resolved.photo}
            />
          )}
        </div>
      </CameraStreamPool>
    </CaptureScope>
  );
}
