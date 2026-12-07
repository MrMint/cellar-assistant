/**
 * The app's "now" (MC-clock, phase 5A plan L20 and L33).
 *
 * In production `now()` is `Date.now()`. Outside production, when the `ca-fixture-now` cookie
 * holds an ISO instant (board-shot sets it to the manifest's `fixtureClock`), `now()` is that
 * instant plus the time elapsed since the clock first read it, so a fixture's relative labels
 * ("3 days ago", "Opened Dec 2") read the same as the boards'.
 *
 * Client-only: it reads `document.cookie` and never `next/headers`. On a server render there is no
 * document, and `now()` is the wall clock; server-rendered relative labels are listed as hand-offs
 * rather than switched here. The harness also freezes the browser clock itself (Playwright
 * `clock`), so a component still on `Date.now()` reads the board day in a shoot.
 */

export const FIXTURE_NOW_COOKIE = "ca-fixture-now";

/** The cookie's instant in ms, from a `document.cookie` string; null when absent or unreadable. */
export function fixtureInstant(cookie: string): number | null {
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== FIXTURE_NOW_COOKIE) continue;
    let value = part.slice(eq + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
    if (value === "") return null;
    const at = Date.parse(value);
    return Number.isNaN(at) ? null : at;
  }
  return null;
}

export interface ClockSource {
  readonly production: boolean;
  /** `document.cookie`, or null where there is no document. */
  readonly cookie: () => string | null;
  readonly wall: () => number;
}

/** A clock over its sources; `now()` below is the app's. Exported for tests. */
export function makeClock(source: ClockSource): { now: () => number } {
  // Read once: the first read fixes both the fixture instant and the wall time it pairs with.
  let anchor: { at: number; wallAt: number } | null | undefined;
  return {
    now() {
      if (source.production) return source.wall();
      if (anchor === undefined) {
        const cookie = source.cookie();
        if (cookie === null) return source.wall();
        const at = fixtureInstant(cookie);
        anchor = at === null ? null : { at, wallAt: source.wall() };
      }
      if (anchor === null) return source.wall();
      return anchor.at + (source.wall() - anchor.wallAt);
    },
  };
}

const appClock = makeClock({
  production: process.env.NODE_ENV === "production",
  cookie: () => (typeof document === "undefined" ? null : document.cookie),
  wall: () => Date.now(),
});

/** Milliseconds since the epoch: the fixture day outside production when the cookie says so. */
export function now(): number {
  return appClock.now();
}
