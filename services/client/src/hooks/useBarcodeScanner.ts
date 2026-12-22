import {
  type BarcodeFormat,
  prepareZXingModule,
  BarcodeDetector as WasmBarcodeDetector,
} from "barcode-detector/ponyfill";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Barcode, BarcodeType } from "@/constants";
import { pickBarcode } from "@/lib/camera/barcode-pick";
import { CAPTURE_MAX_SIDE, detectRect } from "@/lib/camera/detect-region";
import { fitWithin } from "@/lib/camera/library-image";
import { createStreamGate, stopStream } from "@/lib/camera/stream-gate";
import { useCameraStreamPool } from "@/lib/camera/stream-pool-context";
import {
  backLenses,
  CONTINUOUS_FOCUS,
  clampZoom,
  focusAtConstraints,
  type ImageCaptureConstraintSet,
  type Lens,
  readTrackControls,
  startZoom,
  type TrackControls,
  withDevice,
  type ZoomRange,
} from "@/lib/camera/track-controls";
import { focusRing } from "@/lib/motion";

// Self-hosted zxing-wasm reader, served same-origin so it works under the
// app's strict CSP (connect-src 'self') and offline (PWA). The file is copied
// from the installed zxing-wasm (dist/reader/zxing_reader.wasm), and must be
// the version barcode-detector loads: another one does not link, and nothing
// is read on an iPhone or in Firefox (V3-9; the test compares the bytes). The
// version is in the name so the service worker, which keeps a .wasm for a
// year, fetches the new one. Refresh it with the NOTICE and licence texts
// beside it (zxing-wasm MIT, zxing-cpp Apache-2.0).
export const WASM_URL = "/zxing/zxing_reader-3.1.8.wasm";

// Minimal shape shared by both the native `window.BarcodeDetector` and the
// `barcode-detector/ponyfill` WASM implementation. Their interfaces are
// identical (`new Detector({ formats })`, `detect(image)`), which lets a single
// detection loop drive both code paths.
interface BarcodeDetectorLike {
  detect(image: ImageBitmapSource): Promise<
    Array<{
      rawValue: string;
      format: string;
      boundingBox?: DOMRectReadOnly;
    }>
  >;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats?: string[] }): BarcodeDetectorLike;
      getSupportedFormats(): Promise<string[]>;
    };
  }
}

/**
 * Start a video playing. An `AbortError` is the browser saying a newer load
 * (a new `srcObject`, a stop) interrupted this play: expected, so it settles
 * quietly. Any other refusal is passed to `onError` (F-5): `play()` used to be
 * voided, and its rejection went unhandled.
 */
export const playVideo = (
  video: Pick<HTMLVideoElement, "play">,
  onError: (err: unknown) => void,
): Promise<void> =>
  video.play().catch((err: unknown) => {
    if (err instanceof Error && err.name === "AbortError") return;
    onError(err);
  });

/** The pool's key for a request: its constraints, serialised. */
const poolKey = (constraints: MediaStreamConstraints): string =>
  JSON.stringify(constraints);

const SUPPORTED_FORMATS: BarcodeFormat[] = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
];

// Map native/ponyfill format names to our BarcodeType enum
const formatMap: Record<string, BarcodeType> = {
  ean_13: BarcodeType.EAN_13,
  ean_8: BarcodeType.EAN_8,
  upc_a: BarcodeType.UPC_A,
  upc_e: BarcodeType.UPC_E,
};

// --- the WASM reader, and whether it could be loaded ------------------------

let readerFailed = false;
const readerListeners = new Set<() => void>();
const setReaderFailed = (failed: boolean) => {
  if (readerFailed === failed) return;
  readerFailed = failed;
  for (const listener of readerListeners) listener();
};
const subscribeReader = (listener: () => void) => {
  readerListeners.add(listener);
  return () => {
    readerListeners.delete(listener);
  };
};

/** The barcode reader could not be loaded, so nothing can be scanned. */
export const useReaderFailed = (): boolean =>
  useSyncExternalStore(
    subscribeReader,
    () => readerFailed,
    () => false,
  );

/** Thrown by a read when the reader itself could not be loaded. */
export class ReaderUnavailableError extends Error {}

