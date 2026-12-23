"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";

/** What the server reads: another of these is another page from it. */
const READ_BY_SERVER = ["search", "status"] as const;

/**
 * Selecting on a phone is a layer, so Back ends it, and it has an entry of
 * its own on the history. A search or a filter chosen meanwhile was written
 * on that entry, and would go with it: once it is off, what was chosen is
 * written on the page's own ("the list, where you were").
 *
 * What it returns is called as Back is pressed: the address is already the
 * page's own by then, and would be read as chosen.
 */
export function useKeepQuery(selecting: boolean): () => void {
  const navigate = useNavigate();
  const query = useSearchParams()?.toString() ?? "";
  const kept = useRef({ query, page: "" });
  const held = useRef(false);
  const was = useRef(false);
  useEffect(() => {
    if (selecting && !held.current)
      kept.current = { query, page: window.location.pathname };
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
      else window.history.replaceState(window.history.state, "", url);
    });
  }, [selecting, query, navigate]);
  return useCallback(() => {
    held.current = true;
  }, []);
}
