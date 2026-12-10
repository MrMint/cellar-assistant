"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { breakpointUp } from "@/hooks/useMediaQuery";

const DESKTOP = breakpointUp("md");

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/**
 * L22: from `md` up a cold `/add` is the Add dialog over the page behind it,
 * which the shell opens (`AppShell`'s `DesktopAdd`); the full-screen capture
 * surface is the phone's. So this draws its children only below `md`, and
 * nothing until the width is known — a desktop must not start the camera.
 */
export function PhoneOnly({ children }: { children: ReactNode }) {
  const desktop = useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => null,
  );
  return desktop === false ? children : null;
}