/**
 * The WASM detector, which loads its reader on the first read. A load that
 * fails is logged once and told to `useReaderFailed`; the next detector (a
 * camera opened again) tries afresh, since it may only have been offline.
 */
export const wasmDetector = (
  load: () => Promise<unknown>,
  detector: BarcodeDetectorLike,
): BarcodeDetectorLike => {
  let loading: Promise<void> | undefined;
  return {
    detect: async (image) => {
      loading ??= load().then(
        () => setReaderFailed(false),
        (error: unknown) => {
          console.error("The barcode reader could not be loaded:", error);
          setReaderFailed(true);
          throw new ReaderUnavailableError("The barcode reader is unavailable");
        },
      );
      await loading;
      return detector.detect(image);
    },
  };
};

/**
 * Native `BarcodeDetector` first (fast, OS-accelerated, zero-download on
 * Chrome/Edge/Android), the WASM ponyfill as a universal fallback (iOS
 * Safari, Firefox).
 */
const makeDetector = async (): Promise<{
  detector: BarcodeDetectorLike;
  native: boolean;
}> => {
  if ("BarcodeDetector" in window && window.BarcodeDetector) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const formats = SUPPORTED_FORMATS.filter((format) =>
        supported.includes(format),
      );
      if (formats.length > 0) {
        return {
          detector: new window.BarcodeDetector({ formats }),
          native: true,
        };
      }
    } catch {
      // Fall through to the WASM reader.
    }
  }
  // Point the ponyfill at the self-hosted reader. The ~1MB WASM binary is not
  // fetched until the first detect() call, so native users never download it.
  const overrides = {
    locateFile: (path: string, prefix: string) =>
      path.endsWith(".wasm") ? WASM_URL : prefix + path,
  };
  prepareZXingModule({ overrides, fireImmediately: false });
  return {
    detector: wasmDetector(
      () => prepareZXingModule({ overrides, fireImmediately: true }),
      new WasmBarcodeDetector({ formats: SUPPORTED_FORMATS }),
    ),
    native: false,
  };
};

/** The longest side a still is read at: under iOS's canvas limit. */
const STILL_MAX_SIDE = 4096;

/** Turns tried on a still: people photograph a bottle on its side. */
const STILL_TURNS = [0, 90, 45, 135] as const;

const decodePicture = async (
  picture: Blob | string,
): Promise<ImageBitmap | HTMLImageElement> => {
  if (typeof picture !== "string") return createImageBitmap(picture);
  const image = new Image();
  image.src = picture;
  await image.decode();
  return image;
};

/**
 * The barcode in a still picture (V3-9): a picked file at its own size, or a
 * captured frame's data URL. `null` when it was read and holds none; rejects
 * when the picture or the reader could not be used, which is not the same.
 */
export const readBarcodeInPicture = async (
  picture: Blob | string,
): Promise<Barcode | null> => {
  const image = await decodePicture(picture);
  const { width: w, height: h } = fitWithin(
    image.width,
    image.height,
    STILL_MAX_SIDE,
  );
  const { detector } = await makeDetector();
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("The picture could not be read.");
  for (const turn of STILL_TURNS) {
    const angle = (turn * Math.PI) / 180;
    const [sin, cos] = [Math.sin(angle), Math.abs(Math.cos(angle))];
    const box = fitWithin(
      Math.round(w * cos + h * sin),
      Math.round(w * sin + h * cos),
      STILL_MAX_SIDE,
    );
    // Setting the size clears the canvas and its transform.
    canvas.width = box.width;
    canvas.height = box.height;
    context.fillStyle = "white";
    context.fillRect(0, 0, box.width, box.height);
    const scale = box.width / Math.max(1, w * cos + h * sin);
    context.translate(box.width / 2, box.height / 2);
    context.rotate(angle);
    context.scale(scale, scale);
    context.drawImage(image, -w / 2, -h / 2, w, h);
    const found = pickBarcode(
      await detector.detect(canvas),
      box.width,
      box.height,
    );
    if (found !== undefined) {
      return { text: found.rawValue, type: formatMap[found.format] };
    }
  }
  return null;
};

