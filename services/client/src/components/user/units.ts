"use client";

import { useSyncExternalStore } from "react";

/**
 * Units (FR-1, Settings): how this device writes a distance. Kilometers
 * until chosen (RA-3: the boards draw m/km); Miles for a person who reads
 * them. Kept on the device, like Sounds and Haptics.
 */
export type Units = "km" | "mi";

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

/** This device's units; the server draws kilometers. */
export const useUnits = (): [Units, (units: Units) => void] => [
  useSyncExternalStore(subscribe, readUnits, () => "km" as const),
  writeUnits,
];

const NNBSP = " ";
const METRES_PER_MILE = 1609.344;

/**
 * A distance in the chosen units: "350 m" / "1.2 km" / "12 km", or
 * "0.2 mi" / "3.4 mi" / "12 mi". One place for every screen's distance,
 * so a choice here reaches them all.
 */
export const formatDistanceIn = (metres: number, units: Units): string => {
  if (units === "mi") {
    const miles = metres / METRES_PER_MILE;
    return miles < 10
      ? `${miles.toFixed(1)}${NNBSP}mi`
      : `${Math.round(miles)}${NNBSP}mi`;
  }
  if (metres < 1000) return `${Math.round(metres)}${NNBSP}m`;
  const km = metres / 1000;
  return km < 10 ? `${km.toFixed(1)}${NNBSP}km` : `${Math.round(km)}${NNBSP}km`;
};
