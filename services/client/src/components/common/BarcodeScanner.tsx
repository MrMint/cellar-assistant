"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { CaptureCamera } from "@/components/capture/CaptureCamera";
import {
  CaptureHeader,
  CapturePhotoPreview,
} from "@/components/capture/CaptureChrome";
import { Button } from "@/components/ui/button";
import type { Barcode } from "@/constants";
import { CameraStreamPool } from "@/lib/camera/stream-pool-context";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export type ScanMode = "barcode" | "photo";

/**
 * Where a photo goes: Search's photo search, or (X06) Add, which reads it
 * as a label, when nothing here can search by photo.
 */
export type PhotoTo = "search" | "add";

const TITLES: Readonly<Record<ScanMode, string>> = {
  barcode: "Scan a barcode",
  photo: "Search by photo",
};

/** F-64: Photo mode says up front when its photo opens Add, not results. */
const PHOTO_TO_ADD_TITLE = "Add by photo";

/** The photo's button, named for where it goes (no surprise actions). */
export const USE_PHOTO: Readonly<Record<PhotoTo, string>> = {
  search: "Search by this photo",
  add: "Read the label in Add",
};

/** F-64: why there is no result, and what the photo would do instead. */
export const NO_BARCODE_LINE: Readonly<Record<PhotoTo, string>> = {
  search:
    "Hold the code flat inside the frame and try again, or search by this photo instead.",
  add: "Hold the code flat inside the frame and try again. Photo search isn't available here, so this photo can only be read as a label in Add.",
};

/**
 * Search's scan and camera sheets (Recipes-Search 29, 40), drawn with the
 * Capture-Camera chrome that won CROSS-LOT: a title bar with Close, the
 * one live camera, a Barcode · Photo mode row, Light when the camera has a
 * torch, the shutter, and "Type it" at the left — which closes the sheet
 * back to the field. The camera has the screen and stays dark in both
 * themes (`keep-dark`). Esc closes it, on this element, not the document.
 *
 * Barcode mode reads codes off the live picture; Photo mode searches with
 * the shutter's photo. `photoOffered` false hides Photo (N07, D25).
 *
 * F-64: the live reader acts the moment it sees a code, so a shutter tap in
 * Barcode mode means it saw none. That is "No barcode found", with Try
 * again and, where a photo can go somewhere, a button that names where
 * (`photoTo`). Nothing opens Add without saying so: Photo mode's title and
 * shutter say Add too when the photo goes there.
 *
 * F-2: the sheet portals to `<body>`. Search hosts it inside its sticky
 * `z-20` header, a stacking context, where `z-50` lost to the tab bar.
 */