interface UseBarcodeScannerOptions {
  onDetect: (barcode: Barcode) => void;
  constraints?: MediaStreamConstraints;
  /**
   * X05's one camera: a read pauses detection but keeps the stream, so the
   * same viewfinder goes on to photograph the label. The default (`false`)
   * is the scanner's old behaviour — the stream stops on the first read.
   */
  keepStream?: boolean;
  /**
   * Where to look: the old centre band (`"band"`, the barcode step and
   * search, which draw a frame there), or the whole picture (`"full"`, the
   * capture camera, where the barcode is wherever the bottle's back is).
   */
  region?: "band" | "full";
  /**
   * Run detection at most this often. A full 1080p frame through the WASM
   * reader every animation frame is wasted battery on a phone; the capture
   * camera asks every ~250 ms. `0` (the default): every frame, as before.
   */
  intervalMs?: number;
  /** `false`: the stream runs but nothing is decoded (no barcode wanted). */
  detect?: boolean;
  /**
   * A code to pass over without reporting or pausing: the one already in
   * hand, so the reader goes on looking for a different one (X05: a new
   * code replaces the old). A change of it resumes a paused reader.
   */
  ignore?: string;
  /**
   * One camera by id (a back lens the person chose) instead of the
   * constraints' facing. A change restarts the stream on that camera.
   */
  deviceId?: string;
}

interface UseBarcodeScannerReturn {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isSupported: boolean;
  isStreaming: boolean;
  error: string | null;
  /** The `getUserMedia` failure itself (its `name` says why) — N04. */
  failure: unknown;
  startScanning: () => Promise<void>;
  stopScanning: () => void;
  toggleTorch: () => Promise<void>;
  torchSupported: boolean;
  torchEnabled: boolean;
  usingNativeAPI: boolean;
  /**
   * The current frame as a JPEG data URL, at the stream's size up to
   * `CAPTURE_MAX_SIDE` — the capture camera's shutter. `null` before the video has a frame.
   */
  captureFrame: () => string | null;
  /**
   * The current frame's pixels, scaled to fit `maxSide` — for a cheap look
   * at it (`lib/camera/frame-quality.ts`). `null` before the video has a
   * frame.
   */
  sampleFrame: (maxSide: number) => ImageData | null;
  /** After a `keepStream` read: look for a barcode again. */
  resumeDetection: () => void;
  /** The camera's zoom range, `null` where the page can't zoom it. */
  zoomRange: ZoomRange | null;
  /** The zoom asked for last (the camera follows a moment later). */
  zoom: number | null;
  /** Ask for a zoom; clamped to the range, coalesced while one applies. */
  setZoom: (zoom: number) => void;
  /** Whether a tap can focus: Chrome on Android, not iOS WebKit. */
  focusSupported: boolean;
  /**
   * Focus at a point of the frame (0–1), then back to continuous after
   * `focusRing.holdMs`. `false` where the camera can't.
   */
  focusAt: (x: number, y: number) => Promise<boolean>;
  /** The back lenses to choose between (iOS), empty where there's no choice. */
  lenses: Lens[];
  /** The camera the stream is on, by id. */
  activeDeviceId: string | null;
}

