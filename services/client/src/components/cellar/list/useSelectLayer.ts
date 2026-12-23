"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  afterHistorySettles,
  onOverlayEntry,
  topLayer,
  useOverlayLayer,
} from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";

/** What the server reads: another of these is another page from it. */
const READ_BY_SERVER = ["search", "status"] as const;

/** The mark `layers.ts` knows an overlay's history entry by. */
const LAYER_MARK = "caOverlay";

/**
 * A search or a filter was chosen while selecting: Next and nuqs wrote it on
 * Select's entry with a state of their own, without the mark. Without it the
 * layer leaves its entry behind as it closes, and Back then stays on the list
 * once for each one chosen (R-364).
 */
const keepMark = () => {
  const layer = topLayer();
  if (layer === undefined || !layer.pushed || onOverlayEntry()) return;
  window.history.replaceState(
    { ...(window.history.state as object | null), [LAYER_MARK]: layer.id },
    "",
  );
};

/**
 * Selecting on a phone is a layer, so Back ends it, and it has an entry of
 * its own on the history. A search or a filter chosen meanwhile was written
 * on that entry, and would go with it: once it is off, what was chosen is
 * written on the page's own ("the list, where you were").
 */
export function useSelectLayer(selecting: boolean, stop: () => void): void {
  const navigate = useNavigate();
  const query = useSearchParams()?.toString() ?? "";
  const kept = useRef({ query, page: "" });
  // Set as Back is pressed: the address is already the page's own by then,
  // and would be read as chosen.
  const held = useRef(false);
  const was = useRef(false);
  useOverlayLayer(selecting, () => {
    held.current = true;
    stop();
  });
  useEffect(() => {
    if (selecting && !held.current) {
      kept.current = { query, page: window.location.pathname };
      if (was.current) keepMark();
    }
    const ended = was.current && !selecting;
    was.current = selecting;
    if (!selecting) held.current = false;
    if (!ended) return;
    const { query: want, page } = kept.current;
    afterHistorySettles(() => {
      const { pathname, search } = window.location;
      const now = new URLSearchParams(search);
      if (pathname !== page || now.toString() === want) return;
      const url = want === "" ? pathname : `${pathname}?${want}`;
      const next = new URLSearchParams(want);
      if (READ_BY_SERVER.some((key) => now.get(key) !== next.get(key)))
        navigate.replace(url, { scroll: false });
      // No state of ours: with Next's own (`__NA`) in it, its router takes
      // the write for its own and never hears of the address (R-363).
      else window.history.replaceState(null, "", url);
    });
  }, [selecting, query, navigate]);
}
