// Ported from node-red-config tools/board-manifest.ts, to our boards and MC-manifest.
//
// The board manifest: which route, viewport, fixture and setup each design-board state is built on.
// It lives in the repo at `docs/design/boards/manifest.json` and holds no owner data (L18):
//
//   { "steps": [ { "board": "Shell-Me", "step": "Me loading", "route": "/me", "viewport": "phone",
//                  "fixture": "demo", "setup": ["tap Settings"], "user": "me" },
//                { "board": "Landing", "step": "Near", "prop": "where", "route": "/", … } ] }
//
// A BOARD is a `<stem>.dc.html` anywhere under the boards dir (subfolders are searched); the stem is
// unique across the dir and is the step's output code (L20). Its `<script data-dc-script
// data-props='…'>` holds the tweaks: a state enum (the first of `start`, `show`, `state`, or the
// entry's `prop`), a `theme` enum (`dark` / `light`) and `$preview`, the frame (MC-rules, in
// board-rules.ts). A STEP is one option of the state enum, exactly as `options` spells it.
//
// Fields: `board`, `step`, `route` (a path, or null for a board-only step no route can show),
// `viewport` (`phone` | `desktop`, which must agree with the frame), `theme` (one theme instead of
// both), `prop`, `props` (other props to set; `width` overrides the frame's), `fixture` (one of
// `bun run dev:fixture --list`'s names), `setup` (below), `user` (a user key of the fixture, L10;
// default `me`, or `test` on a fixture without `me`), `writes: true` (the setup writes on purpose),
// `frame: "full"` (shoot an open sheet's whole height) and `owner`.
//
// Setup actions, one per string, run in order (L13):
//
//   tap <name>             a button, link, tab, menu item, checkbox, radio, option or switch of
//                          exactly that name, else the first text that says exactly that
//   tap ~<text>            the first such name that starts with <text>, else contains it
//   tap /<regex>/<flags>   the first such name the regex matches
//   tap <role>:<form>      any of the three, only on a control of that role, no text fallback
//   hold <name>            a long press (700 ms) on what `tap <name>` would press
//   down <name>            the same press, never released: the shot shows the pressed state
//   fill <label> = <text>  the field of that label, the label read as a tap reads a name
//   select <label> = <option>
//   press <key>            `Escape`, `Enter`, `Meta+k`, a letter
//   scroll <text>          bring that text into view (`~` and `/regex/` as a tap reads them)
//   wait <ms>
//   until <name>           wait (at most 8 s) for that name or text to show, then its entrance
//   goto <path>            another path; placeholders work here too
//   motion reduce          the tab prefers reduced motion; the page reloads
//   offline                the next POST to /api/graphql carrying a mutation fails as a dropped
//                          connection; a setup that ends with none dropped fails the step
//   camera <mode>          getUserMedia stubbed, then the page reloads: `denied` (NotAllowedError),
//                          `notfound` (NotFoundError, no camera listed), `notreadable`
//                          (NotReadableError, the camera is busy) or `fake` (a canvas stream)
//   geolocation deny       every position request fails PERMISSION_DENIED; the page reloads
//   ai off                 the API's aiCapabilities answer every flag false (the app's AI-off
//                          state); the page reloads
//   ai scenario <name>     the stack's fixture AI provider (AI_PROVIDER=fixture, L74) answers
//                          from that scenario of services/actors/src/lib/ai/fixture-answers.json
//                          from now on; no reload. Every step starts with none
//   api hold | api fail    every GraphQL query the browser sends waits unanswered (loading) or
//                          answers 503 (error); the page reloads. Mutations pass (H5-19)
//   network offline        the browser goes offline where it stands, no reload (H5-19)
//   storage <key> = <value>  localStorage[key] = value (placeholders filled), then the page
//                          reloads: state the app keeps per browser, like the last cellar (H5-82)
//   cookie <name> = <value>  a cookie on the app's origin (placeholders filled), then the page
//                          reloads: e.g. `user_location = <lat>,<lng>`, a position the map saved
//
// Top level, beside `steps`: `fixtureClock`, an ISO local date-time (default
// 2026-12-02T18:00:00, the boards' day, L13). `board-shot routes` sets the `ca-fixture-now` cookie
// the client's `lib/clock.ts` reads and freezes the browser's Date at it (MC-clock).
//
// `signedOut: true` shoots the step with no session (a shared link opened by a stranger); it
// takes no `user`.
//
// Fettle's `record`, `clock`, `device`, `fault` and `share`, and its `gestures` field, are health
// verbs: each is an error naming itself.
//
// Placeholders in a route or a goto resolve from the applied fixture's cast (MC-cast, L11):
// `{item:<name>}`, `{cellar:<owner>/<name>}`, `{tierList:<name>}`, `{place:<name>}`,
// `{recipe:<name>}`, `{user:<key>}`, `{scan:latest}` (cast.ts).