export const BarcodeScanner = ({
  mode,
  onModeChange,
  photoOffered,
  photoTo = "search",
  onBarcode,
  onPhoto,
  onClose,
}: {
  mode: ScanMode;
  onModeChange: (mode: ScanMode) => void;
  photoOffered: boolean;
  photoTo?: PhotoTo;
  onBarcode: (barcode: Barcode) => void;
  onPhoto: (image: string) => void;
  onClose: () => void;
}) => {
  const root = useRef<HTMLDivElement>(null);
  // The portal target exists only in the browser: mount first, then portal.
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setBody(document.body);
  }, []);

  // F-64: the shutter's photo in Barcode mode, which held no code.
  const [missed, setMissed] = useState<string | null>(null);
  // A mode change is a fresh camera, with no miss in hand.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `mode` is the trigger.
  useEffect(() => {
    setMissed(null);
  }, [mode]);

  // F-80 (WALK-A-R2-2): a miss, Try again and a mode change each swap the
  // view and unmount the control that had focus, which then fell to
  // <body>, where Esc (handled on this element) no longer reached. Focus
  // stays in the sheet: on a miss, Try again; otherwise the sheet itself.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `missed` and `mode` are the triggers.
  useEffect(() => {
    const sheet = root.current;
    if (body === null || sheet === null) return;
    if (missed !== null) {
      sheet.querySelector<HTMLElement>("[data-search-scan-retry]")?.focus();
    } else if (!sheet.contains(document.activeElement)) {
      sheet.focus();
    }
  }, [body, missed, mode]);

  const modes: ScanMode[] = photoOffered ? ["barcode", "photo"] : ["barcode"];
  const title =
    mode === "photo" && photoTo === "add" ? PHOTO_TO_ADD_TITLE : TITLES[mode];
  const tryAgain = () => {
    feedback("tick");
    setMissed(null);
  };

  if (body === null) return null;
  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      data-search-scan={mode}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
      className="keep-dark fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background text-ink outline-none"
    >
      <div className="mx-auto flex w-full max-w-[600px] flex-1 flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <CaptureHeader
          leading={
            // F-81: Close sits at x=4 like every header's (CaptureClose's -ml-2).
            <IconButton
              aria-label="Close"
              className="-ml-2 shrink-0"
              onClick={onClose}
            >
              <Close />
            </IconButton>
          }
          title={title}
        />
        {missed !== null ? (
          <div className="flex flex-col gap-4" data-search-scan-missed="">
            <CapturePhotoPreview
              photo={missed}
              alt="Your photo, where no barcode was found"
            />
            <div role="alert" className="flex flex-col gap-1 px-4">
              <h2 className="t-title">No barcode found</h2>
              <p className="t-body text-ink-2">
                {photoOffered
                  ? NO_BARCODE_LINE[photoTo]
                  : "Hold the code flat inside the frame and try again."}
              </p>
            </div>
            <div className="flex flex-col gap-2 px-4">
              <Button data-search-scan-retry="" onClick={tryAgain}>
                Try again
              </Button>
              {photoOffered && (
                <Button variant="outline" onClick={() => onPhoto(missed)}>
                  {USE_PHOTO[photoTo]}
                </Button>
              )}
            </div>
          </div>
        ) : (
          /* Barcode · Photo share one stream: no restart on a switch. */
          <CameraStreamPool>
            <CaptureCamera
              key={mode}
              className="px-0"
              shutterLabel={
                mode === "barcode" ? "Read the barcode" : USE_PHOTO[photoTo]
              }
              onBarcode={mode === "barcode" ? onBarcode : undefined}
              onCapture={
                mode === "barcode"
                  ? // The shutter's own tap already gave its feedback; a
                    // held shot (`ShutterCheck`) lands later, outside it.
                    setMissed
                  : onPhoto
              }
              overlay={
                mode === "photo" && photoTo === "add" ? (
                  <p className="inline-flex h-7 items-center gap-1.5 rounded-full bg-glass px-3 font-semibold t-cap text-on-glass">
                    Opens in Add to read the label
                  </p>
                ) : undefined
              }
              modeRow={
                modes.length > 1 ? (
                  <div
                    role="radiogroup"
                    aria-label="Scan for"
                    className="flex items-center justify-center gap-2"
                  >
                    {modes.map((value) => (
                      // biome-ignore lint/a11y/useSemanticElements: a segmented mode row, as Capture-Camera's.
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={mode === value}
                        onClick={() => {
                          if (value === mode) return;
                          feedback("tick");
                          onModeChange(value);
                        }}
                        className={cn(
                          "t-head min-h-11 min-w-11 px-3",
                          mode === value ? "text-ink" : "text-ink-2",
                        )}
                      >
                        {value === "barcode" ? "Barcode" : "Photo"}
                      </button>
                    ))}
                  </div>
                ) : undefined
              }
              leftAction={
                <button
                  type="button"
                  onClick={() => {
                    feedback("tick");
                    onClose();
                  }}
                  className="t-cap flex min-h-11 min-w-11 flex-col items-center justify-center text-ink"
                >
                  <span aria-hidden className="t-title leading-none">
                    T
                  </span>
                  Type it
                </button>
              }
            />
          </CameraStreamPool>
        )}
      </div>
    </div>,
    body,
  );
};
