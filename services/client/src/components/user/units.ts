"use client";

import { useSyncExternalStore } from "react";

import type { Units } from "./distance";

/**
 * Units (FR-1, Settings): the device's choice of how a distance is written,
 * kept on the device like Sounds and Haptics. The type and the formatter
 * live in `./distance` (no "use client"), so server-importable formatters
 * can call them; they are re-exported here for the client's callers.
 */
import { formatDistanceIn } from "./distance";

export { formatDistanceIn, type Units } from "./distance";

export const UNITS_KEY = "ca-units";

const listeners = new Set<() => void>();

export const readUnits = (): Units => {
  if (typeof window === "undefined") return "km";
  try {
    return window.localStorage.getItem(UNITS_KEY) === "mi" ? "mi" : "km";
  } catch {
    return "km";
  }
};

export const writeUnits = (units: Units): void => {
  try {
    if (units === "km") window.localStorage.removeItem(UNITS_KEY);
    else window.localStorage.setItem(UNITS_KEY, units);
  } catch {
    // Storage refused (private mode): the choice lasts this page only.
  }
  listeners.forEach((listener) => {
    listener();
  });
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === UNITS_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

/**
 * A distance in this device's units, as text, for a row a server component
 * builds (search's places, F-158): "Here" inside `hereWithin` metres.
 */
export function DistanceText({
  metres,
  hereWithin,
}: {
  metres: number;
  hereWithin?: number;
}): string {
  const [units] = useUnits();
  if (hereWithin !== undefined && metres < hereWithin) return "Here";
  return formatDistanceIn(metres, units);
}

/** This device's units; the server draws kilometers. */
export const useUnits = (): [Units, (units: Units) => void] => [
  useSyncExternalStore(subscribe, readUnits, () => "km" as const),
  writeUnits,
];
