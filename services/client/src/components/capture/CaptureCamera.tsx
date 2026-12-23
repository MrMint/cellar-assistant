"use client";

import { useReducedMotion } from "motion/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Camera as CameraGlyph,
  CameraOff,
  Check,
  Flashlight,
  Idea,
  PhotoLibrary,
} from "@/components/app/icons";
import { Spinner } from "@/components/ui/spinner";
import type { Barcode } from "@/constants";
import { useAutoShutter } from "@/hooks/useAutoShutter";
import { useBarcodeScanner, useReaderFailed } from "@/hooks/useBarcodeScanner";
import { useCameraConsent } from "@/hooks/useCameraConsent";
import { useCameraStatus } from "@/hooks/useCameraStatus";
import { useLightMeter } from "@/hooks/useLightMeter";
import { libraryImageToDataUrl } from "@/lib/camera/library-image";
import {
  coverPointToFrame,
  type Lens,
  type LensKind,
  pinchZoom,
  zoomLabel,
  zoomStops,
} from "@/lib/camera/track-controls";
import { readCapturePrefs } from "@/lib/capture/capture-prefs";
import { feedback } from "@/lib/feedback";
import { focusRing, gesture } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { CameraHelpSheet } from "./add/CameraHelpSheet";
import { ReadingOff } from "./add/camera-glyphs";
import {
  failureWords,
  firstAskWords,
  type NoFeedAction,
  type NoFeedWords,
  PHOTO_HELP_STEPS,
} from "./add/camera-words";
import { DockSlot } from "./add/DockSlot";
import { NoFeedFrame, type NoFeedFrameProps } from "./add/NoFeedFrame";
import { isNoCamera, useNoCamera } from "./add/no-camera";
import { printedBarcode } from "./add/printed-barcode";
import { useViewfinderFill } from "./add/viewfinder-fill";
import { CaptureScope } from "./CaptureChrome";
import { ShutterCheckCard, useShutterCheck } from "./ShutterCheck";

/**
 * The label camera: back-facing and as large as it will go — every value
 * `ideal`, never `min`/`exact` (N04: a hard constraint is a refusal on the
 * cameras that cannot meet it). 3840 rather than 1920 so the shutter gets
 * the sensor's 4:3 12 MP mode where there is one: the browser picks the
 * mode nearest the ideal, and from 1920 a 1080p mode is nearer than a 4K
 * one. The reader decodes a ≤1280 px copy and the shutter keeps ≤3072 px
 * (`lib/camera/detect-region.ts`).
 */
export const CAPTURE_STREAM_CONSTRAINTS = {
  video: {
    width: { ideal: 3840 },
    height: { ideal: 3840 },
    facingMode: { ideal: "environment" },
  },
} as const satisfies MediaStreamConstraints;

/** How often the live barcode reader looks at the frame (ms). */
const BARCODE_INTERVAL_MS = 250;

export type CaptureCameraProps = {
  /** The shutter, or a photo picked from the library: a JPEG data URL. */
  onCapture: (image: string) => void;
  /**
   * X05: a barcode read off the live picture, before the shutter. Omit to
   * run the camera without the reader (the back-label retake).
   */
  onBarcode?: (barcode: Barcode) => void;
  /** The code already read, shown as a chip on the picture. */
  barcode?: Barcode;
  /** What the shutter is for, for its accessible name. */
  shutterLabel?: string;
  /** Overlaid at the top of the picture, under the barcode chip. */
  overlay?: ReactNode;
  /**
   * On the picture's bottom edge, above the modes: an opaque card that
   * asks something (the menu's place card, ADD-31). Not on a no-feed page.
   */
  footer?: ReactNode;
  /**
   * Capture-Camera 01: the mode row (Label · Menu · Recipe) under the
   * picture, above the shoot row. A mode change remounts the camera; inside
   * a `CameraStreamPool` the stream, and the light, carry over.
   */
  modeRow?: ReactNode;
  /**
   * The shoot row's second slot, left of the shutter: `Type it` (a
   * `DockSlot`), or `Paste it` in recipe mode. The first is `Photos`.
   */
  leftAction?: ReactNode;
  /** The shoot row's last slot, right of the shutter: `Done`, or `Send`. */
  rightAction?: ReactNode;
  /** `Photos`, the shoot row's first slot. Off where nothing reads a photo. */
  library?: boolean;
  /**
   * `first-ask`'s `Not now`: on without the camera (the board's door is the
   * typed draft). Omitted, the first ask has only `Allow camera`.
   */
  onNotNow?: () => void;
  /**
   * A page that cannot use the camera at all (`menu-no-reading`,
   * `recipe-no-reading`): drawn in the viewfinder's place, with the dock
   * and a dimmed shutter, and the camera is never asked for.
   */
  unavailable?: Omit<NoFeedFrameProps, "role" | "slot">;
  /**
   * ADD-60: the pill over the picture when the read behind the shutter is
   * not set up ("Label reading isn’t set up"). The shutter still works.
   */
  readingOff?: string;
  /** CC-1: the shutter dims while a card over the camera asks something. */
  dimShutter?: boolean;
  /**
   * What the shutter photographs, for the glare hint ("tilt the bottle" or
   * "tilt the page").
   */
  subject?: "bottle" | "page";
  /**
   * H5-114: a page's own words where a failed camera leads with the photo
   * library. Add photo's `photo-denied` (RSH-12) reads "From photos" and
   * "Choose one from your photos." where a scan says "Use a photo".
   */
  libraryWords?: LibraryWords;
  className?: string;
};

