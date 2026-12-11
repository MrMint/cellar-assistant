/**
 * F-19 (W-P9): the map's camera, kept for the tab. Opening a place leaves
 * `/map`, and coming back mounts a new MapLibre instance; without this it
 * opened on the first view again (your places' fit, or you), not where the
 * person left it. The camera is written when the map comes to rest and read
 * once, when the map mounts.
 *
 * `sessionStorage`, so it is per tab and gone with the tab: a new visit
 * still opens on your places. A camera is kept per map (`key`: the list a
 * `/map?list=` link opened, or "" for the plain map), so a list's link never
 * opens on where the plain map was left.
 */

export type MapCamera = {
  readonly longitude: number;
  readonly latitude: number;
  readonly zoom: number;
  readonly bearing: number;
  readonly pitch: number;
};

type Stored = MapCamera & { readonly key: string };

export const MAP_CAMERA_STORAGE_KEY = "ca-map-camera";

const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** A stored value back to a camera for `key`, or null for anything else. */
export function parseCamera(raw: string | null, key: string): MapCamera | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<Record<keyof Stored, unknown>>;
  if (v.key !== key) return null;
  if (
    !finite(v.longitude) ||
    !finite(v.latitude) ||
    !finite(v.zoom) ||
    Math.abs(v.latitude) > 90 ||
    Math.abs(v.longitude) > 540
  ) {
    return null;
  }
  return {
    longitude: v.longitude,
    latitude: v.latitude,
    zoom: v.zoom,
    bearing: finite(v.bearing) ? v.bearing : 0,
    pitch: finite(v.pitch) ? v.pitch : 0,
  };
}

/** A camera for `key` as the value stored. */
export const serializeCamera = (camera: MapCamera, key: string): string =>
  JSON.stringify({ key, ...camera } satisfies Stored);

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** The camera this tab last left the map `key` at, or null. */
export function readCamera(key: string): MapCamera | null {
  try {
    return parseCamera(storage()?.getItem(MAP_CAMERA_STORAGE_KEY) ?? null, key);
  } catch {
    return null;
  }
}

/** Keeps the camera the map `key` came to rest at (best effort). */
export function writeCamera(camera: MapCamera, key: string): void {
  try {
    storage()?.setItem(MAP_CAMERA_STORAGE_KEY, serializeCamera(camera, key));
  } catch {
    // A full or blocked storage keeps no camera; the map opens as new.
  }
}