export const useBarcodeScanner = ({
  onDetect,
  constraints = {
    video: {
      width: 1920,
      height: 1080,
      facingMode: "environment",
    },
  },
  keepStream = false,
  region = "band",
  intervalMs = 0,
  detect = true,
  ignore,
  deviceId,
}: UseBarcodeScannerOptions): UseBarcodeScannerReturn => {
  // State
  const [isReady, setIsReady] = useState(false);
  const [usingNativeAPI, setUsingNativeAPI] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [controls, setControls] = useState<TrackControls>({
    torch: false,
    zoom: null,
    focus: null,
  });
  const [zoom, setZoomState] = useState<number | null>(null);
  const [lenses, setLenses] = useState<Lens[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);

  // Refs
  const isInitializedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const animationFrameRef = useRef<number | undefined>(undefined);
  const canvasRef = useRef<HTMLCanvasElement | undefined>(undefined);
  const detectBarcodesRef = useRef<(() => void) | undefined>(undefined);
  const detectTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // A `keepStream` read pauses the loop without stopping the stream.
  const pausedRef = useRef(false);
  // Read when the stream starts, which is not a render.
  const detectRef = useRef(detect);
  detectRef.current = detect;
  // Read inside the loop, which is not a render.
  const ignoreRef = useRef(ignore);
  ignoreRef.current = ignore;
  // Inside a `CameraStreamPool` (Add's modes), a stopped stream is parked
  // for the next camera rather than stopped, torch state and all.
  const pool = useCameraStreamPool();
  const poolRef = useRef(pool);
  poolRef.current = pool;
  const torchEnabledRef = useRef(false);
  torchEnabledRef.current = torchEnabled;
  // Which getUserMedia request is still wanted: a stream that answers after
  // Try again or Skip is stopped instead of adopted (`stream-gate.ts`).
  const gateRef = useRef(createStreamGate());
  // Zoom while pinching: the latest wanted value, applied one at a time.
  const zoomWantedRef = useRef<number | null>(null);
  const zoomApplyingRef = useRef(false);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // Select the detector once on mount.
  useEffect(() => {
    let cancelled = false;

    const setup = async () => {
      const { detector, native } = await makeDetector();
      if (cancelled) return;
      detectorRef.current = detector;
      setUsingNativeAPI(native);

      canvasRef.current = document.createElement("canvas");
      setIsReady(true);
    };

    void setup();

    return () => {
      cancelled = true;
    };
  }, []);

  // Stop scanning function
  const stopScanning = useCallback(() => {
    // Voids a request still pending, so its stream is stopped on arrival.
    gateRef.current.cancel();

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    clearTimeout(detectTimerRef.current);
    clearTimeout(focusTimerRef.current);
    zoomWantedRef.current = null;

    if (streamRef.current) {
      if (poolRef.current !== null) {
        poolRef.current.park({
          stream: streamRef.current,
          torch: torchEnabledRef.current,
          key: poolKeyRef.current,
        });
      } else {
        stopStream(streamRef.current);
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setIsStreaming(false);
    setTorchEnabled(false);
    setControls({ torch: false, zoom: null, focus: null });
    setZoomState(null);
    isInitializedRef.current = false; // Reset initialization state when stopping
  }, []);

  /** The next pass: the next frame, or after `intervalMs` when throttled. */
  const scheduleNext = useCallback(() => {
    const next = () => {
      animationFrameRef.current = requestAnimationFrame(() =>
        detectBarcodesRef.current?.(),
      );
    };
    if (intervalMs > 0) {
      detectTimerRef.current = setTimeout(next, intervalMs);
    } else {
      next();
    }
  }, [intervalMs]);

  // Barcode detection loop (drives both native and WASM detectors)
  const detectBarcodes = useCallback(async () => {
    if (!videoRef.current || !detectorRef.current || !canvasRef.current) {
      return;
    }
    if (pausedRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");

    if (!ctx || video.readyState !== 4) {
      animationFrameRef.current = requestAnimationFrame(() =>
        detectBarcodesRef.current?.(),
      );
      return;
    }

    // The band (or, for the capture camera, the whole frame), drawn
    // straight from the video at the reader's size into the one reused
    // canvas: the stream may be 4K for the shutter, the reader needs ~1280.
    const rect = detectRect(video.videoWidth, video.videoHeight, region);
    if (canvas.width !== rect.dw) canvas.width = rect.dw;
    if (canvas.height !== rect.dh) canvas.height = rect.dh;
    ctx.drawImage(
      video,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      0,
      0,
      rect.dw,
      rect.dh,
    );

    try {
      const barcodes = await detectorRef.current.detect(canvas);

      // Several codes in the frame: the one nearest the centre, where the
      // person is pointing. The code already in hand is not a read: keep
      // looking past it.
      const detectedBarcode = pickBarcode(
        barcodes,
        canvas.width,
        canvas.height,
        ignoreRef.current,
      );
      if (detectedBarcode !== undefined) {
        const barcodeType = formatMap[detectedBarcode.format];

        // Stopped (or paused) while this frame was being decoded: the read
        // belongs to nobody now.
        if (pausedRef.current) return;

        onDetect({
          text: detectedBarcode.rawValue,
          type: barcodeType,
        });

        if (keepStream) {
          // X05: the viewfinder stays live for the label photo.
          pausedRef.current = true;
        } else {
          // Stop scanning after successful detection
          stopScanning();
        }
        return;
      }
    } catch (err) {
      // With no reader there is nothing to go on looking with (it is said by
      // `useReaderFailed`); one frame's failure is passed over.
      if (err instanceof ReaderUnavailableError) return;
    }

    // Continue scanning
    scheduleNext();
  }, [onDetect, stopScanning, keepStream, region, scheduleNext]);

  // Update the ref with the latest detectBarcodes function
  detectBarcodesRef.current = () => void detectBarcodes();

  // Memoize constraints to prevent re-initialization
  const stableConstraints = useMemo(
    () => withDevice(constraints, deviceId),
    [constraints, deviceId],
  );
  // What the running stream was asked for: a parked stream is taken only by
  // a camera asking for the same (another lens is another stream).
  const poolKeyRef = useRef("");

  // Start scanning function
  const startScanning = useCallback(async () => {
    if (!detectorRef.current || isInitializedRef.current) return; // Wait for detector and prevent double init

    const gate = gateRef.current;
    const ticket = gate.begin();
    const fail = (err: unknown) => {
      // A refusal for a request nobody wants any more says nothing now.
      if (!gate.isCurrent(ticket)) return;
      setError(err instanceof Error ? err.message : "Failed to start camera");
      setFailure(err ?? new Error("Failed to start camera"));
      setIsStreaming(false);
      isInitializedRef.current = false; // Reset initialization state on error
    };
    try {
      setError(null);
      setFailure(null);
      isInitializedRef.current = true;

      // The stream the last camera parked (a mode switch), else a new one.
      const parked = poolRef.current?.take(poolKey(stableConstraints)) ?? null;
      const stream =
        parked?.stream ??
        (await navigator.mediaDevices.getUserMedia(stableConstraints));
      // Stopped (Skip, unmount) or superseded (Try again) while the camera
      // was being asked: this stream is nobody's, so it is stopped here.
      if (!gate.adopt(ticket, stream)) return;
      streamRef.current = stream;
      poolKeyRef.current = poolKey(stableConstraints);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await new Promise<void>((resolve) => {
          if (videoRef.current) {
            const video = videoRef.current;
            video.onloadedmetadata = () => {
              void playVideo(video, fail);
              resolve();
            };
          } else {
            resolve();
          }
        });

        // Stopped while the video was loading: `stopScanning` has already
        // stopped this stream's tracks; do not start detecting on it.
        if (!gate.isCurrent(ticket)) return;

        setIsStreaming(true);

        // What the camera lets the page steer: torch, zoom, tap to focus.
        const videoTrack = stream.getVideoTracks()[0];
        const found = readTrackControls(
          videoTrack,
          navigator.mediaDevices.getSupportedConstraints?.() as
            Record<string, boolean | undefined> | undefined,
        );
        setControls(found);
        setTorchSupported(found.torch);
        // A parked stream keeps its light: say so on the control.
        setTorchEnabled(parked?.torch === true && found.torch);
        setActiveDeviceId(videoTrack.getSettings?.().deviceId ?? null);
        // Labels are filled in now the camera is allowed.
        navigator.mediaDevices
          .enumerateDevices?.()
          .then((devices) => {
            if (gate.isCurrent(ticket)) setLenses(backLenses(devices));
          })
          .catch(() => {});
        // A lens the person chose starts where it is; the default camera
        // starts a little zoomed in.
        if (found.zoom !== null && deviceId === undefined) {
          // Start a little zoomed in, so a label is framed from far enough
          // back for the lens to focus (`startZoom`).
          const first = startZoom(found.zoom);
          setZoomState(first);
          if (first !== found.zoom.min) {
            videoTrack
              .applyConstraints({
                advanced: [{ zoom: first } as ImageCaptureConstraintSet],
              })
              .catch(() => setZoomState(found.zoom?.min ?? null));
          }
        } else if (found.zoom !== null) {
          setZoomState(found.zoom.min);
        }

        // Start barcode detection
        pausedRef.current = !detectRef.current;
        detectBarcodesRef.current?.();
      }
    } catch (err) {
      fail(err);
    }
  }, [stableConstraints, deviceId]);

  // Toggle torch function (handled via MediaStream track constraints for both
  // detector backends, since this hook now owns getUserMedia in all cases)
  const toggleTorch = useCallback(async () => {
    if (!streamRef.current || !torchSupported) return;

    try {
      const videoTrack = streamRef.current.getVideoTracks()[0];
      const newTorchState = !torchEnabled;

      await videoTrack.applyConstraints({
        advanced: [{ torch: newTorchState } as ImageCaptureConstraintSet],
      });

      setTorchEnabled(newTorchState);
    } catch (err) {
      console.warn("Failed to toggle torch:", err);
    }
  }, [torchSupported, torchEnabled]);

  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (video === null || video.videoWidth === 0) return null;
    const size = fitWithin(
      video.videoWidth,
      video.videoHeight,
      CAPTURE_MAX_SIDE,
    );
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) return null;
    ctx.drawImage(video, 0, 0, size.width, size.height);
    const image = canvas.toDataURL("image/jpeg", 0.92);
    // Let go of the backing store now rather than at the next GC: on a
    // phone a 12 MP canvas is ~48 MB.
    canvas.width = 0;
    canvas.height = 0;
    return image;
  }, []);

  // One small canvas, reused: a sample is read back every time.
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleFrame = useCallback((maxSide: number): ImageData | null => {
    const video = videoRef.current;
    if (video === null || video.videoWidth === 0) return null;
    const size = fitWithin(video.videoWidth, video.videoHeight, maxSide);
    const canvas = sampleCanvasRef.current ?? document.createElement("canvas");
    sampleCanvasRef.current = canvas;
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx === null) return null;
    ctx.drawImage(video, 0, 0, size.width, size.height);
    try {
      return ctx.getImageData(0, 0, size.width, size.height);
    } catch {
      return null;
    }
  }, []);
  const zoomRange = controls.zoom;
  const setZoom = useCallback(
    (wanted: number) => {
      if (zoomRange === null || streamRef.current === null) return;
      const value = clampZoom(wanted, zoomRange);
      setZoomState(value);
      zoomWantedRef.current = value;
      if (zoomApplyingRef.current) return;
      zoomApplyingRef.current = true;
      // A pinch asks many times a second; each applyConstraints waits for
      // the last, and only the newest value is sent.
      const pump = async () => {
        while (zoomWantedRef.current !== null) {
          const next = zoomWantedRef.current;
          zoomWantedRef.current = null;
          const track = streamRef.current?.getVideoTracks()[0];
          if (track === undefined) break;
          try {
            await track.applyConstraints({
              advanced: [{ zoom: next } as ImageCaptureConstraintSet],
            });
          } catch {
            // The camera refused this zoom; the next ask may land.
          }
        }
        zoomApplyingRef.current = false;
      };
      void pump();
    },
    [zoomRange],
  );

  const focusMode = controls.focus;
  const focusAt = useCallback(
    async (x: number, y: number): Promise<boolean> => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (focusMode === null || track === undefined) return false;
      clearTimeout(focusTimerRef.current);
      try {
        await track.applyConstraints({
          advanced: [focusAtConstraints(focusMode, x, y)],
        });
      } catch {
        return false;
      }
      focusTimerRef.current = setTimeout(() => {
        track
          .applyConstraints({ advanced: [CONTINUOUS_FOCUS] })
          .catch(() => {});
      }, focusRing.holdMs);
      return true;
    },
    [focusMode],
  );

  const resumeDetection = useCallback(() => {
    if (!pausedRef.current || streamRef.current === null) return;
    pausedRef.current = false;
    detectBarcodesRef.current?.();
  }, []);

  // `detect` switched on a running stream (a barcode cleared, a mode
  // changed), or the code in hand changed (`ignore`, after a read paused the
  // loop): look again. Switched off: stop looking, keep the picture.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ignore` is read through its ref; a change of it is what resumes the reader.
  useEffect(() => {
    if (detect) resumeDetection();
    else pausedRef.current = true;
  }, [detect, ignore, resumeDetection]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopScanning();
    };
  }, [stopScanning]);

  return {
    videoRef,
    isSupported: isReady,
    isStreaming,
    error,
    failure,
    startScanning,
    stopScanning,
    toggleTorch,
    torchSupported,
    torchEnabled,
    usingNativeAPI,
    captureFrame,
    sampleFrame,
    resumeDetection,
    zoomRange,
    zoom,
    setZoom,
    focusSupported: focusMode !== null,
    focusAt,
    lenses,
    activeDeviceId,
  };
};
