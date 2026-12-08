"use client";

import { useEffect } from "react";
import { ToFinishRow } from "@/components/drafts/ToFinishRow";
import { aiJobStore, kickAiJobs } from "./ai-job-store";
import { type AiJob, anyRunning } from "./ai-jobs";

/**
 * Home's To finish row (HOM-5, H-15, H5-2; Landing `home`): one row, only
 * when something waits, linking to `/to-finish` — `ToFinishRow` (MC-tofinish
 * -row), with the server's `toFinishCount` so Home, the shelf and the page
 * agree (L27). The AI tray and "Waiting on you" are gone: what they held
 * lives on To finish, on Me (friend requests, L50) and in the shell's
 * background pill.
 *
 * It still hands the page's read of the AI jobs to the app's job store and,
 * while anything reads, wakes the shell's `AiJobWatcher`: its toasts say
 * when a read finishes ("Your wine label is read · View", HOM-12), and it
 * refreshes Home so the count follows.
 *
 * `id="waiting"`: where `/discoveries` and `/map/scans` still land (D1).
 */
export function HomeInbox({
  initialJobs,
  toFinish,
}: {
  initialJobs: readonly AiJob[];
  /** `toFinishCount`: drafts and failed reads waiting on the viewer. */
  toFinish: number;
}) {
  // This page's read is the freshest the app has; anything running wakes
  // the watcher, which keeps the store current and toasts what settles.
  useEffect(() => {
    aiJobStore.publish(initialJobs);
    // `fresh`: this read is a moment old, so the watcher waits one interval
    // before its first poll rather than reading the same jobs again at once.
    if (anyRunning(initialJobs)) kickAiJobs({ fresh: true });
  }, [initialJobs]);

  return (
    <div id="waiting" className="scroll-mt-4 empty:hidden">
      <ToFinishRow count={toFinish} />
    </div>
  );
}
