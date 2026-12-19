/**
 * The app's one view of the viewer's AI work while it runs (X10): the shell's
 * background pill reads it, `AiJobWatcher` (mounted once, in the shell) writes
 * it, and anything that starts AI work **kicks** it so the watcher starts
 * polling — a menu scan, a recipe photo.
 *
 * Module scope, like `captureDrafts`: it outlives the page that started the
 * work, which is the point — the toast lands wherever the person has gone.
 *
 * A kick can arrive before the watcher has subscribed (a child's effect runs
 * before its parent's, so Home's kick lands before the shell's watcher is
 * listening); it is held until the watcher takes it.
 *
 * Plain module, no React — `ai-jobs.test.ts` ("aiJobStore").
 */
import type { AiJob } from "./ai-jobs";

type Listener = () => void;

/**
 * What a kick says. `fresh`: the kicker has just read the jobs itself (Home's
 * server read) and published them, so the watcher's first poll can wait one
 * interval instead of reading the same list again at once.
 */
export type AiJobKick = { readonly fresh: boolean };

export type AiJobStore = {
  /** The latest jobs anyone has read, or null before the first. */
  getSnapshot: () => readonly AiJob[] | null;
  subscribe: (listener: Listener) => () => void;
  /** New jobs from a poll or a page's server read. */
  publish: (jobs: readonly AiJob[]) => void;
  /** Something started AI work: poll until it settles. */
  kick: (options?: { fresh?: boolean }) => void;
  /**
   * The watcher's side of {@link kick}: `onKick` runs for every kick from
   * now on, and once at once if one arrived before anyone was listening.
   */
  listen: (onKick: (kick: AiJobKick) => void) => () => void;
  /**
   * Forget everything: the jobs and any held kick. The watcher calls it when
   * the signed-in shell goes away (sign-out), so the next person to sign in
   * on this tab never sees — even for a frame — the last one's AI work.
   */
  reset: () => void;
};

export const createAiJobStore = (): AiJobStore => {
  let jobs: readonly AiJob[] | null = null;
  const listeners = new Set<Listener>();
  const kickListeners = new Set<(kick: AiJobKick) => void>();
  let heldKick: AiJobKick | null = null;

  return {
    getSnapshot: () => jobs,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(next) {
      jobs = next;
      for (const listener of Array.from(listeners)) listener();
    },
    kick(options) {
      const kick: AiJobKick = { fresh: options?.fresh === true };
      if (kickListeners.size === 0) {
        // Two held kicks are fresh only if both were.
        heldKick = { fresh: kick.fresh && (heldKick?.fresh ?? true) };
        return;
      }
      for (const onKick of Array.from(kickListeners)) onKick(kick);
    },
    listen(onKick) {
      kickListeners.add(onKick);
      if (heldKick !== null) {
        const held = heldKick;
        heldKick = null;
        onKick(held);
      }
      return () => {
        kickListeners.delete(onKick);
      };
    },
    reset() {
      heldKick = null;
      jobs = null;
      for (const listener of Array.from(listeners)) listener();
    },
  };
};

/** The app's store. */
export const aiJobStore = createAiJobStore();

/** For a page that just started AI work: the watcher takes it from here. */
export const kickAiJobs = (options?: { fresh?: boolean }): void =>
  aiJobStore.kick(options);
