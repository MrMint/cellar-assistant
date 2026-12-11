// The route list `qa` runs over (qa-routes.json beside package.json), checked, and each route's path
// resolved from a cast the way board-shot resolves a step's (cast.ts placeholders).
//
//   { "as": "test",                       the default user: a seeded key, a cast user's key, an email, or "anon"
//     "routes": [ { "name": "home",       unique; budgets and reports key on it
//                   "path": "/",          may hold placeholders, e.g. /wines/{item:Ridge Lytton Springs}
//                   "as": "anon",         optional, overrides the file's
//                   "only": "phone",      optional: one viewport
//                   "taps": [ { "name": "Friends", "selector": "<Playwright selector>", "only": "phone" } ],  vitals
//                   "sheets": [ { "name": "New cellar", "opener": "<Playwright selector>", "only": "desk" } ],  sheet
//                                 (an opener may be a list: the first the page shows is tapped,
//                                  for a control whose state varies, e.g. "You're at …" or "Pick a place")
//                   "note": "…" } ] }
//
// A route whose path needs a cast it was not given, or names something the cast lacks, is skipped
// with the reason, never guessed at.
import type { Cast } from "./cast.ts";
import { fillPlaceholders } from "./cast.ts";
import type { Viewport } from "./qa-page.ts";
import { SEEDED_EMAILS } from "./session.ts";

export interface QaTap {
  readonly name: string;
  readonly selector: string;
  readonly only?: Viewport;
}
export interface QaSheet {
  readonly name: string;
  readonly opener: string | readonly string[];
  readonly only?: Viewport;
}
export interface QaRoute {
  readonly name: string;
  readonly path: string;
  readonly as: string;
  readonly only?: Viewport;
  readonly taps: readonly QaTap[];
  readonly sheets: readonly QaSheet[];
  readonly note?: string;
}

export const ANON = "anon";

const isViewport = (v: unknown): v is Viewport => v === "phone" || v === "desk";

/** A routes file, checked: every problem named with the entry's index, all at once. */
export function parseRoutes(text: string, file: string): QaRoute[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file}: not JSON (${(error as Error).message})`);
  }
  const top = raw as { as?: unknown; routes?: unknown };
  if (typeof top !== "object" || top === null || !Array.isArray(top.routes))
    throw new Error(`${file}: expected { "as": <user>, "routes": [ … ] }`);
  const fallback = typeof top.as === "string" ? top.as : "test";
  const problems: string[] = [];
  const names = new Set<string>();
  const routes: QaRoute[] = [];
  top.routes.forEach((r: unknown, i: number) => {
    const at = `${file}: routes[${i}]`;
    const e = r as Record<string, unknown>;
    if (typeof e !== "object" || e === null) {
      problems.push(`${at}: expected an object`);
      return;
    }
    const name = e.name;
    if (typeof name !== "string" || name === "")
      problems.push(`${at}: "name" missing`);
    else if (names.has(name)) problems.push(`${at}: name "${name}" used twice`);
    else names.add(name);
    if (typeof e.path !== "string" || !e.path.startsWith("/"))
      problems.push(`${at}: "path" must start with /`);
    if (e.as !== undefined && typeof e.as !== "string")
      problems.push(`${at}: "as" must be a string`);
    if (e.only !== undefined && !isViewport(e.only))
      problems.push(`${at}: "only" is phone or desk`);
    const taps = (e.taps ?? []) as unknown[];
    const sheets = (e.sheets ?? []) as unknown[];
    if (!Array.isArray(taps)) problems.push(`${at}: "taps" must be a list`);
    else
      taps.forEach((t, j) => {
        const x = t as Record<string, unknown>;
        if (typeof x?.name !== "string" || typeof x?.selector !== "string")
          problems.push(`${at}.taps[${j}]: needs "name" and "selector"`);
        if (x?.only !== undefined && !isViewport(x.only))
          problems.push(`${at}.taps[${j}]: "only" is phone or desk`);
      });
    if (!Array.isArray(sheets)) problems.push(`${at}: "sheets" must be a list`);
    else
      sheets.forEach((s, j) => {
        const x = s as Record<string, unknown>;
        const opener = x?.opener;
        const openerOk =
          typeof opener === "string" ||
          (Array.isArray(opener) &&
            opener.length > 0 &&
            opener.every((o) => typeof o === "string"));
        if (typeof x?.name !== "string" || !openerOk)
          problems.push(
            `${at}.sheets[${j}]: needs "name" and "opener" (a selector or a list of them)`,
          );
        if (x?.only !== undefined && !isViewport(x.only))
          problems.push(`${at}.sheets[${j}]: "only" is phone or desk`);
      });
    routes.push({
      name: String(name),
      path: String(e.path),
      as: typeof e.as === "string" ? e.as : fallback,
      ...(isViewport(e.only) ? { only: e.only } : {}),
      taps: Array.isArray(taps) ? (taps as QaTap[]) : [],
      sheets: Array.isArray(sheets) ? (sheets as QaSheet[]) : [],
      ...(typeof e.note === "string" ? { note: e.note } : {}),
    });
  });
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return routes;
}

/** The route's path with its placeholders filled, or why it must be skipped. */
export function resolvePath(
  route: QaRoute,
  cast: Cast | null,
): { path: string } | { skip: string } {
  try {
    return { path: fillPlaceholders(route.path, cast) };
  } catch (error) {
    return { skip: `${route.path}: ${(error as Error).message}` };
  }
}

/**
 * The email a route signs in as: `override` (--as) for any signed-in route, else the route's
 * user. A user is an email, a key in the cast, or a seeded key (test, test2). Null for anon.
 */
export function emailFor(
  user: string,
  cast: Cast | null,
  override: string | null,
): string | null | { problem: string } {
  if (user === ANON) return null;
  const who = override ?? user;
  if (who.includes("@")) return who;
  const email =
    cast?.users.find((u) => u.key === who)?.email ?? SEEDED_EMAILS[who];
  return (
    email ?? {
      problem: `no email for user "${who}" (not an email, not in the cast, not a seeded key)`,
    }
  );
}
