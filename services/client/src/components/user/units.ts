"use client";

import { useSyncExternalStore } from "react";

import type { Units } from "./distance";

/**
 * Units (FR-1, Settings): the device's choice of how a distance is written,
 * kept on the device like Sounds and Haptics. The type and the formatter
 * live in `./distance` (no "use client"), so server-importable formatters
 * can call them; they are re-exported here for the client's callers.
 */

export { DistanceText } from "./DistanceText";
export { formatDistanceIn, type Units } from "./distance";

export const UNITS_KEY = "ca-units";

const listeners = new Set<() => void>();

/** Where road distances are in miles. */
const MILES_REGIONS = new Set(["US", "GB", "LR", "MM"]);

/** START-26: what a device starts with, from its locale ("en-US" → miles). */
export const unitsForLocale = (locale: string | undefined): Units => {
  try {
    const region = new Intl.Locale(locale ?? "").region;
    return region !== undefined && MILES_REGIONS.has(region) ? "mi" : "km";
  } catch {
    return "km";
  }
};

/** The device's choice, or its locale's units until one is made. */
export const readUnits = (): Units => {
  if (typeof window === "undefined") return "km";
  try {
    const chosen = window.localStorage.getItem(UNITS_KEY);
    if (chosen === "mi" || chosen === "km") return chosen;
  } catch {
    // Storage refused (private mode): the locale's units.
  }
  return unitsForLocale(window.navigator.language);
};

export const writeUnits = (units: Units): void => {
  try {
    window.localStorage.setItem(UNITS_KEY, units);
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
 * This device's units; the server and the first render say kilometers. Where
 * the server draws a distance, hide it until `useUnitsKnown`, so it never
 * flips from km to mi on load.
 */
export const useUnits = (): [Units, (units: Units) => void] => [
  useSyncExternalStore(subscribe, readUnits, () => "km" as const),
  writeUnits,
];

const never = () => () => {};

/** False on the server and while hydrating, then true. */
export const useUnitsKnown = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
