"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import { batchState } from "@/components/batch/batch-words";
import { useLastBatch } from "@/components/batch/useLastBatch";
import {
  ToFinishRow,
  type ToFinishRowProps,
} from "@/components/drafts/ToFinishRow";
import { aiJobStore, kickAiJobs } from "./ai-job-store";
import { type AiJob, anyRunning } from "./ai-jobs";

type HomeToFinishInput = {
  /** `toFinishCount`: drafts, failed reads and scans with matches (L73). */
  count: number;
  /** The freshest read of the viewer's AI jobs. */
  jobs: readonly AiJob[];
  /** Scans with matches still to confirm: one To finish row each (FR-7). */
  menuMatches: number;
  online: boolean;
};

/**
 * What Home's To finish row says (H5-100, Landing `home`, `ai-busy`,
 * `offline-top`):
 *
 * - offline, "Waits for a connection" (FI1-8);
 * - one label being read, the idle line names it beside the menu matches
 *   ("Reading 1 label · 2 menu matches", Landing `home`);
 * - a burst of reads (more than one at once, the capture queue), the tile
 *   spins and the line says how many rows need the person now ("Reading 4
 *   now · 2 need you", HOM-12 `ai-busy`): the rows that are not still
 *   being read.
 */
export const homeToFinishProps = ({
  count,
  jobs,
  menuMatches,
  online,
}: HomeToFinishInput): Pick<
  ToFinishRowProps,
  "count" | "state" | "reading" | "menuMatches" | "needYou"
> => {
  const reading = jobs.filter(
    (job) => job.kind === "LABEL_READ" && job.status === "RUNNING",
  ).length;
  if (!online) return { count, state: "offline" };
  if (reading > 1) {
    return {
      count,
      state: "reading",
      reading,
      needYou: Math.max(0, count - reading),
    };
  }
  return { count, state: "idle", reading, menuMatches };
};

const noJobs = () => null;

/** The batches To finish speaks for: drafts put in together, and an import. */
const ADDING = ["CONFIRM_DRAFTS", "IMPORT"] as const;

/**
 * Home's To finish row (HOM-5, H-15, H5-2; Landing `home`): one row, only
 * when something waits, linking to `/to-finish` — `ToFinishRow` (MC-tofinish
 * -row), with the server's `toFinishCount` so Home, the shelf and the page
 * agree (L27), and the breakdown under it (`homeToFinishProps`). The AI tray
 * and "Waiting on you" are gone: what they held lives on To finish, on Me
 * (friend requests, L50) and in the shell's background pill.
 *
 * It still hands the page's read of the AI jobs to the app's job store and,
 * while anything reads, wakes the shell's `AiJobWatcher`: its toasts say
 * when a read finishes ("Your wine label is read · View", HOM-12), and it
 * refreshes Home so the count follows. The row reads the store back, so
 * "Reading n" follows the watcher's polls between those refreshes.
 *
 * While drinks go in together it says "Adding 311 of 402" (Finish-many
 * `back`). The batch is asked for once the row is up, so Home never waits for
 * it, and again only while it runs; Home is refreshed when it ends.
 *
 * `id="waiting"`: where `/discoveries` and `/map/scans` still land (D1).
 */
export function HomeInbox({
  initialJobs,
  toFinish,
  menuMatches = 0,
}: {
  initialJobs: readonly AiJob[];
  /** `toFinishCount`: drafts, failed reads and menu matches waiting. */
  toFinish: number;
  /** Scans with menu matches still to confirm (`toFinishMenuMatches`). */
  menuMatches?: number;
}) {
  // This page's read is the freshest the app has; anything running wakes
  // the watcher, which keeps the store current and toasts what settles.
  useEffect(() => {
    aiJobStore.publish(initialJobs);
    // `fresh`: this read is a moment old, so the watcher waits one interval
    // before its first poll rather than reading the same jobs again at once.
    if (anyRunning(initialJobs)) kickAiJobs({ fresh: true });
  }, [initialJobs]);
  const live = useSyncExternalStore(
    aiJobStore.subscribe,
    aiJobStore.getSnapshot,
    noJobs,
  );
  const online = useOnline();
  const { batch } = useLastBatch({ actions: ADDING });
  const adding = batch !== null && batchState(batch) === "running";

  return (
    <div id="waiting" className="scroll-mt-4 empty:hidden">
      <ToFinishRow
        {...homeToFinishProps({
          count: toFinish,
          jobs: live ?? initialJobs,
          menuMatches,
          online,
        })}
        batch={
          adding
            ? { done: batch.drinksDone, total: batch.drinksTotal }
            : undefined
        }
      />
    </div>
  );
}
