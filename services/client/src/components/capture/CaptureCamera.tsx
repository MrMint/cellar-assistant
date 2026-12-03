"use client";

import { useReducedMotion } from "motion/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { IconButton } from "@/components/app/IconButton";
import {
  Barcode as BarcodeGlyph,
  Camera as CameraGlyph,
  Check,
  Idea,
  PhotoLibrary,
} from "@/components/app/icons";
import { BackgroundPill } from "@/components/drafts/background/BackgroundPill";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Barcode } from "@/constants";
import { useAutoShutter } from "@/hooks/useAutoShutter";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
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
   * Capture-Camera 01: the mode row (Bottle · Menu · Recipe) under the
   * picture. "Light" sits at its end when the camera has a torch. A mode
   * change remounts the camera; inside a `CameraStreamPool` the stream, and
   * the light, carry over.
   */
  modeRow?: ReactNode;
  /** Left of the shutter: "Type it" (the typed entry). */
  leftAction?: ReactNode;
  /** Right of the shutter, in place of the library: the tray's "Done". */
  rightAction?: ReactNode;
  /** CC-1: the shutter dims while a card over the camera asks something. */
  dimShutter?: boolean;
  /**
   * What the shutter photographs, for the glare hint ("tilt the bottle" or
   * "tilt the page").
   */
  subject?: "bottle" | "page";
  /** Mount K2's background-work pill in the viewfinder (L50). */
  showBackground?: boolean;
  className?: string;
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
  modeRow,
  leftAction,
  rightAction,
  dimShutter = false,
  subject = "bottle",
  showBackground = false,
  className,
}: CaptureCameraProps) {
  // The first time, the app says what the camera is for before the
  // browser asks (`lib/camera/camera-permission.ts`).
  const consent = useCameraConsent();
  const camera = useCameraStatus(undefined, consent.state !== "go");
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

  const consented = consent.state === "go";
  useEffect(() => {
    if (!isSupported || !consented) return;
    void startScanning();
    return () => stopScanning();
  }, [isSupported, consented, startScanning, stopScanning]);

  const { onError, onStream, retry } = camera;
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

  const failed = camera.status.kind === "failed" ? camera.status : null;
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

  return (
    // The camera is one dark place in both themes (LIGHT-capture ruling 1):
    // `.keep-dark` puts the dark tokens on everything inside it.
    <div
      data-slot="capture-camera"
      className={cn(
        "keep-dark flex flex-col bg-background text-ink",
        className,
      )}
    >
      <input
        ref={libraryRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleLibraryPick}
      />
      <div
        data-slot="viewfinder"
        className="relative aspect-[3/4] max-h-[64dvh] w-full overflow-hidden bg-raised md:rounded-lg"
      >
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

        {consent.state === "ask" && failed === null && (
          <div
            data-slot="camera-explain"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-raised p-6 text-center"
          >
            <CameraGlyph aria-hidden className="size-8 text-ink-2" />
            <div className="flex flex-col gap-2">
              <p className="t-head text-ink">
                The camera reads labels, barcodes and menus
              </p>
              <p className="t-body text-ink-2">
                No photo leaves your phone until you press the shutter. Your
                browser asks for the camera next.
              </p>
            </div>
            <div className="flex flex-row flex-wrap justify-center gap-2">
              <Button
                onClick={() => {
                  feedback("primary");
                  consent.accept();
                }}
              >
                Turn on the camera
              </Button>
              <Button variant="outline" onClick={openLibrary}>
                <PhotoLibrary aria-hidden />
                Choose a photo
              </Button>
            </div>
          </div>
        )}

        {!videoReady && failed === null && consent.state !== "ask" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <Spinner
              role="progressbar"
              aria-label="Starting the camera"
              className="size-8 text-ink-2"
            />
            <p className="t-cap text-ink-2">Starting the camera</p>
          </div>
        )}

        {failed !== null && (
          <div
            role="alert"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-raised p-6 text-center"
          >
            <p className="t-head text-ink">{failed.message}</p>
            {libraryError !== null && (
              <p className="t-cap text-danger">{libraryError}</p>
            )}
            <div className="flex flex-row flex-wrap justify-center gap-2">
              <Button onClick={openLibrary}>
                <PhotoLibrary aria-hidden />
                Choose a photo
              </Button>
              <Button variant="outline" onClick={handleRetry}>
                Try again
              </Button>
            </div>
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
              {(onBarcode !== undefined || barcode !== undefined) && (
                <p role="status" className={glassChip}>
                  {barcode === undefined ? (
                    <>
                      <BarcodeGlyph aria-hidden className="size-4" />
                      Looking for a barcode
                    </>
                  ) : (
                    <>
                      <Check aria-hidden className="size-4 text-act-on-glass" />
                      Barcode {barcode.text}
                    </>
                  )}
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

        {showBackground && (
          <div className="absolute top-3 right-3 z-20">
            <BackgroundPill />
          </div>
        )}

        {flash > 0 && (
          <div
            key={flash}
            aria-hidden
            className="fade-out-0 pointer-events-none absolute inset-0 animate-out fill-mode-forwards bg-white duration-(--ca-dur-medium)"
          />
        )}

        {libraryError !== null && failed === null && (
          <p
            role="alert"
            className="absolute inset-x-3 bottom-3 rounded-md bg-glass p-2 text-center t-cap text-on-glass"
          >
            {libraryError}
          </p>
        )}
      </div>

      {(modeRow !== undefined || (torchSupported && failed === null)) && (
        <div className="flex min-h-14 items-center gap-2 px-2 pt-2">
          <div className="min-w-0 flex-1">{modeRow}</div>
          {torchSupported && failed === null && (
            <button
              type="button"
              aria-pressed={torchEnabled}
              onClick={() => {
                feedback("toggle");
                toggleTorch();
              }}
              className={cn(
                "flex h-11 min-w-14 shrink-0 flex-col items-center justify-center rounded-lg border border-edge px-2 text-ink-2 outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100",
                torchEnabled && "border-edge-2 bg-sel text-ink",
                tooDark && "border-act-ink text-ink motion-safe:animate-pulse",
              )}
            >
              <Idea
                aria-hidden
                className={cn("size-4", torchEnabled && "fill-current")}
              />
              <span className="t-micro">Light</span>
            </button>
          )}
        </div>
      )}

      {/* "Type it" stays live in every camera state (Capture-Camera). */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pt-3 pb-4">
        <div className="flex justify-start">{leftAction}</div>
        {failed !== null ? (
          <div className="size-[76px]" />
        ) : (
          <button
            type="button"
            aria-label={shutterLabel}
            onClick={() => shoot()}
            disabled={!live}
            data-slot="shutter"
            className={cn(
              "flex size-[76px] items-center justify-center rounded-full border-4 border-ink outline-none transition-[transform,opacity] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-95 disabled:opacity-40 motion-reduce:active:scale-100",
              dimShutter && "opacity-40",
            )}
          >
            <span className="size-[60px] rounded-full bg-act" />
          </button>
        )}
        <div className="flex justify-end">
          {rightAction}
          {rightAction === undefined && failed === null && (
            <IconButton
              aria-label="Choose a photo"
              onClick={openLibrary}
              variant="ghost"
              className="text-ink"
            >
              <PhotoLibrary />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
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
            className="group flex size-11 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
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
            className="group flex h-11 min-w-11 items-center justify-center rounded-full px-0.5 outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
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
