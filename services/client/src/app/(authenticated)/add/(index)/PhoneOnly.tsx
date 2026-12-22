"use client";

import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { holdPhoneAdd } from "@/components/capture/add/cold-add";
import { breakpointUp } from "@/hooks/useMediaQuery";

const DESKTOP = breakpointUp("md");

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/**
 * Whether this page opened below `md`: it is then the phone's for as long as
 * it is on screen, so turning a large phone loses nothing typed (VQ-1, R-250).
 * `onHold` runs as that starts, and what it returns as it ends.
 */
export function useOpenedOnPhone(onHold?: () => () => void): boolean {
  const [held, setHeld] = useState(false);
  // A page left is hidden, not unmounted: its effects end and run again when
  // it is next shown, so each visit reads the width it opens at.
  useEffect(() => {
    if (window.matchMedia(DESKTOP).matches) return;
    setHeld(true);
    const release = onHold?.();
    return () => {
      setHeld(false);
      release?.();
    };
  }, [onHold]);
  return held;
}

/**
 * L22: from `md` up a cold `/add` is the Add dialog over the page behind it,
 * which the shell opens (`AppShell`'s `DesktopAdd`); the full-screen capture
 * surface is the phone's. So this draws its children only below `md`, and
 * nothing until the width is known — a desktop must not start the camera.
 * `everyWidth` is an `/add` carrying work (a draft, a retake, a retry, a
 * photo, `coldAdd`), which only the capture surface resumes, so it draws at
 * any width once the width is known (F-10). Opened below `md` it stays while
 * it is on screen, so turning a large phone loses nothing typed (VQ-1).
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
  const held = useOpenedOnPhone(holdPhoneAdd);
  return desktop === false ||
    (held && desktop !== null) ||
    (everyWidth && desktop !== null)
    ? children
    : null;
}
