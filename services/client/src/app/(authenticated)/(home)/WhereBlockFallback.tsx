"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useRef, useSyncExternalStore } from "react";
import { ShellBlocks } from "@/components/app/LoadingShell";
import {
  PICK_TTL_MS,
  useWherePick,
  WHERE_PICK_KEY,
  type WherePick,
} from "@/components/capture/where";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * V3-6: the pick lives in this browser, so the server cannot know how tall
 * the block will be. This marks `<html>` with the pick's kind while the page
 * is parsed, before the first paint; no mark is "nothing picked".
 */
export const WHERE_KIND_SCRIPT = `try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(WHERE_PICK_KEY)}));if(p&&p.at<=Date.now()&&Date.now()-p.at<=${PICK_TTL_MS})document.documentElement.dataset.where=p.kind}catch(e){}`;

const noSubscribe = () => () => {};

/** Each state's height, so nothing under the block moves when it settles. */
const TALL: Readonly<Record<WherePick["kind"], string>> = {
  none: "min-h-22",
  cellar: "min-h-15.5",
  place: "min-h-45.25 md:min-h-32.25",
};
/** `TALL`, by the mark on `<html>` (Tailwind needs the whole class here). */
const TALL_BY_MARK =
  "min-h-22 [[data-where=cellar]_&]:min-h-15.5 [[data-where=place]_&]:min-h-45.25 md:[[data-where=place]_&]:min-h-32.25";

/**
 * "You're at" while the cellars stream in, and in Home's loading shell
 * (Landing `loading`, STATES-12): the eyebrow drawn, the name a bar, at the
 * settled block's height: by the mark in the server's HTML, and by the pick
 * itself once this browser can read it (at once, coming from another page).
 */
export function WhereWaiting() {
  // True from the very first render, not after it, when React did not hydrate
  // this from the server's HTML.
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const picked = useWherePick()?.kind ?? "none";
  const sent = useRef(false);
  useServerInsertedHTML(() => {
    if (sent.current) return null;
    sent.current = true;
    return (
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant built from our own key, no input.
        dangerouslySetInnerHTML={{ __html: WHERE_KIND_SCRIPT }}
      />
    );
  });
  return (
    <div
      className={cn(
        "flex flex-col gap-1",
        inBrowser ? TALL[picked] : TALL_BY_MARK,
      )}
    >
      <p className="t-micro m-0 text-ink-2">You're at</p>
      <ShellBlocks>
        <Skeleton className="h-8 w-56" />
      </ShellBlocks>
    </div>
  );
}

export function WhereBlockFallback() {
  return (
    <div data-slot="home-where">
      <WhereWaiting />
    </div>
  );
}