import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { aiScenarioNames } from "./ai-scenario.ts";
import { type BoardProps, isEnum, stateProp } from "./board-rules.ts";
import { API_MODES, CAMERA_MODES, DEFAULT_FIXTURE_CLOCK } from "./stubs.ts";

export type Viewport = "phone" | "desktop";
export type Theme = "dark" | "light";

/** One manifest step, checked. `index` is its place in `steps[]`, for messages. */
export interface ManifestEntry {
  readonly index: number;
  readonly board: string;
  readonly step: string;
  /** Null: board only, compared by eye. */
  readonly route: string | null;
  /** Of a step with no route: why no route can show it. */
  readonly why?: string;
  readonly viewport: Viewport;
  readonly theme?: Theme;
  readonly prop?: string;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly fixture: string;
  readonly setup: readonly string[];
  readonly user?: string;
  readonly signedOut?: true;
  readonly writes?: true;
  readonly fullFrame?: true;
  readonly owner?: string;
}

/** A manifest that does not hold: every problem, each naming its entry's index. */
export class ManifestError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

/** The setup verbs board-shot runs (L13). */
export const SETUP_VERBS = [
  "tap",
  "hold",
  "down",
  "fill",
  "select",
  "press",
  "scroll",
  "wait",
  "until",
  "goto",
  "motion",
  "offline",
  "camera",
  "geolocation",
  "ai",
  "api",
  "network",
  "storage",
  "cookie",
  "hover",
  "pick",
  "drag",
  "choose",
] as const;

/** `geolocation <lat>,<lng>`: the browser is allowed a position, and is there. */
export const GEO_POINT = /^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/;

/** `api hold writes`: every mutation waits unanswered, so a save shows its busy state and writes nothing. */
export const HOLD_WRITES = "hold writes";

/** `drag <n>` or `drag <n> onto <name>`: n image files held over the window, or over one zone. */
export const DRAG_PATTERN = /^([1-9]\d*)(?:\s+onto\s+(\S.*))?$/s;

/** The files `choose <file>` may name: the harness's own, in assets/. */
const ASSETS_DIR = fileURLToPath(new URL("../assets/", import.meta.url));

/** `choose <file>`: the asset's path, or null when it is not a file of assets/ by its bare name. */
export function chosenFile(name: string): string | null {
  const file = name.trim();
  if (file === "" || basename(file) !== file || file.startsWith("."))
    return null;
  const path = join(ASSETS_DIR, file);
  return existsSync(path) ? path : null;
}

/** Fettle's health-only verbs: an entry using one is an error naming it (L13). */
export const DROPPED_VERBS = [
  "record",
  "clock",
  "device",
  "fault",
  "share",
] as const;

/** The placeholder kinds a route or a goto may name (MC-manifest). */
export const PLACEHOLDER_KINDS = [
  "item",
  "cellar",
  "tierList",
  "place",
  "recipe",
  "user",
  "scan",
  "brand",
] as const;
export type PlaceholderKind = (typeof PLACEHOLDER_KINDS)[number];

/**
 * `{kind:arg}` in a route or a goto: kind in group 1, the argument in group 2. The argument holds
 * no brace, so a run of `{` cannot make the match backtrack (CodeQL: polynomial regexp).
 */
export const PLACEHOLDER_PATTERN = /\{([a-zA-Z]+):([^{}]+)\}/g;