export type LibraryWords = { word: string; body: string };

/**
 * A no-feed page in a caller's words: only a frame whose lead action opens
 * the library takes them; a retry or an ask keeps the board's own.
 */
export const withLibraryWords = (
  words: NoFeedWords,
  library: LibraryWords | undefined,
): NoFeedWords =>
  library === undefined || words.main.does !== "library"
    ? words
    : {
        ...words,
        body: library.body,
        main: { ...words.main, word: library.word },
      };

/**
 * **One camera** (X05): the live picture reads a barcode while you frame the
 * label, and the shutter photographs the label from the same stream — no
 * second camera, no step between them. Library on the left and torch on the
 * right of a bottom-centre shutter (design §2). It never dead-ends (N04): a
 * camera that refuses or never answers says so, with the library and "Try
 * again".
 */
export function CaptureCamera({
  onCapture,
  onBarcode,
  barcode,
  shutterLabel = "Take photo",
  overlay,
  footer,
  modeRow,
  leftAction,
  rightAction,
  dimShutter = false,
  subject = "bottle",
  library = true,
  onNotNow,
  unavailable,
  readingOff,
  libraryWords,
  className,
}: CaptureCameraProps) {
  // The first time, the app says what the camera is for before the
  // browser asks (`lib/camera/camera-permission.ts`).
  const consent = useCameraConsent();
  // VF-10: an earlier camera on this screen found there is none.
  const noCamera = useNoCamera();
  const off = unavailable !== undefined;
  const camera = useCameraStatus(undefined, consent.state !== "go" || off);
  const [helpOpen, setHelpOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [lightSlot, setLightSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setLightSlot(findLightSlot(rootRef.current));
  }, []);
  // FI1-3(d): a camera on a page (its Light in the header) runs its picture
  // down to the modes; one in a sheet keeps the 3:4 frame.
  const viewfinderRef = useRef<HTMLDivElement | null>(null);
  const fill = useViewfinderFill(rootRef, viewfinderRef, lightSlot !== null);
  const reduceMotion = useReducedMotion();
  const libraryRef = useRef<HTMLInputElement | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  // A back lens the person chose (iOS lists each one); `undefined`: the
  // browser's own back camera.
  const [lensId, setLensId] = useState<string | undefined>(undefined);

  // X05: a different code replaces the one in hand; the same code again is
  // not news.
  const heldText = barcode?.text;
  const handleDetect = useCallback(
    (code: Barcode) => {
      if (code.text === heldText) return;
      onBarcode?.(code);
    },
    [onBarcode, heldText],
  );

  const {
    videoRef,
    isSupported,
    failure,
    startScanning,
    stopScanning,
    toggleTorch,
    torchSupported,
    torchEnabled,
    captureFrame,
    sampleFrame,
    // Defaults: a scanner without these (a test's stand-in) has neither.
    zoomRange = null,
    zoom = null,
    setZoom,
    focusSupported = false,
    focusAt,
    lenses = [],
    activeDeviceId = null,
  } = useBarcodeScanner({
    onDetect: handleDetect,
    constraints: CAPTURE_STREAM_CONSTRAINTS,
    keepStream: true,
    region: "full",
    intervalMs: BARCODE_INTERVAL_MS,
    // Keep looking with a code in hand, past that code: a different one
    // replaces it.
    detect: onBarcode !== undefined,
    ignore: heldText,
    deviceId: lensId,
  });

  // H-83: only where a barcode is looked for and none is in hand; a caller's
  // own `overlay` (Search's scanner) says it in its place.
  const readerFailed = useReaderFailed();
  const noReader =
    readerFailed &&
    onBarcode !== undefined &&
    barcode === undefined &&
    overlay === undefined;

  const consented = consent.state === "go" || noCamera.reason !== null;
  useEffect(() => {
    if (!isSupported || !consented || off) return;
    void startScanning();
    return () => stopScanning();
  }, [isSupported, consented, off, startScanning, stopScanning]);

  const { onError, onStream, retry } = camera;
  const { report } = noCamera;
  const failedAs =
    camera.status.kind === "failed" ? camera.status.reason : undefined;
  useEffect(() => {
    if (isNoCamera(failedAs)) report(failedAs);
    else if (videoReady) report(null);
  }, [failedAs, videoReady, report]);
  useEffect(() => {
    if (failure !== null) onError(failure);
  }, [failure, onError]);

  const handleRetry = () => {
    retry();
    stopScanning();
    void startScanning();
  };

  // A blurred, dark or glaring shot is held with a hint before the read.
  const shutterCheck = useShutterCheck({ sampleFrame, onCapture });

  /** `auto`: taken by the auto-shutter, which nobody touched — no haptic. */
  const shoot = (auto = false) => {
    const image = captureFrame();
    if (image === null) return;
    if (!auto) feedback("medium");
    if (!reduceMotion) setFlash((n) => n + 1);
    shutterCheck.take(image);
  };

  const openLibrary = () => {
    feedback("press");
    libraryRef.current?.click();
  };
  const { setPicker } = noCamera;
  useEffect(() => {
    if (off || !library) return;
    setPicker(() => libraryRef.current?.click());
    return () => setPicker(null);
  }, [off, library, setPicker]);
  const handleLibraryPick = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    setLibraryError(null);
    try {
      onCapture(await libraryImageToDataUrl(file));
    } catch (cause) {
      setLibraryError(
        cause instanceof Error ? cause.message : "The photo could not be read.",
      );
    }
  };

  // The viewfinder's gestures: two fingers pinch the zoom, one finger's tap
  // focuses there (only where the camera can, see `track-controls.ts`).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const tapStart = useRef<{ x: number; y: number; moved: boolean } | null>(
    null,
  );
  const [ring, setRing] = useState<{
    x: number;
    y: number;
    key: number;
    shown: boolean;
  } | null>(null);
  const ringTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(ringTimer.current), []);

  const spread = () => {
    const [a, b] = Array.from(pointers.current.values());
    if (a === undefined || b === undefined) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    try {
      // Keeps a pinch's second finger ours when it leaves the picture.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Not an active pointer (a synthetic event): nothing to capture.
    }
    if (pointers.current.size === 1) {
      tapStart.current = { x: event.clientX, y: event.clientY, moved: false };
    } else if (pointers.current.size === 2 && zoomRange !== null) {
      tapStart.current = null;
      pinch.current = { distance: spread(), zoom: zoom ?? zoomRange.min };
    } else {
      tapStart.current = null;
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const start = tapStart.current;
    if (
      start !== null &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        gesture.slopPx
    ) {
      start.moved = true;
    }
    if (pinch.current !== null && zoomRange !== null) {
      setZoom(
        pinchZoom(
          pinch.current.zoom,
          pinch.current.distance,
          spread(),
          zoomRange,
        ),
      );
    }
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size < 2) pinch.current = null;
    const start = tapStart.current;
    tapStart.current = null;
    if (
      event.type !== "pointerup" ||
      start === null ||
      start.moved ||
      !focusSupported
    ) {
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const video = videoRef.current;
    const point = coverPointToFrame(x, y, box, {
      width: video?.videoWidth ?? 0,
      height: video?.videoHeight ?? 0,
    });
    feedback("tick");
    clearTimeout(ringTimer.current);
    setRing((last) => ({ x, y, key: (last?.key ?? 0) + 1, shown: true }));
    ringTimer.current = setTimeout(
      () =>
        setRing((last) => (last === null ? null : { ...last, shown: false })),
      focusRing.holdMs,
    );
    void focusAt(point.x, point.y);
  };

  const failed =
    camera.status.kind === "failed"
      ? camera.status
      : noCamera.reason !== null && !videoReady
        ? { reason: noCamera.reason }
        : null;
  const live = videoReady && failed === null;
  // Auto-shutter (Settings, off by default): with a barcode in hand, the
  // label is photographed once the picture is steady and fine — once per
  // code.
  const [autoShutterOn, setAutoShutterOn] = useState(false);
  useEffect(() => {
    setAutoShutterOn(readCapturePrefs().autoShutter === true);
  }, []);
  const [autoShotFor, setAutoShotFor] = useState<string | null>(null);
  const autoWaiting =
    autoShutterOn &&
    live &&
    onBarcode !== undefined &&
    heldText !== undefined &&
    autoShotFor !== heldText &&
    shutterCheck.held === null &&
    !dimShutter;
  useAutoShutter({
    active: autoWaiting,
    sampleFrame,
    onFire: () => {
      setAutoShotFor(heldText ?? null);
      shoot(true);
    },
  });

  // Torch hint: a dark picture on a camera with a light that is off.
  const tooDark = useLightMeter({
    sampleFrame,
    active: live && torchSupported && !torchEnabled,
  });
  const glassChip =
    "inline-flex h-7 items-center gap-1.5 rounded-full bg-glass px-3 t-cap font-semibold text-on-glass";

  // A no-feed page (Capture-Camera § Theme): the first ask, a camera that
  // failed, or a mode whose reading is not set up.
  const photoPage = libraryWords !== undefined;
  const asking = consent.state === "ask" && failed === null && !off;
  const words: NoFeedWords | null = off
    ? null
    : failed !== null
      ? withLibraryWords(failureWords(failed.reason), libraryWords)
      : asking
        ? firstAskWords(
            // VG-11: Add photo's camera reads nothing.
            photoPage ? "photo" : subject,
            onNotNow !== undefined,
          )
        : null;
  const act: Record<NoFeedAction, () => void> = {
    allow: () => consent.accept(),
    library: () => openLibrary(),
    retry: () => handleRetry(),
    help: () => setHelpOpen(true),
    skip: () => onNotNow?.(),
  };
  const shutterOff = !live || dimShutter || off;
  // F-202 (Cellars-Bottles `photo-denied`): a page with its own library
  // words is Add photo, whose board draws no shutter under "Camera is off"
  // and its own help steps. The scan cameras keep the dimmed shutter
  // (Capture-Camera `blocked`).
  const noShutter = photoPage && failed?.reason === "blocked";

  const light =
    torchSupported && failed === null && !off ? (
      <button
        type="button"
        aria-pressed={torchEnabled}
        onClick={() => {
          feedback("toggle");
          void toggleTorch();
        }}
        className={cn(
          "flex size-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100",
          torchEnabled && "bg-sel",
          tooDark && "outline-1 outline-act-ink motion-safe:animate-pulse",
        )}
      >
        <Flashlight
          aria-hidden
          className={cn("size-4", torchEnabled && "fill-current")}
        />
        <span className="t-micro">Light</span>
      </button>
    ) : null;

  return (
    // The camera is one dark place while it has a picture, and follows the
    // theme on a no-feed page (Capture-Camera § Theme): `CaptureScope`.
    <CaptureScope
      ref={rootRef}
      slot="capture-camera"
      className={cn("flex flex-col", className)}
    >
      <input
        ref={libraryRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleLibraryPick}
      />
      <div
        ref={viewfinderRef}
        data-slot="viewfinder"
        data-fill={fill === null ? undefined : ""}
        className={cn(
          "relative w-full overflow-hidden md:rounded-lg",
          fill === null && "aspect-[3/4] max-h-[64dvh]",
          // F-14: with no picture the footer card sits under the frame, in
          // the page's flow; the frame gives up its height so the shoot row
          // stays on a desktop screen (1280×800) without scrolling.
          fill === null &&
            footer !== undefined &&
            words !== null &&
            "max-h-[52dvh]",
          words === null && !off && "bg-raised",
        )}
        // The measured fill (`add/viewfinder-fill.ts`), known only at runtime.
        style={fill === null ? undefined : { height: fill }}
      >
        {!off && (
          <video
            ref={videoRef}
            onLoadedData={() => {
              setVideoReady(true);
              onStream();
              consent.seen();
            }}
            autoPlay
            playsInline
            muted
            aria-hidden
            className="absolute inset-0 size-full object-cover"
          />
        )}

        {unavailable !== undefined && (
          <div className="absolute inset-0 z-10">
            <NoFeedFrame {...unavailable} slot="reading-off" />
          </div>
        )}

        {words !== null && (
          <div className="absolute inset-0 z-10 bg-background">
            <NoFeedFrame
              role={asking ? "group" : "alert"}
              slot={asking ? "camera-explain" : "camera-failed"}
              glyph={words.glyph === "camera" ? <CameraGlyph /> : <CameraOff />}
              title={words.title}
              body={words.body}
              main={{
                word: words.main.word,
                look: words.main.look,
                onClick: act[words.main.does],
              }}
              second={
                words.second === undefined
                  ? undefined
                  : {
                      word: words.second.word,
                      onClick: act[words.second.does],
                    }
              }
            />
          </div>
        )}

        {!videoReady && words === null && !off && consent.state !== "ask" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <Spinner
              role="progressbar"
              aria-label="Starting the camera"
              className="size-6 text-ink-2"
            />
            <p className="t-cap text-ink-2">Starting the camera</p>
          </div>
        )}

        {live && (zoomRange !== null || focusSupported) && (
          // Pinch and tap on the picture itself; the zoom chips below and
          // the shutter are the keyboard's controls.
          <div
            data-slot="viewfinder-gestures"
            aria-hidden
            className="absolute inset-0 touch-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
          />
        )}

        {ring !== null && (
          <div
            key={ring.key}
            data-slot="focus-ring"
            aria-hidden
            className={cn(
              // Light ring on a dark outline, so it reads on a pale label too.
              "pointer-events-none absolute size-16 -translate-1/2 rounded-full border-2 border-on-glass ring-2 ring-glass",
              "fade-in-0 zoom-in-150 animate-in transition-opacity duration-(--ca-dur-medium) ease-standard motion-reduce:zoom-in-100",
              ring.shown ? "opacity-100" : "opacity-0",
            )}
            // The tap's position, known only at runtime.
            style={{ left: ring.x, top: ring.y }}
          />
        )}

        {live && (lenses.length > 0 || zoomRange !== null) && (
          // The lens and zoom chips share one row at the picture's foot.
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center gap-2 px-3 *:pointer-events-auto">
            {lenses.length > 0 && (
              <LensChips
                lenses={lenses}
                active={lensId ?? activeDeviceId}
                onPick={(lens) => {
                  feedback("toggle");
                  setLensId(lens.deviceId);
                }}
              />
            )}
            {zoomRange !== null && zoom !== null && (
              <ZoomChips
                range={zoomRange}
                zoom={zoom}
                onPick={(stop) => {
                  feedback("toggle");
                  setZoom(stop);
                }}
              />
            )}
          </div>
        )}

        {live && (
          <>
            {/* Where the label goes: four corner brackets. Decorative — the
                read takes the whole picture, and a barcode is found
                anywhere in it. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-[8%] inset-y-[5%]"
            >
              <span className="absolute top-0 left-0 size-7 rounded-tl-md border-on-glass border-t-[3px] border-l-[3px]" />
              <span className="absolute top-0 right-0 size-7 rounded-tr-md border-on-glass border-t-[3px] border-r-[3px]" />
              <span className="absolute bottom-0 left-0 size-7 rounded-bl-md border-on-glass border-b-[3px] border-l-[3px]" />
              <span className="absolute right-0 bottom-0 size-7 rounded-br-md border-on-glass border-r-[3px] border-b-[3px]" />
            </div>
            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-3">
              {readingOff !== undefined && (
                <p
                  role="status"
                  data-slot="reading-off-pill"
                  className={cn(glassChip, "self-center")}
                >
                  <ReadingOff aria-hidden className="size-4" />
                  {readingOff}
                </p>
              )}
              {/* FI1-3, W1-16: the reader looks without a pill (no board
                  draws "Looking for a barcode"); a code read says so. */}
              {barcode !== undefined && (
                <p role="status" className={glassChip}>
                  <Check aria-hidden className="size-4 text-act-on-glass" />
                  Barcode {printedBarcode(barcode)}
                </p>
              )}
              {noReader && (
                <p
                  role="alert"
                  data-slot="no-reader"
                  className="max-w-80 rounded-lg bg-glass px-3 py-2 font-semibold t-cap text-on-glass"
                >
                  Barcode scanning isn’t working right now. Take a photo of the
                  label or type it in.
                </p>
              )}
              {autoWaiting && (
                <p role="status" className={glassChip}>
                  <CameraGlyph aria-hidden className="size-4" />
                  Hold still for the photo
                </p>
              )}
              {tooDark && (
                <p role="status" className={glassChip}>
                  <Idea aria-hidden className="size-4" />
                  Too dark — try the light
                </p>
              )}
              {overlay}
            </div>
          </>
        )}

        {shutterCheck.held !== null && failed === null && (
          <ShutterCheckCard
            held={shutterCheck.held}
            torch={torchSupported}
            subject={subject}
            onRetake={shutterCheck.retake}
            onSendAnyway={shutterCheck.sendAnyway}
          />
        )}

        {flash > 0 && (
          <div
            key={flash}
            aria-hidden
            className="fade-out-0 pointer-events-none absolute inset-0 animate-out fill-mode-forwards bg-white duration-(--ca-dur-medium)"
          />
        )}

        {footer !== undefined && words === null && !off && (
          <div
            data-slot="viewfinder-footer"
            className="absolute inset-x-3 bottom-3 z-20"
          >
            {footer}
          </div>
        )}

        {light !== null && lightSlot === null && (
          // No header slot to sit in (a camera in a sheet): top right.
          <div className="absolute top-3 right-3 z-20 rounded-md bg-glass text-on-glass">
            {light}
          </div>
        )}

        {libraryError !== null && (
          <p
            role="alert"
            className="absolute inset-x-3 bottom-3 z-30 rounded-md bg-glass p-2 text-center t-cap text-on-glass"
          >
            {libraryError}
          </p>
        )}
      </div>

      {words !== null && barcode !== undefined && (
        // H-78: no picture to lay the chip on, so the code in hand and what
        // is known of it go under the frame.
        <div
          data-slot="barcode-held"
          className="flex flex-col items-center gap-1.5 px-3 pt-2 text-center"
        >
          <p role="status" className={glassChip}>
            <Check aria-hidden className="size-4 text-act-on-glass" />
            Barcode {printedBarcode(barcode)}
          </p>
          {overlay}
        </div>
      )}

      {footer !== undefined && words !== null && (
        // No picture to sit on: the card follows the page, under it.
        <div data-slot="viewfinder-footer" className="px-3 pt-2">
          {footer}
        </div>
      )}

      {modeRow !== undefined && (
        <div className="flex min-h-12 items-center justify-center px-2 pt-2">
          {modeRow}
        </div>
      )}

      {/* The shoot row (R8 §5): five fixed slots, Photos · Type it ·
          shutter · (empty) · Done, so nothing moves between states. Large
          text leaves no width for five, so there it is two rows: Photos and
          Type it over the shutter and Done (H-190). */}
      <div className="@container/shoot">
        <div
          data-slot="shoot-row"
          className="grid grid-cols-5 items-center justify-items-center px-2 pt-2 pb-4 @max-[20rem]/shoot:grid-cols-3"
        >
          <div className="flex size-16 items-center justify-center @max-[20rem]/shoot:max-w-full">
            {library && !off && (
              <DockSlot
                glyph={<PhotoLibrary />}
                word="Photos"
                label="Choose from your photos"
                onClick={openLibrary}
              />
            )}
          </div>
          <div className="flex min-h-16 items-center justify-center @max-[20rem]/shoot:col-start-3 @max-[20rem]/shoot:max-w-full">
            {leftAction}
          </div>
          {noShutter ? (
            <div
              data-slot="shutter-slot"
              className="size-[76px] @max-[20rem]/shoot:col-start-2"
            />
          ) : (
            <button
              type="button"
              aria-label={shutterLabel}
              aria-disabled={shutterOff || undefined}
              onClick={() => {
                if (!shutterOff) shoot();
              }}
              data-slot="shutter"
              data-off={shutterOff || undefined}
              className={cn(
                "flex size-[76px] items-center justify-center rounded-full outline-none @max-[20rem]/shoot:col-start-2 transition-transform duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 motion-reduce:active:scale-100",
                // D15: a dimmed shutter is a raised disc in an ink-3 ring,
                // never an opacity, and never the `disabled` attribute (RA-4).
                shutterOff
                  ? "border-[3px] border-ink-3"
                  : "border-4 border-ink active:scale-95",
              )}
            >
              <span
                className={cn(
                  "size-[60px] rounded-full",
                  shutterOff ? "bg-raised" : "bg-act",
                )}
              />
            </button>
          )}
          <div className="size-16 @max-[20rem]/shoot:hidden" />
          <div className="flex min-h-16 items-center justify-center @max-[20rem]/shoot:max-w-full">
            {rightAction}
          </div>
        </div>
      </div>

      {light !== null && lightSlot !== null && createPortal(light, lightSlot)}
      <CameraHelpSheet
        open={helpOpen}
        onOpenChange={setHelpOpen}
        {...(photoPage ? { steps: PHOTO_HELP_STEPS } : {})}
      />
    </CaptureScope>
  );
}

