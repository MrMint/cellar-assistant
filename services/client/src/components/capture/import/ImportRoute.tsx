"use client";

import { type ComponentProps, useEffect, useRef, useState } from "react";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { ImportScreen } from "./ImportScreen";

/**
 * `/add/import`'s screen, drawn only below `md` (F-205). From `md` up the
 * shell steps off the URL and opens imports' dialog over the page behind
 * (`DesktopAdd`); drawing it here as well would push its own history entry
 * under that step. It waits for the client to know the width, so it never
 * mounts at desktop width even for one frame.
 *
 * R-158: a left page is hidden, not unmounted (`useOnHide`), so a visit that
 * ended (added, kept or closed) is dropped as it is put away, and the next one
 * mounts on the page's own words then. Type it is dropped however it was left:
 * its rows are kept in the tab, and open again with the name carried in.
 */
export function ImportRoute(
  props: Omit<ComponentProps<typeof ImportScreen>, "onLeave" | "onEnd">,
) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const [known, setKnown] = useState(false);
  const ended = useRef(false);
  const { mode } = props;
  useEffect(() => {
    setKnown(true);
    return () => {
      if (!ended.current && mode !== "type") return;
      ended.current = false;
      setKnown(false);
    };
  }, [mode]);
  if (!known || desktop) return null;
  return (
    <ImportScreen
      {...props}
      onEnd={() => {
        ended.current = true;
      }}
    />
  );
}