/** The first placeholder in `text` whose kind is not one of PLACEHOLDER_KINDS, as a problem; else null. */
export function placeholderProblem(text: string): string | null {
  for (const [token, kind] of text.matchAll(PLACEHOLDER_PATTERN)) {
    if (!(PLACEHOLDER_KINDS as readonly string[]).includes(kind ?? "")) {
      return `cannot read placeholder "${token}" (they are ${PLACEHOLDER_KINDS.map((k) => `{${k}:…}`).join(", ")})`;
    }
  }
  return null;
}

/** `fill Label = text` → { verb, rest, label, value }. */
export function parseAction(action: string): {
  verb: string;
  rest: string;
  label: string;
  value: string | undefined;
} {
  const [, verb = "", rest = ""] = /^(\w+)\s*(.*)$/s.exec(action.trim()) ?? [];
  const eq = rest.indexOf(" = ");
  return eq === -1
    ? { verb, rest, label: rest, value: undefined }
    : {
        verb,
        rest,
        label: rest.slice(0, eq).trim(),
        value: rest.slice(eq + 3),
      };
}

/** What is wrong with one setup action, or null. Only the grammar: whether its target exists is the run's. */
export function setupProblem(action: unknown): string | null {
  if (typeof action !== "string" || action.trim() === "")
    return "a setup action is a non-empty string";
  const { verb, rest, value } = parseAction(action);
  if ((DROPPED_VERBS as readonly string[]).includes(verb)) {
    return `setup "${action}": ${verb} is a Fettle health verb this harness does not run`;
  }
  if (!(SETUP_VERBS as readonly string[]).includes(verb)) {
    return `setup "${action}": ${verb || "(nothing)"} is not a setup action (${SETUP_VERBS.join(", ")})`;
  }
  const regex = /^(?:[a-z]+:)?\/(.+)\/([a-z]*)$/.exec(rest);
  if (regex) {
    try {
      new RegExp(regex[1] ?? "", regex[2]);
    } catch (error) {
      return `setup "${action}": ${(error as Error).message}`;
    }
  }
  switch (verb) {
    case "tap":
    case "hold":
    case "down":
    case "scroll":
    case "until":
    case "press":
    case "hover":
    case "pick":
      return rest.trim() === ""
        ? `setup "${action}": ${verb} names nothing`
        : null;
    case "fill":
    case "select":
      return value === undefined
        ? `setup "${action}": write ${verb} <label> = <${verb === "fill" ? "text" : "option"}>`
        : null;
    case "drag":
      return DRAG_PATTERN.test(rest.trim())
        ? null
        : `setup "${action}": drag takes a count of files, and onto <name> for one zone`;
    case "choose":
      return chosenFile(rest) === null
        ? `setup "${action}": choose takes a file of packages/board-harness/assets`
        : null;
    case "wait":
      return /^\d+$/.test(rest.trim())
        ? null
        : `setup "${action}": wait takes a number of ms`;
    case "goto":
      if (!rest.trim().startsWith("/"))
        return `setup "${action}": goto takes a path starting with /`;
      return placeholderProblem(rest);
    case "motion":
      return rest.trim() === "reduce"
        ? null
        : `setup "${action}": motion takes reduce`;
    case "offline":
      return rest.trim() === ""
        ? null
        : `setup "${action}": offline takes nothing`;
    case "camera":
      return (CAMERA_MODES as readonly string[]).includes(rest.trim())
        ? null
        : `setup "${action}": camera takes ${CAMERA_MODES.join(", ")}`;
    case "geolocation":
      return rest.trim() === "deny" || GEO_POINT.test(rest.trim())
        ? null
        : `setup "${action}": geolocation takes deny, or <lat>,<lng>`;
    case "ai": {
      const words = rest.trim().split(/\s+/);
      if (words.length === 1 && words[0] === "off") return null;
      if (words[0] === "scenario" && words.length === 2) {
        const names = aiScenarioNames();
        return names.includes(words[1] ?? "")
          ? null
          : `setup "${action}": no ai scenario ${words[1]} (${names.join(", ")})`;
      }
      return `setup "${action}": ai takes off, or scenario <name>`;
    }
    case "api":
      return [...API_MODES, HOLD_WRITES].includes(rest.trim())
        ? null
        : `setup "${action}": api takes ${[...API_MODES, HOLD_WRITES].join(", ")}`;
    case "network":
      return rest.trim() === "offline"
        ? null
        : `setup "${action}": network takes offline`;
    case "storage":
    case "cookie": {
      const { label: key } = parseAction(action);
      if (value === undefined || key === "")
        return `setup "${action}": write ${verb} <${verb === "cookie" ? "name" : "key"}> = <value>`;
      return placeholderProblem(value);
    }
    default:
      return null;
  }
}

