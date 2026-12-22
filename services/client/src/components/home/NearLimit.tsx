"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useEffect, useRef } from "react";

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
 * "all" is Near after Open, which then comes under what was drawn meanwhile.
 */
export const NEAR_OVER_SCRIPT = `setTimeout(function(){var d=document,o=d.querySelector("[data-near-pending=always]")?"all":d.querySelector("[data-near-hold=marked]")?"hold":"";if(o)d.documentElement.dataset.nearOver=o},${NEAR_HOLD_MS})`;

export const markNearOver = (over: NearOver): void => {
  document.documentElement.dataset.nearOver = over;
};

export const nearIsOver = (): boolean =>
  typeof document !== "undefined" &&
  document.documentElement.dataset.nearOver !== undefined;

/** Puts {@link NEAR_OVER_SCRIPT} in the server's HTML; the mark goes with Home. */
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
  useEffect(
    () => () => {
      delete document.documentElement.dataset.nearOver;
    },
    [],
  );
  return null;
}