/**
 * The header's empty right slot (`CaptureHeader`), where `Light` sits: the
 * nearest one around the camera, never past a dialog (a camera in a sheet
 * keeps its light on the picture).
 */
function findLightSlot(from: HTMLElement | null): HTMLElement | null {
  let node = from?.parentElement ?? null;
  for (let depth = 0; node !== null && depth < 8; depth += 1) {
    if (node.getAttribute("role") === "dialog" || node === document.body) {
      return null;
    }
    const slot = node.querySelector<HTMLElement>(
      '[data-slot="capture-light-slot"]',
    );
    if (slot !== null) return slot;
    node = node.parentElement;
  }
  return null;
}

/**
 * The two zoom stops on the picture, iOS camera style: the minimum and 2×.
 * Labels are relative to the minimum, so the first always reads "1×"; the
 * stop nearest the current zoom shows the zoom itself mid-pinch.
 */
function ZoomChips({
  range,
  zoom,
  onPick,
}: {
  range: { min: number; max: number; step: number };
  zoom: number;
  onPick: (zoom: number) => void;
}) {
  const [wide, close] = zoomStops(range);
  if (close <= wide) return null;
  const active = zoom < (wide + close) / 2 ? 0 : 1;
  const stops = [wide, close];
  return (
    <fieldset
      data-slot="zoom-chips"
      aria-label="Zoom"
      className="m-0 flex items-center rounded-full border-0 bg-glass p-0"
    >
      {stops.map((stop, index) => {
        const pressed = index === active;
        const label = zoomLabel((pressed ? zoom : stop) / range.min);
        return (
          <button
            key={stop}
            type="button"
            aria-pressed={pressed}
            aria-label={`Zoom ${zoomLabel(stop / range.min)}`}
            onClick={() => onPick(stop)}
            className="group flex size-11 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
          >
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-full t-micro font-semibold tabular text-on-glass transition-transform duration-(--ca-dur-micro) ease-standard group-active:scale-97 motion-reduce:group-active:scale-100",
                pressed && "bg-sel text-ink",
              )}
            >
              {label}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

const LENS_NAME: Record<LensKind, { short: string; long: string }> = {
  "ultra-wide": { short: "Ultra", long: "Ultra wide lens" },
  wide: { short: "Wide", long: "Wide lens" },
  telephoto: { short: "Tele", long: "Telephoto lens" },
};

/**
 * The back lenses, where the browser lists them one by one (iOS). The
 * telephoto focuses well at arm's length, which suits a label.
 */
function LensChips({
  lenses,
  active,
  onPick,
}: {
  lenses: Lens[];
  active: string | null;
  onPick: (lens: Lens) => void;
}) {
  return (
    <fieldset
      data-slot="lens-chips"
      aria-label="Lens"
      className="m-0 flex items-center rounded-full border-0 bg-glass p-0"
    >
      {lenses.map((lens) => {
        const pressed = lens.deviceId === active;
        return (
          <button
            key={lens.deviceId}
            type="button"
            aria-pressed={pressed}
            aria-label={LENS_NAME[lens.kind].long}
            onClick={() => {
              if (!pressed) onPick(lens);
            }}
            className="group flex h-11 min-w-11 items-center justify-center rounded-full px-0.5 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
          >
            <span
              className={cn(
                "flex h-8 items-center justify-center rounded-full px-2 t-micro font-semibold text-on-glass transition-transform duration-(--ca-dur-micro) ease-standard group-active:scale-97 motion-reduce:group-active:scale-100",
                pressed && "bg-sel text-ink",
              )}
            >
              {LENS_NAME[lens.kind].short}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}
