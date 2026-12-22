"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "@/components/app/IconButton";
import { Close, Keyboard } from "@/components/app/icons";
import { DockSlot } from "@/components/capture/add/DockSlot";
import { CaptureCamera } from "@/components/capture/CaptureCamera";
import {
  CaptureHeader,
  CapturePhotoPreview,
} from "@/components/capture/CaptureChrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Barcode } from "@/constants";
import {
  readBarcodeInPicture,
  useReaderFailed,
} from "@/hooks/useBarcodeScanner";
import { CameraStreamPool } from "@/lib/camera/stream-pool-context";
import { feedback } from "@/lib/feedback";
import { barcodeProblem, normalizeBarcode } from "@/lib/items/barcode";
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

/** HOME-28: the number under the bars, typed instead of scanned. */
function TypedBarcode({
  onSubmit,
  onCamera,
}: {
  onSubmit: (code: string) => void;
  onCamera: () => void;
}) {
  const id = useId();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = normalizeBarcode(code);
    const wrong =
      text === ""
        ? "Type the number printed under the bars."
        : barcodeProblem(text);
    setProblem(wrong);
    if (wrong === null) onSubmit(text);
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4 px-4 pt-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>Barcode number</Label>
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="search"
          value={code}
          aria-invalid={problem !== null || undefined}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          onChange={(event) => {
            setCode(event.target.value);
            setProblem(null);
          }}
        />
        {problem !== null && (
          <p id={`${id}-problem`} role="alert" className="t-cap text-danger">
            {problem}
          </p>
        )}
      </div>
      <Button type="submit">Search</Button>
      <Button type="button" variant="outline" onClick={onCamera}>
        Use the camera
      </Button>
    </form>
  );
}

/**
 * Search's scan and camera sheets (Recipes-Search 29, 40), drawn with the
 * Capture-Camera chrome that won CROSS-LOT: a title bar with Close, the
 * one live camera, a Barcode · Photo mode row, Light when the camera has a
 * torch, the shutter, and Add's "Type it" at the left. In Barcode mode that
 * takes the number typed (HOME-28); in Photo mode it closes back to Search's
 * field. The camera has the screen and stays dark in both themes
 * (`keep-dark`). Esc closes it, on this element, not the document.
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
/** The reader itself could not be loaded: no frame or photo will do. */
export const NO_READER_LINE =
  "Barcode scanning isn’t working right now. Type the number instead.";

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
  // V3-9: the picture being read, and whether the read itself failed.
  const [reading, setReading] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  const noReader = useReaderFailed();
  // The file just picked, at its own size: the camera hands on a smaller copy.
  const picked = useRef<File | null>(null);
  // Only the last read counts: Close or a mode change drops it.
  const read = useRef(0);
  useEffect(
    () => () => {
      read.current += 1;
    },
    [],
  );
  const readPicture = async (photo: string) => {
    const source = picked.current ?? photo;
    picked.current = null;
    read.current += 1;
    const mine = read.current;
    setReading(photo);
    let found: Barcode | null = null;
    let failed = false;
    try {
      found = await readBarcodeInPicture(source);
    } catch {
      failed = true;
    }
    if (read.current !== mine) return;
    setReading(null);
    if (found !== null) {
      onBarcode(found);
      return;
    }
    setUnread(failed);
    setMissed(photo);
  };
  // HOME-28: "Type it" in Barcode mode, the number instead of the camera.
  const [typing, setTyping] = useState(false);
  // A mode change is a fresh camera, with no miss in hand.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `mode` is the trigger.
  useEffect(() => {
    read.current += 1;
    picked.current = null;
    setReading(null);
    setMissed(null);
    setTyping(false);
  }, [mode]);

  // F-80 (WALK-A-R2-2): a miss, Try again and a mode change each swap the
  // view and unmount the control that had focus, which then fell to
  // <body>, where Esc (handled on this element) no longer reached. Focus
  // stays in the sheet: on a miss, Try again; otherwise the sheet itself.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `missed`, `reading`, `mode` and `typing` are the triggers.
  useEffect(() => {
    const sheet = root.current;
    if (body === null || sheet === null) return;
    if (missed !== null) {
      sheet.querySelector<HTMLElement>("[data-search-scan-retry]")?.focus();
    } else if (typing) {
      sheet.querySelector<HTMLElement>("input")?.focus();
    } else if (!sheet.contains(document.activeElement)) {
      sheet.focus();
    }
  }, [body, missed, reading, mode, typing]);

  const modes: ScanMode[] = photoOffered ? ["barcode", "photo"] : ["barcode"];
  const title = typing
    ? "Type a barcode"
    : mode === "photo" && photoTo === "add"
      ? PHOTO_TO_ADD_TITLE
      : TITLES[mode];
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
      // The library's input is inside the camera, which shrinks what it reads.
      onClickCapture={() => {
        picked.current = null;
      }}
      onChangeCapture={(event) => {
        const { target } = event;
        if (target instanceof HTMLInputElement && target.type === "file") {
          picked.current = target.files?.[0] ?? null;
        }
      }}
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
        {typing ? (
          <TypedBarcode
            onSubmit={(text) => onBarcode({ text })}
            onCamera={() => setTyping(false)}
          />
        ) : reading !== null ? (
          <CapturePhotoPreview photo={reading} alt="Your photo">
            <p
              role="status"
              className="w-fit rounded-2xl bg-glass px-3 py-1.5 font-semibold t-cap text-on-glass"
            >
              Reading the barcode…
            </p>
          </CapturePhotoPreview>
        ) : missed !== null ? (
          <div className="flex flex-col gap-4" data-search-scan-missed="">
            <CapturePhotoPreview
              photo={missed}
              alt={
                unread ? "Your photo" : "Your photo, where no barcode was found"
              }
            />
            <div role="alert" className="flex flex-col gap-1 px-4">
              <h2 className="t-title">
                {unread ? "This photo couldn’t be read" : "No barcode found"}
              </h2>
              <p className="t-body text-ink-2">
                {unread && noReader
                  ? NO_READER_LINE
                  : photoOffered
                    ? NO_BARCODE_LINE[photoTo]
                    : "Hold the code flat inside the frame and try again."}
              </p>
            </div>
            <div className="flex flex-col gap-2 px-4">
              <Button data-search-scan-retry="" onClick={tryAgain}>
                Try again
              </Button>
              {unread && noReader && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setMissed(null);
                    setTyping(true);
                  }}
                >
                  Type the number
                </Button>
              )}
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
                    (photo) => void readPicture(photo)
                  : onPhoto
              }
              overlay={
                mode === "photo" && photoTo === "add" ? (
                  // HOME-17: why a search control is an add control here.
                  <p className="rounded-2xl bg-glass px-3 py-1.5 text-center font-semibold t-cap text-on-glass">
                    Photo search isn&rsquo;t available here. Your photo opens in
                    Add to read the label.
                  </p>
                ) : mode === "barcode" && noReader ? (
                  <p
                    role="alert"
                    className="rounded-2xl bg-glass px-3 py-1.5 text-center font-semibold t-cap text-on-glass"
                  >
                    {NO_READER_LINE}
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
                <DockSlot
                  glyph={<Keyboard />}
                  word="Type it"
                  onClick={() => {
                    if (mode === "barcode") setTyping(true);
                    else onClose();
                  }}
                />
              }
            />
          </CameraStreamPool>
        )}
      </div>
    </div>,
    body,
  );
};
