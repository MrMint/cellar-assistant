/**
 * What a live camera track lets the page steer, read once from
 * `getCapabilities()` after the stream starts, and the constraint sets that
 * steer it.
 *
 * - **Zoom** is exposed by Chrome on Android and by WebKit on recent iOS. It
 *   is the camera's own zoom, so the frames themselves are zoomed: the
 *   shutter's `drawImage` of the video already carries it.
 * - **Tap to focus** needs `pointsOfInterest` and a `focusMode` that aims at
 *   it: `single-shot` (focus once at the point), or else `continuous`
 *   re-aimed at the point. Chrome on Android. Chrome reports
 *   `pointsOfInterest` in `getSettings()` and `getSupportedConstraints()`
 *   rather than as a capability, so all three are read. `manual` is not
 *   used: it takes a distance, not a point, and a fixed distance pins the
 *   focus instead of focusing where the person tapped. iOS WebKit exposes
 *   none of this (its autofocus is always continuous), so there a tap does
 *   nothing extra.
 * - **Torch**: Chrome on Android and recent iOS.
 *
 * The capability and constraint keys past `torch` are Image Capture
 * extensions TypeScript's DOM lib does not carry, hence the local shapes.
 */

export type FocusAim = "single-shot" | "continuous";

export type ZoomRange = { min: number; max: number; step: number };

export type TrackControls = {
  torch: boolean;
  /** `null`: the camera has no zoom the page can set. */
  zoom: ZoomRange | null;
  /** The focus mode a tap asks for, `null` where a tap can't focus. */
  focus: FocusAim | null;
};

type ImageCaptureCapabilities = MediaTrackCapabilities & {
  torch?: boolean;
  zoom?: { min?: number; max?: number; step?: number };
  focusMode?: string[];
  pointsOfInterest?: unknown;
};

export type ImageCaptureConstraintSet = MediaTrackConstraintSet & {
  torch?: boolean;
  zoom?: number;
  focusMode?: string;
  pointsOfInterest?: Array<{ x: number; y: number }>;
};

/** The zoom the capture camera starts at, where the camera reaches it. */
export const PREFERRED_START_ZOOM = 2;

const NONE: TrackControls = { torch: false, zoom: null, focus: null };

type ReadableTrack = Pick<MediaStreamTrack, "getCapabilities"> &
  Partial<Pick<MediaStreamTrack, "getSettings">>;

/**
 * Reads what `track` lets the page steer. Never throws. `supported` is
 * `navigator.mediaDevices.getSupportedConstraints()`, passed in so a test
 * can stand it in.
 */
export function readTrackControls(
  track: ReadableTrack | undefined,
  supported?: Record<string, boolean | undefined>,
): TrackControls {
  let caps: ImageCaptureCapabilities | undefined;
  let settings: Record<string, unknown> | undefined;
  try {
    caps = track?.getCapabilities?.() as ImageCaptureCapabilities | undefined;
    settings = track?.getSettings?.() as Record<string, unknown> | undefined;
  } catch {
    if (caps === undefined) return NONE;
  }
  if (caps === undefined || caps === null) return NONE;

  const zoom = caps.zoom;
  const min = zoom?.min;
  const max = zoom?.max;
  const zoomRange =
    typeof min === "number" &&
    typeof max === "number" &&
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    max > min
      ? { min, max, step: zoom?.step && zoom.step > 0 ? zoom.step : 0 }
      : null;

  const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
  const canPoint =
    caps.pointsOfInterest !== undefined ||
    settings?.pointsOfInterest !== undefined ||
    supported?.pointsOfInterest === true;
  const focus: FocusAim | null = !canPoint
    ? null
    : modes.includes("single-shot")
      ? "single-shot"
      : modes.includes("continuous")
        ? "continuous"
        : null;

  return { torch: caps.torch === true, zoom: zoomRange, focus };
}

/** `value` inside the range, on its step. */
export function clampZoom(value: number, range: ZoomRange): number {
  const bounded = Math.min(range.max, Math.max(range.min, value));
  if (range.step <= 0) return bounded;
  const stepped =
    range.min + Math.round((bounded - range.min) / range.step) * range.step;
  // Rounding the step can't push past max; float error can.
  return Math.min(range.max, Number(stepped.toFixed(4)));
}

/**
 * Where the capture camera starts: about 2× when the range covers it, so a
 * label can be framed from far enough back for the lens to focus (a Pro
 * iPhone's main lens won't focus much closer than 20 cm); else the minimum.
 */
