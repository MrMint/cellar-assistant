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
 * `everyWidth` is an `/add` carrying work (a draft, a retake, a retry, a
 * photo, `coldAdd`), which only the capture surface resumes, so it draws at
 * any width once the width is known (F-10).
 */
export function PhoneOnly({
  children,
  everyWidth = false,
}: {
  children: ReactNode;
  everyWidth?: boolean;
}) {
  const desktop = useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => null,
  );
  return desktop === false || (everyWidth && desktop !== null)
    ? children
    : null;
}
