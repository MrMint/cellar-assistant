"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  readWherePickRaw,
  useWherePick,
  wherePickOf,
} from "@/components/capture/where";

/**
 * VB-3: how long what comes under a held Near waits for it. Past this it is
 * drawn, and the held height stays, so a late answer still moves nothing.
 */
export const NEAR_HOLD_MS = 4000;

/** What {@link NearLimit} marks `<html>` with: `data-near-over`. */
export type NearOver = "all" | "hold";

/**
 * The limit on a full page load. Near's placeholders are Suspense fallbacks
 * there, which React does not hydrate while the server's answer is pending,
 * so no timer of theirs runs. This one is in the page itself: when they are
 * still up at the limit it marks `<html>`, and `HomeSlot` stops waiting.
 * "all" is Near after Open, which then comes under what was drawn meanwhile;
 * "hold" is a picked place's room, already drawn. The server's hold is in the
 * page unseen when nothing is picked (R-229): that one is no wait.
 */
export const NEAR_OVER_SCRIPT = `setTimeout(function(){var d=document,r=d.documentElement.dataset,w=r.where,o=d.querySelector("[data-near-pending=always]")||w=="none"&&d.querySelector("[data-near-pending=nowhere]")?"all":w=="place"&&d.querySelector("[data-near-hold=marked]")?"hold":"";if(o)r.nearOver=o},${NEAR_HOLD_MS})`;

export const markNearOver = (over: NearOver): void => {
  document.documentElement.dataset.nearOver = over;
};

export const nearIsOver = (): boolean =>
  typeof document !== "undefined" &&
  document.documentElement.dataset.nearOver !== undefined;

/**
 * Puts {@link NEAR_OVER_SCRIPT} in the server's HTML; the mark goes with Home.
 * It also keeps `data-where`, which the page's script wrote once, on the pick
 * as it is now (R-231): a place picked since then goes above Open too.
 */
export function NearLimit() {
  const sent = useRef(false);
  useServerInsertedHTML(() => {
    if (sent.current) return null;
    sent.current = true;
    return (
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant, no input.
        dangerouslySetInnerHTML={{ __html: NEAR_OVER_SCRIPT }}
      />
    );
  });
  const picked = useWherePick()?.kind;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when it changes; while React adopts the page the hook has no pick yet.
  useLayoutEffect(() => {
    const kind = wherePickOf(readWherePickRaw())?.kind;
    if (kind === undefined) delete document.documentElement.dataset.where;
    else document.documentElement.dataset.where = kind;
  }, [picked]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.nearOver;
    },
    [],
  );
  return null;
}
