"use client";

import { useEffect, useRef, useState } from "react";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  ItemOnboarding,
  type ItemOnboardingProps,
} from "@/components/common/OnboardingWizard/ItemOnboarding";
import { Skeleton } from "@/components/ui/skeleton";
import { useAiCapabilities } from "@/lib/ai/capabilities";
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
import { NoCameraProvider } from "./add/no-camera";
import { CaptureClose, CaptureScope } from "./CaptureChrome";
import type { AddableCellar } from "./CellarPicker";
import { MenuCapture } from "./MenuCapture";
import { RecipeCapture } from "./RecipeCapture";
import {
  initialModes,
  litTab,
  type ModeEvent,
  type ModeState,
  modesReducer,
} from "./route/modes";
import { RoutedNotice } from "./route/RoutedNotice";
import { useSurePlace } from "./sure-place";
import { useWhereCellars } from "./where";
import { KindSheet } from "./which-one/KindSheet";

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
   * `?place=<id>`, read as the viewer (HOM-52): where ＋ was pressed. Menu
   * takes it as it is; Label names only a place it is sure of
   * (`useSurePlace`).
   */
  contextPlace?: { id: string; name: string };
  /** `?at=page` (LB13): `contextPlace` is the page ＋ was pressed on. */
  fromPlacePage?: boolean;
  /** `?retry=<file id>`: read a failed draft's stored label again. */
  retryFileId?: string;
  /** `?replaces=<draft id>` (F-178): the failed draft a Retake replaces. */
  replaces?: string;
  /**
   * `?cellar=none&want=1` (H-47): what is saved goes on Want to try, in no
   * cellar unless one is picked.
   */
  want?: boolean;
  /** `?barcode=` (H-78): a code in hand, as if the camera had read it. */
  barcode?: string;
  /**
   * `?back=1` beside `?draft=` (H5-5): the resumed draft opens with its
   * back-label camera open. Without a draft to resume it asks nothing.
   */
  openBackLabel?: boolean;
  /**
   * FI1-17: a cellar's own add page (`PinnedCellarCapture`). The bottle goes
   * to this cellar unless another is picked in the title (L3), and the mode
   * row stays, as the board draws it. `chooseType`: `/items/add`, the
   * type picked on the page; else the route's type is fixed.
   */
  pinned?: { cellarId: string; cellarName: string; chooseType: boolean };
  /** Close's way back on a cold open (a pinned cellar's page). */
  closeHref?: string;
};

/** L3: a cellar's own add page has the picker too, over the viewer's cellars. */
function PinnedOnboarding(props: ItemOnboardingProps) {
  const cellars = useWhereCellars() ?? undefined;
  return <ItemOnboarding {...props} cellars={cellars} />;
}

