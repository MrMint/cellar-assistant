/**
 * The reads of a check-in that a save waits for. A save waits only so long,
 * but a slow answer isn't thrown away: it is the next save's (u-checkin-2).
 * Every try sends a request of its own, so one that hangs blocks none of them
 * (u-checkin-1).
 */

/** How long a save waits to hear what the check-in is now. */
export const READ_WITHIN_MS = 4000;
/** How long a read may go on, and how long its late answer is still "now". */
export const READ_KEPT_MS = 60_000;

export type EntryReads<T> = {
  /** What the check-in is now; null: not heard in time. */
  readonly next: () => Promise<T | null>;
  /** Lets go of every read, and of a late answer. */
  readonly stop: () => void;
};

/** `ask` sends one read, and drops it once its signal is aborted. */
export function entryReads<T extends { readonly ok: boolean }>(
  ask: (letGo: AbortSignal) => Promise<T>,
): EntryReads<T> {
  let asked = new Set<AbortController>();
  let late: { readonly answer: T; readonly at: number } | null = null;
  let waiting: ((answer: T | null) => void) | null = null;

  const stop = () => {
    for (const read of asked) read.abort();
    asked = new Set();
    late = null;
    waiting?.(null);
  };

  const next = () => {
    const heard = late;
    if (heard !== null && Date.now() - heard.at < READ_KEPT_MS) {
      stop();
      return Promise.resolve<T | null>(heard.answer);
    }
    waiting?.(null);
    return new Promise<T | null>((resolve) => {
      const done = (answer: T | null) => {
        clearTimeout(patience);
        if (waiting === done) waiting = null;
        resolve(answer);
      };
      const patience = setTimeout(() => done(null), READ_WITHIN_MS);
      waiting = done;

      const read = new AbortController();
      asked.add(read);
      const limit = setTimeout(() => read.abort(), READ_KEPT_MS);
      read.signal.addEventListener("abort", () => {
        clearTimeout(limit);
        asked.delete(read);
      });
      void ask(read.signal).then((answer) => {
        if (read.signal.aborted) return;
        // An older read's failure says nothing about the one waited for.
        if (!answer.ok) {
          read.abort();
          if (waiting === done) done(answer);
          return;
        }
        const tell = waiting;
        waiting = null;
        stop();
        if (tell === null) late = { answer, at: Date.now() };
        else tell(answer);
      });
    });
  };

  return { next, stop };
}