/** A step in a file name: the state's name in lower-case words joined by `-`. */
export function stepSlug(step: string): string {
  return (
    step
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "state"
  );
}

/** `Shell-Me "Me loading"`: a step in a message and the report. */
export const stepLabel = (code: string, step: string): string =>
  `${code} "${step}"`;

const FIELDS = new Set([
  "board",
  "step",
  "route",
  "why",
  "viewport",
  "theme",
  "prop",
  "props",
  "fixture",
  "setup",
  "user",
  "signedOut",
  "writes",
  "frame",
  "owner",
]);

const TOP_FIELDS = new Set(["steps", "fixtureClock"]);

/** An ISO local date-time, no zone: the browser reads it in its own zone, as the boards do. */
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function fixtureClockProblem(value: unknown): string | null {
  if (value === undefined) return null;
  if (
    typeof value !== "string" ||
    !LOCAL_DATE_TIME.test(value) ||
    Number.isNaN(Date.parse(value))
  )
    return `fixtureClock is a local ISO date-time like ${DEFAULT_FIXTURE_CLOCK}, not ${JSON.stringify(value)}`;
  return null;
}

/** The manifest's `fixtureClock` (MC-clock), or the boards' day when it names none. */
export function manifestFixtureClock(text: string): string {
  const value = (JSON.parse(text) as { fixtureClock?: unknown }).fixtureClock;
  if (value === undefined) return DEFAULT_FIXTURE_CLOCK;
  const problem = fixtureClockProblem(value);
  if (problem !== null) throw new ManifestError([problem]);
  return value as string;
}

/**
 * The manifest file's entries. Every problem in every entry is collected, each as
 * `<name> steps[<i>]: <problem>`, and thrown together as a ManifestError.
 */
