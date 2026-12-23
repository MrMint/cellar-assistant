/**
 * How many quick actor calls this process has in flight at once.
 *
 * One view of a cellar of 1,000 drinks is about 2,500 actor calls. Bun's
 * `fetch` runs up to 256 requests at once and keeps at most 64 connections
 * idle, for the whole process; it closes every other one as its answer
 * arrives. Measured on one such view: 900 to 1,900 connections to the sidecar
 * opened and closed by this process, and 400 to 650 more by daprd to the actor
 * host, whose Go client keeps 64 idle too. Each then holds a port for its
 * TIME_WAIT. A few views in a row used up a Mac's ports, and a burst of new
 * connections also lost some calls: `app_channel_closed`, "Couldn't load this
 * page".
 *
 * Under 64, every connection goes back to the pool and is used again. 48
 * leaves the rest for the calls below and for the JWKS fetch.
 *
 * Only calls bounded by {@link DEFAULT_ACTOR_TIMEOUT_MS} take a slot. A method
 * that declares a longer bound may be waiting on a model for a minute, and 48
 * of those would stop everyone's quick reads.
 *
 * The actor host's own client (`services/actors/src/lib/sidecar.ts`) must not
 * have such a limit: an actor holds its call while it calls another, so nested
 * calls could take every slot and wait for each other. This process calls and
 * is never called back.
 */
import { DEFAULT_ACTOR_TIMEOUT_MS } from "@cellar-assistant/contracts";

export const SIDECAR_CALLS_AT_ONCE = 48;

let taken = 0;
/** Callers waiting for a slot, first come first served. */
const waiting = new Set<() => void>();

const take = (waitMs: number): Promise<void> => {
  if (taken < SIDECAR_CALLS_AT_ONCE) {
    taken += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const go = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      waiting.delete(go);
      // What `AbortSignal.timeout` rejects with: a wait here is part of the
      // call's time, as a wait inside `fetch` is.
      reject(new DOMException("The operation timed out.", "TimeoutError"));
    }, waitMs);
    waiting.add(go);
  });
};

/** Hands the slot to the next caller, or frees it. */
const give = (): void => {
  for (const next of waiting) {
    waiting.delete(next);
    next();
    return;
  }
  taken -= 1;
};

/**
 * Run `call` in a slot. `call` gets what is left of `timeoutMs` after the wait,
 * so a caller never waits longer than it asked to.
 */
export const inSidecarSlot = async <T>(
  timeoutMs: number,
  call: (timeoutMs: number) => Promise<T>,
): Promise<T> => {
  if (timeoutMs > DEFAULT_ACTOR_TIMEOUT_MS) return call(timeoutMs);
  const from = performance.now();
  await take(timeoutMs);
  try {
    const left = timeoutMs - (performance.now() - from);
    return await call(Math.max(1, Math.ceil(left)));
  } finally {
    give();
  }
};
