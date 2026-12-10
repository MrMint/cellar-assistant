"use client";

import { type ComponentProps, useEffect, useState } from "react";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { ImportScreen } from "./ImportScreen";

/**
 * `/add/import`'s screen, drawn only below `md` (F-205). From `md` up the
 * shell steps off the URL and opens imports' dialog over the page behind
 * (`DesktopAdd`); drawing it here as well would push its own history entry
 * under that step. It waits for the client to know the width, so it never
 * mounts at desktop width even for one frame.
 */
export function ImportRoute(props: ComponentProps<typeof ImportScreen>) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const [known, setKnown] = useState(false);
  useEffect(() => setKnown(true), []);
  if (!known || desktop) return null;
  return <ImportScreen {...props} />;
}
