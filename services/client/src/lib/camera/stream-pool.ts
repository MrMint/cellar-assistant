/**
 * One camera stream across Add's modes (Bottle · Menu · Recipe).
 *
 * A mode switch remounts the camera (`CaptureSurface` keys each mode's
 * screen), and each mount used to ask `getUserMedia` again: the person
 * watched "Starting the camera" on every switch, and on an iOS home-screen
 * app could be asked for permission again. With a pool, a camera that
 * unmounts **parks** its stream instead of stopping it, and the next camera
 * to mount **takes** it. A parked stream nobody takes is stopped after a
 * short grace, and closing the pool (leaving Add) stops it at once.
 *
 * The torch rides along: whether it was on is parked with the stream, so
 * the light does not go dark — or the control lie — across a switch.
 *
 * Plain module: no React, no DOM.
 */
import { stopStream } from "./stream-gate.ts";

/** How long a parked stream waits for a taker before it is stopped (ms). */
export const STREAM_POOL_GRACE_MS = 2000;

/** As much of a stream as the pool reads: its tracks' state, to stop it. */
export type PoolableStream = {
  getTracks(): readonly { stop(): void; readonly readyState?: string }[];
};

/**
 * A parked stream, the torch's state, and `key`: what it was asked for (the
 * constraints, serialised). Only a camera asking for the same thing takes
 * it — a different lens is a different stream.
 */
export type Parked<S extends PoolableStream> = {
  stream: S;
  torch: boolean;
  key: string;
};

export type StreamPool<S extends PoolableStream> = {
  /** Hold `stream` for the next camera; stopped if nobody takes it. */
  park(entry: Parked<S>): void;
  /**
   * The parked stream if it is still live and was asked for as `key`, else
   * `null` — and a parked stream for anything else is stopped at once (a
   * phone runs one back camera at a time).
   */
  take(key: string): Parked<S> | null;
  /** Stop anything parked and stop accepting (leaving Add). */
  close(): void;
  /** Accept again (a remount of the provider, as under StrictMode). */
  open(): void;
};

type Timers = {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const defaultTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const isLive = (stream: PoolableStream): boolean => {
  const tracks = stream.getTracks();
  return (
    tracks.length > 0 &&
    tracks.every((track) => (track.readyState ?? "live") === "live")
  );
};

export const createStreamPool = <S extends PoolableStream>({
  graceMs = STREAM_POOL_GRACE_MS,
  timers = defaultTimers,
}: {
  graceMs?: number;
  timers?: Timers;
} = {}): StreamPool<S> => {
  let parked: Parked<S> | null = null;
  let timer: unknown = null;
  let closed = false;

  const clearTimer = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };
  const drop = () => {
    clearTimer();
    if (parked !== null) stopStream(parked.stream);
    parked = null;
  };

  return {
    park: (entry) => {
      if (closed) {
        stopStream(entry.stream);
        return;
      }
      if (parked !== null && parked.stream !== entry.stream) drop();
      clearTimer();
      parked = entry;
      timer = timers.set(drop, graceMs);
    },
    take: (key) => {
      clearTimer();
      const entry = parked;
      parked = null;
      if (entry === null) return null;
      if (entry.key !== key || !isLive(entry.stream)) {
        stopStream(entry.stream);
        return null;
      }
      return entry;
    },
    close: () => {
      closed = true;
      drop();
    },
    open: () => {
      closed = false;
    },
  };
};