type Resolved = {
  modes: ModeState;
  photo?: string;
  /** Decisions I: `photo` arrived by the router (its claim shows). */
  routedHere?: boolean;
  /** A photo handed to the label read at once, in this kind if picked. */
  readNow?: { photo: string; itemType?: ApiItemType };
};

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
  contextPlace: place,
  fromPlacePage = false,
  retryFileId,
  replaces,
  want = false,
  barcode,
  openBackLabel = false,
  pinned,
  closeHref,
}: CaptureSurfaceProps) {
  const [resolved, setResolved] = useState<Resolved | null>(null);
  // A cellar's own add page was chosen to fill that cellar: no bar there.
  const sure = useSurePlace({
    enabled: pinned === undefined,
    ...(fromPlacePage && place !== undefined ? { page: place } : {}),
  });
  // Each switch, and each carried photo, starts its mode fresh.
  const [run, setRun] = useState(0);
  // V1-2: this page stays mounted between visits, so a draft to finish (or
  // a Retake, or Want to try's Add) can arrive while Menu or Recipe is up,
  // or after a switch. It belongs to the label mode's run on screen then:
  // `ItemOnboarding` follows it from there, strip and typed text and all.
  const [entryRun, setEntryRun] = useState(0);
  const entry = [
    resumeId,
    retryFileId,
    replaces,
    want ? "want" : "",
    barcode,
  ].join("|");
  const entered = useRef(entry);
  // Decisions I: the photo router, when this deployment has it. `/add`
  // opens without waiting for the answer; a late one lights Auto (below).
  const capabilities = useAiCapabilities();
  const routing = capabilities?.photoRouting === true;
  // `Not a menu?` / `Not a recipe?`: the kind sheet over that mode.
  const [correcting, setCorrecting] = useState(false);

  useEffect(() => {
    if (resolved !== null) return;
    const photo =
      photoToken === undefined ? undefined : photoHandoff.take(photoToken);
    // A draft to resume (or a label to read again) is a bottle's,
    // whatever was used last.
    const resuming =
      resumeId !== undefined || retryFileId !== undefined || want;
    setResolved({
      modes: initialModes({
        routing,
        mode: resuming
          ? "bottle"
          : defaultCaptureMode(explicitMode, readCapturePrefs()),
        explicit: resuming || explicitMode !== undefined || photo !== undefined,
      }),
      ...(photo === undefined ? {} : { photo }),
    });
  }, [
    resolved,
    routing,
    photoToken,
    resumeId,
    retryFileId,
    want,
    explicitMode,
  ]);

  useEffect(() => {
    if (resolved === null || entered.current === entry) return;
    entered.current = entry;
    const asked = entry !== "||||";
    if (!asked || resolved.modes.mode === "bottle") {
      setEntryRun(run);
      return;
    }
    setResolved({
      modes: initialModes({ routing, mode: "bottle", explicit: true }),
    });
    setEntryRun(run + 1);
    setRun(run + 1);
  }, [entry, resolved, routing, run]);

  // A late answer that turns the router on (or off) after `/add` opened,
  // before the person touched the row: Auto leads, or goes.
  const touched = useRef(false);
  useEffect(() => {
    if (resolved === null || touched.current) return;
    if (
      routing &&
      !resolved.modes.sorting &&
      resolved.modes.mode === "bottle"
    ) {
      const explicit =
        resumeId !== undefined ||
        retryFileId !== undefined ||
        explicitMode !== undefined ||
        resolved.photo !== undefined;
      if (!explicit) {
        setResolved({
          ...resolved,
          modes: initialModes({ routing, mode: "bottle", explicit }),
        });
      }
    }
  }, [routing, resolved, resumeId, retryFileId, explicitMode]);

  // The latest state, for moves that land later (the router's answer).
  const current = useRef(resolved);
  current.current = resolved;
  const move = (event: ModeEvent, carry: Omit<Resolved, "modes"> = {}) => {
    const before = current.current;
    if (before === null) return;
    if (event.type !== "routed") touched.current = true;
    const modes = modesReducer(before.modes, event, routing);
    // Only the person's own choice is remembered for next time.
    // Auto is Bottle with nothing asked for: stored as that, it reopens in
    // Auto, and the last Menu or Recipe no longer wins (CAPTURE-28).
    if (event.type === "pick" || event.type === "auto") {
      rememberCapturePrefs({ mode: modes.mode });
    }
    const remount =
      modes.mode !== before.modes.mode ||
      carry.photo !== undefined ||
      carry.readNow !== undefined;
    const next = remount ? { modes, ...carry } : { ...before, modes };
    current.current = next;
    setResolved(next);
    if (remount) setRun((n) => n + 1);
  };

  const switchTo = (mode: CaptureMode, photo?: string) =>
    move({ type: "pick", mode }, photo === undefined ? {} : { photo });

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

  const { modes } = resolved;
  const Onboarding = pinned === undefined ? ItemOnboarding : PinnedOnboarding;
  const sorting = routing && modes.sorting;
  const modeRow = (
    <ModeRow
      value={modes.mode}
      onValueChange={(next) => switchTo(next)}
      {...(routing
        ? {
            auto: {
              lit: litTab(modes) === "auto",
              onAuto: () => move({ type: "auto" }),
            },
            routed: modes.routed,
          }
        : {})}
    />
  );
  // The router's claim and its correction (`to-menu`, `to-recipe`).
  const claim =
    resolved.routedHere === true && modes.mode !== "bottle"
      ? modes.mode === "menu"
        ? { claim: "Looks like a menu", correction: "Not a menu?" }
        : { claim: "Looks like a recipe", correction: "Not a recipe?" }
      : null;
  const notice =
    claim === null ? undefined : (
      <RoutedNotice {...claim} onCorrect={() => setCorrecting(true)} />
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
        <NoCameraProvider>
          <div className="relative mx-auto w-full max-w-[600px]">
            {/* CAPTURE-30: over the picture (under the header row), so the
              shutter keeps its place. Label places its own. */}
            {modes.mode !== "bottle" && (
              <OfflineStrip
                placed
                className="pointer-events-none absolute inset-x-0 top-17 z-20"
              />
            )}
            {modes.mode === "bottle" ? (
              <BackLabelIntent.Provider
                value={
                  openBackLabel && run === entryRun && resumeId !== undefined
                }
              >
                <Onboarding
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
                  resumeId={run === entryRun ? resumeId : undefined}
                  resumeCellarId={run === entryRun ? resumeCellarId : undefined}
                  retryFileId={run === entryRun ? retryFileId : undefined}
                  replaces={run === entryRun ? replaces : undefined}
                  want={want && run === entryRun}
                  barcode={barcode}
                  leading={leading}
                  modeRow={modeRow}
                  initialPhoto={resolved.photo}
                  onScanAsMenu={(photo) => switchTo("menu", photo)}
                  routing={sorting}
                  onMove={(to, photo, by) =>
                    move(
                      by === "router"
                        ? { type: "routed", mode: to }
                        : { type: "corrected", mode: to },
                      { photo, routedHere: by === "router" },
                    )
                  }
                  onRoutedLabel={() => move({ type: "routed", mode: "bottle" })}
                  {...(resolved.readNow === undefined
                    ? {}
                    : { readNow: resolved.readNow })}
                  {...(sure === undefined
                    ? {}
                    : {
                        contextPlace: { id: sure.id, name: sure.name },
                        waits: sure.waits,
                      })}
                />
              </BackLabelIntent.Provider>
            ) : modes.mode === "menu" ? (
              <MenuCapture
                key={run}
                // H5-79: ＋ pressed at a place carries it into Menu too.
                {...(place === undefined ? {} : { place })}
                leading={leading}
                modeRow={modeRow}
                initialPhoto={resolved.photo}
                // `menu-no-reading`'s Add an item: the label mode, in place.
                onAddItem={() => switchTo("bottle")}
                notice={notice}
              />
            ) : (
              <RecipeCapture
                key={run}
                leading={leading}
                modeRow={modeRow}
                initialPhoto={resolved.photo}
                readNow={resolved.routedHere === true}
                notice={notice}
              />
            )}
            {/* `not-menu`: the kind sheet for a photo the router moved. A kind
              reads it as that label; the other mode takes it there; the
              footer keeps it where it is. */}
            {claim !== null && resolved.photo !== undefined && (
              <KindSheet
                open={correcting}
                onOpenChange={setCorrecting}
                photo={resolved.photo}
                from={claim.claim}
                modes={modes.mode === "menu" ? ["recipe"] : ["menu"]}
                onPickMode={(mode) => {
                  setCorrecting(false);
                  move(
                    { type: "corrected", mode },
                    {
                      ...(resolved.photo === undefined
                        ? {}
                        : { photo: resolved.photo }),
                    },
                  );
                }}
                onPick={(kind) => {
                  setCorrecting(false);
                  const { photo } = resolved;
                  if (photo === undefined) return;
                  move(
                    { type: "corrected", mode: "bottle" },
                    { readNow: { photo, itemType: kind } },
                  );
                }}
                later={{
                  label:
                    modes.mode === "menu" ? "It’s a menu" : "It’s a recipe",
                  onClick: () => setCorrecting(false),
                }}
              />
            )}
          </div>
        </NoCameraProvider>
      </CameraStreamPool>
    </CaptureScope>
  );
}