export function parseManifest(
  text: string,
  name = "manifest.json",
): ManifestEntry[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new ManifestError([
      `${name}: not JSON (${(error as Error).message})`,
    ]);
  }
  const steps = (json as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps))
    throw new ManifestError([`${name}: expected { "steps": [ … ] }`]);
  const problems: string[] = [];
  for (const key of Object.keys(json as object))
    if (!TOP_FIELDS.has(key))
      problems.push(`${name}: unknown top-level field "${key}"`);
  const clock = fixtureClockProblem(
    (json as { fixtureClock?: unknown }).fixtureClock,
  );
  if (clock !== null) problems.push(`${name}: ${clock}`);
  const seen = new Set<string>();
  const entries: ManifestEntry[] = [];
  steps.forEach((value: unknown, index) => {
    const where = `${name} steps[${index}]`;
    const bad = (p: string) => problems.push(`${where}: ${p}`);
    const before = problems.length;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      bad("an entry is an object");
      return;
    }
    const raw = value as Record<string, unknown>;
    for (const key of Object.keys(raw)) {
      if (key === "gestures")
        bad("gestures is a Fettle health field this harness does not run");
      else if (!FIELDS.has(key)) bad(`unknown field "${key}"`);
    }
    if (typeof raw.board !== "string" || raw.board === "") bad("no board");
    if (typeof raw.step !== "string" || raw.step.trim() === "")
      bad("step is a state's name, as the board's options spell it");
    const route = raw.route;
    if (route === undefined)
      bad("no route (write null for a step no route can show)");
    else if (route !== null) {
      if (typeof route !== "string" || !route.startsWith("/"))
        bad(`a route starts with /, not ${JSON.stringify(route)}`);
      else {
        const p = placeholderProblem(route);
        if (p !== null) bad(p);
      }
    }
    if (
      raw.why !== undefined &&
      (route !== null || typeof raw.why !== "string" || raw.why.trim() === "")
    )
      bad("why says what keeps a step at route: null, and goes with no other");
    if (raw.viewport !== "phone" && raw.viewport !== "desktop")
      bad(`viewport is phone or desktop, not "${String(raw.viewport)}"`);
    if (
      raw.theme !== undefined &&
      raw.theme !== "dark" &&
      raw.theme !== "light"
    )
      bad(
        `theme is dark or light, or left out, not ${JSON.stringify(raw.theme)}`,
      );
    if (
      raw.prop !== undefined &&
      (typeof raw.prop !== "string" || raw.prop === "")
    )
      bad("prop names a prop");
    if (
      raw.props !== undefined &&
      (typeof raw.props !== "object" ||
        raw.props === null ||
        Array.isArray(raw.props))
    )
      bad("props is an object of prop values");
    if (typeof raw.fixture !== "string" || raw.fixture === "")
      bad("no fixture (a name from bun run dev:fixture --list)");
    if (
      raw.user !== undefined &&
      (typeof raw.user !== "string" || raw.user === "")
    )
      bad("user is a user key of the fixture");
    if (raw.owner !== undefined && typeof raw.owner !== "string")
      bad("owner is a string");
    const setup = raw.setup ?? [];
    if (!Array.isArray(setup)) bad("setup is a list of actions");
    else
      for (const action of setup) {
        const p = setupProblem(action);
        if (p !== null) bad(p);
      }
    if (raw.signedOut !== undefined && raw.signedOut !== true)
      bad("signedOut is true, or left out");
    if (raw.signedOut === true && raw.user !== undefined)
      bad("a signedOut step has no user");
    if (raw.writes !== undefined && raw.writes !== true)
      bad("writes is true, or left out");
    if (raw.frame !== undefined && raw.frame !== "full")
      bad('frame is "full", or left out');
    if (
      route === null &&
      ((Array.isArray(setup) && setup.length > 0) ||
        raw.writes !== undefined ||
        raw.frame !== undefined)
    )
      bad(
        "a board only step (route: null) is never shot: it takes no setup, writes or frame",
      );
    if (typeof raw.board === "string" && typeof raw.step === "string") {
      const key = `${raw.board}\u0000${raw.step}`;
      if (seen.has(key)) bad(`${raw.board} "${raw.step}" is listed twice`);
      seen.add(key);
    }
    if (problems.length > before) return;
    entries.push({
      index,
      board: raw.board as string,
      step: raw.step as string,
      route: route as string | null,
      ...(typeof raw.why === "string" ? { why: raw.why } : {}),
      viewport: raw.viewport as Viewport,
      ...(raw.theme !== undefined ? { theme: raw.theme as Theme } : {}),
      ...(raw.prop !== undefined ? { prop: raw.prop as string } : {}),
      ...(raw.props !== undefined
        ? { props: raw.props as Record<string, unknown> }
        : {}),
      fixture: raw.fixture as string,
      setup: setup as string[],
      ...(raw.user !== undefined ? { user: raw.user as string } : {}),
      ...(raw.signedOut === true ? { signedOut: true as const } : {}),
      ...(raw.writes === true ? { writes: true as const } : {}),
      ...(raw.frame === "full" ? { fullFrame: true as const } : {}),
      ...(typeof raw.owner === "string" ? { owner: raw.owner } : {}),
    });
  });
  if (problems.length > 0) throw new ManifestError(problems);
  return entries;
}

/** A board's props: the `data-props` JSON of its `data-dc-script`, or null on a board with none. */
export function boardProps(html: string): Record<string, unknown> | null {
  const tag =
    /<script\b(?=[^>]*\bdata-dc-script\b)[^>]*\bdata-props=(?:'([^']*)'|"([^"]*)")[^>]*>/.exec(
      html,
    );
  if (tag === null) return null;
  const decoded = (tag[1] ?? tag[2] ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  try {
    return JSON.parse(decoded) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`its data-props is not JSON (${(error as Error).message})`);
  }
}

