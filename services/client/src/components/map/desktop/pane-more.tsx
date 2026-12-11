"use client";

import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/**
 * F-246 (Map-desktop `place`): the pane's head holds the place's "…" menu,
 * between Open page and Close, but the menu's items (and the sheets they
 * open) belong to the place's body. The pane hands its body this slot; the
 * body draws its menu into it.
 */
export const PaneMoreHost = createContext<HTMLElement | null>(null);

/** Draws `children` in the pane head's "…" slot; nothing outside a pane. */
export function PaneMore({ children }: { children: ReactNode }) {
  const host = useContext(PaneMoreHost);
  return host === null ? null : createPortal(children, host);
}