export function startZoom(range: ZoomRange): number {
  if (range.min <= PREFERRED_START_ZOOM && range.max >= PREFERRED_START_ZOOM) {
    return clampZoom(PREFERRED_START_ZOOM, range);
  }
  return range.min;
}

/** The two chip stops: the minimum and 2× (or the maximum, if lower). */
export function zoomStops(range: ZoomRange): [number, number] {
  return [range.min, clampZoom(PREFERRED_START_ZOOM, range)];
}

/** A pinch: the zoom at its start, scaled by how far the fingers spread. */
export function pinchZoom(
  fromZoom: number,
  fromDistance: number,
  distance: number,
  range: ZoomRange,
): number {
  if (fromDistance <= 0) return clampZoom(fromZoom, range);
  return clampZoom(fromZoom * (distance / fromDistance), range);
}

/** "1×", "2×", "1.5×": a zoom as the chip shows it. */
export function zoomLabel(zoom: number): string {
  const rounded = Math.round(zoom * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}×`;
}

/** Focus at a point of the picture, `x`/`y` normalised to 0–1. */
export function focusAtConstraints(
  mode: FocusAim,
  x: number,
  y: number,
): ImageCaptureConstraintSet {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { focusMode: mode, pointsOfInterest: [{ x: clamp(x), y: clamp(y) }] };
}

/** Back to the camera's own continuous autofocus. */
export const CONTINUOUS_FOCUS: ImageCaptureConstraintSet = {
  focusMode: "continuous",
};

/**
 * A tap on an `object-fit: cover` video, as a point of the camera's frame
 * (0–1). The picture overflows the box on one axis, so the box's centre is
 * the frame's centre and the overflow is cropped evenly from both sides.
 */
export function coverPointToFrame(
  tapX: number,
  tapY: number,
  box: { width: number; height: number },
  frame: { width: number; height: number },
): { x: number; y: number } {
  if (box.width <= 0 || box.height <= 0) return { x: 0.5, y: 0.5 };
  if (frame.width <= 0 || frame.height <= 0) {
    return { x: tapX / box.width, y: tapY / box.height };
  }
  const scale = Math.max(box.width / frame.width, box.height / frame.height);
  const shownW = frame.width * scale;
  const shownH = frame.height * scale;
  const x = (tapX + (shownW - box.width) / 2) / shownW;
  const y = (tapY + (shownH - box.height) / 2) / shownH;
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
}

export type LensKind = "ultra-wide" | "wide" | "telephoto";
export type Lens = { deviceId: string; kind: LensKind };

const LENS_ORDER: Record<LensKind, number> = {
  "ultra-wide": 0,
  wide: 1,
  telephoto: 2,
};

/**
 * The back lenses a person can choose between, from `enumerateDevices()`
 * (labels are only filled in once the camera is allowed). iOS lists each
 * lens on its own — "Back Ultra Wide Camera", "Back Camera", "Back Telephoto
 * Camera" — beside the virtual "Dual"/"Triple" cameras that switch lenses by
 * themselves, which are left out. The telephoto focuses well at arm's
 * length, so it suits a label. Android's labels ("camera2 0, facing back")
 * say nothing about the lens, so there the list is empty and no choice is
 * offered; so is it when only the plain wide lens is listed.
 */
export function backLenses(
  devices: ReadonlyArray<Pick<MediaDeviceInfo, "deviceId" | "kind" | "label">>,
): Lens[] {
  const lenses: Lens[] = [];
  for (const device of devices) {
    if (device.kind !== "videoinput" || device.deviceId === "") continue;
    const label = device.label.toLowerCase();
    if (!label.includes("back") || /dual|triple/.test(label)) continue;
    const kind: LensKind | null = label.includes("ultra wide")
      ? "ultra-wide"
      : label.includes("telephoto")
        ? "telephoto"
        : label.trim() === "back camera"
          ? "wide"
          : null;
    if (kind === null || lenses.some((lens) => lens.kind === kind)) continue;
    lenses.push({ deviceId: device.deviceId, kind });
  }
  if (lenses.length < 2) return [];
  return lenses.sort((a, b) => LENS_ORDER[a.kind] - LENS_ORDER[b.kind]);
}

/** `base` asking for one camera by id instead of by facing. */
export function withDevice(
  base: MediaStreamConstraints,
  deviceId: string | undefined,
): MediaStreamConstraints {
  if (deviceId === undefined) return base;
  const video = typeof base.video === "object" ? base.video : {};
  const { facingMode: _facing, ...rest } = video;
  return { ...base, video: { ...rest, deviceId: { exact: deviceId } } };
}