/** One board under the boards dir: its stem (the output code) and paths. */
export interface BoardFile {
  readonly code: string;
  readonly path: string;
  /** Relative to the boards dir, with `/`. */
  readonly rel: string;
}

/**
 * Every `.dc.html` under `dir`, recursing, by stem. Two boards with one stem are an error: the stem
 * is the output code (L20), and two would write each other's files.
 */
export function discoverBoards(dir: string): Map<string, BoardFile> {
  const boards = new Map<string, BoardFile>();
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".dc.html")) {
        const code = name.slice(0, -".dc.html".length);
        const rel = relative(dir, path).split("\\").join("/");
        const twin = boards.get(code);
        if (twin)
          throw new Error(
            `two boards share the stem ${code}: ${twin.rel} and ${rel}; stems are unique (L20)`,
          );
        boards.set(code, { code, path, rel });
      }
    }
  };
  walk(dir);
  return boards;
}

/** The parts of a board the checks read. */
export interface BoardInfo {
  readonly props: BoardProps | null;
}

/** What `checkManifest` checks the entries against. */
export interface CheckContext {
  /** Board stem → its props (null when it has none). */
  readonly boards: ReadonlyMap<string, BoardInfo>;
  /** The fixtures `dev:fixture --list` names, with their user keys; undefined when unknown (skipped). */
  readonly fixtures?: ReadonlyMap<string, readonly string[] | null>;
}

/**
 * The entries' problems against the boards and the fixtures, each `<name> steps[<i>]: …`: an
 * unknown board, a board with no state prop, an unknown state, a viewport the frame disagrees with,
 * a theme the board does not draw, an unknown fixture, an unknown user.
 */
export function checkManifest(
  entries: readonly ManifestEntry[],
  ctx: CheckContext,
  name = "manifest.json",
): string[] {
  const problems: string[] = [];
  for (const e of entries) {
    const bad = (p: string) => problems.push(`${name} steps[${e.index}]: ${p}`);
    const board = ctx.boards.get(e.board);
    if (board === undefined) {
      bad(
        `unknown board "${e.board}" (no ${e.board}.dc.html under the boards dir)`,
      );
    } else if (board.props === null) {
      bad(`board ${e.board} has no data-dc-script with data-props`);
    } else {
      const prop = stateProp(board.props, e);
      if (prop === null) {
        bad(
          e.prop === undefined
            ? `board ${e.board} has no start, show or state enum: name its state prop with "prop"`
            : `board ${e.board} has no enum prop "${e.prop}"`,
        );
      } else {
        const options = (board.props[prop] as { options: readonly string[] })
          .options;
        if (!options.includes(e.step)) {
          bad(
            `unknown state "${e.step}" on ${e.board} (its ${prop} draws ${options.map((o) => `"${o}"`).join(", ")})`,
          );
        }
      }
      const width = e.props?.width;
      const preview = board.props.$preview as { width?: unknown } | undefined;
      const w =
        typeof width === "number"
          ? width
          : typeof preview?.width === "number"
            ? preview.width
            : 390;
      const frameViewport: Viewport = w >= 900 ? "desktop" : "phone";
      if (frameViewport !== e.viewport) {
        bad(
          `viewport says ${e.viewport}, but ${e.board}'s frame is ${w} wide (${frameViewport})`,
        );
      }
      if (e.theme !== undefined && isEnum(board.props.theme)) {
        if (!board.props.theme.options.includes(e.theme))
          bad(`${e.board} draws no ${e.theme} theme`);
      }
    }
    if (ctx.fixtures !== undefined) {
      const users = ctx.fixtures.get(e.fixture);
      if (!ctx.fixtures.has(e.fixture)) {
        bad(
          `unknown fixture "${e.fixture}" (bun run dev:fixture --list names ${[...ctx.fixtures.keys()].join(", ") || "none"})`,
        );
      } else if (e.user !== undefined && users && !users.includes(e.user)) {
        bad(
          `unknown user "${e.user}" in fixture ${e.fixture} (it has ${users.join(", ")})`,
        );
      }
    }
  }
  return problems;
}
