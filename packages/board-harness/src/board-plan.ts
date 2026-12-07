// Ported from node-red-config tools/review-harness/board-plan.mjs (the pure half of board-shot).
//
// No browser, no files, no network: board-shot hands in what it read and acts on what comes back.
//
//   planFromManifest   the checked manifest → one plan entry per board step (route, viewport, frame,
//                      fixture, user, setup), and the board-only steps
//   orderSteps         grouped by fixture in first-seen order; a setup that may write runs last in
//                      its group, so the read-only steps share one application of the fixture
//   parseTap / rankNames / closestName / describeFailure / parseAriaSnapshot   the setup vocabulary
//   fixtureList        `bun run dev:fixture --list --json`, or a `--fixtures` file
//
// Dropped from Fettle: chunking and lanes (`chunkSteps`, `laneJobs`, `laneRefusal`: run-slot and
// spec-lanes), the health placeholders and pickers (cast.ts resolves ours), clock and push
// fixtures, and the `.next` staleness checks (they restarted a host dev server, which AGENTS.md
// forbids).
import { type BoardProps, frameOf, stateProp } from "./board-rules.ts";
import {
  type ManifestEntry,
  parseAction,
  stepLabel,
  type Theme,
  type Viewport,
} from "./manifest.ts";

/** One board step, resolved against its board. */
export interface PlanStep {
  readonly code: string;
  /** The board file's path. */
  readonly file: string;
  readonly step: string;
  readonly label: string;
  readonly index: number;
  readonly route: string | null;
  readonly viewport: Viewport;
  /** The themes to shoot: the entry's one, else every theme the board draws, light first. */
  readonly themes: readonly Theme[];
  readonly prop: string;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly frame: { readonly width: number; readonly height: number };
  readonly fixture: string;
  readonly user?: string;
  /** Shot with no session (MC-manifest `signedOut`). */
  readonly signedOut?: true;
  readonly setup: readonly string[];
  readonly writes?: true;
  readonly fullFrame?: true;
  readonly owner?: string;
}

/** The order themes are shot in: light first, so the text and outline are the light theme's. */
export const THEME_ORDER: readonly Theme[] = ["light", "dark"];

/** The themes a board draws (its `theme` enum), light first; `dark` alone when it has none. */
export function boardThemes(props: BoardProps): Theme[] {
  const t = props.theme as { editor?: unknown; options?: unknown } | undefined;
  if (t?.editor !== "enum" || !Array.isArray(t.options)) return ["dark"];
  return THEME_ORDER.filter((x) => (t.options as unknown[]).includes(x));
}

/**
 * The plan: one entry per manifest step whose board is known, filtered by `board` (a prefix of the
 * stem) and `owner`. `boards` maps each stem to its file and props. Entries the manifest check
 * already refused are not here: run checkManifest first.
 */
export function planFromManifest(
  entries: readonly ManifestEntry[],
  boards: ReadonlyMap<string, { path: string; props: BoardProps }>,
  { board, owner }: { board?: string; owner?: string } = {},
): PlanStep[] {
  const out: PlanStep[] = [];
  for (const e of entries) {
    if (board !== undefined && !e.board.startsWith(board)) continue;
    if (owner !== undefined && e.owner !== owner) continue;
    const b = boards.get(e.board);
    if (b === undefined) continue;
    const prop = stateProp(b.props, e);
    if (prop === null) continue;
    const { width, height } = frameOf(b.props, e);
    out.push({
      code: e.board,
      file: b.path,
      step: e.step,
      label: stepLabel(e.board, e.step),
      index: e.index,
      route: e.route,
      viewport: e.viewport,
      themes: e.theme !== undefined ? [e.theme] : boardThemes(b.props),
      prop,
      ...(e.props !== undefined ? { props: e.props } : {}),
      frame: { width, height },
      fixture: e.fixture,
      ...(e.user !== undefined ? { user: e.user } : {}),
      ...(e.signedOut ? { signedOut: true as const } : {}),
      setup: e.setup,
      ...(e.writes ? { writes: true as const } : {}),
      ...(e.fullFrame ? { fullFrame: true as const } : {}),
      ...(e.owner !== undefined ? { owner: e.owner } : {}),
    });
  }
  return out;
}

const WRITING_VERBS = new Set(["tap", "hold", "fill", "select", "press"]);

/** Could this action write? Taps, holds, fills, selects and keys can; waits, scrolls and goto cannot. */
export function actionMayWrite(action: string): boolean {
  return WRITING_VERBS.has(parseAction(action).verb);
}

/** Grouped by fixture in first-seen order; in a group, setups that may write last. */
export function orderSteps<
  T extends { fixture: string; setup: readonly string[] },
>(steps: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const s of steps) {
    const g = groups.get(s.fixture) ?? [];
    g.push(s);
    groups.set(s.fixture, g);
  }
  return [...groups.values()].flatMap((g) => [
    ...g.filter((s) => !s.setup.some(actionMayWrite)),
    ...g.filter((s) => s.setup.some(actionMayWrite)),
  ]);
}

/* ── setup vocabulary ──────────────────────────────────────────────────────────────────── */

export const TAP_ROLE_PREFIX =
  /^(button|link|tab|menuitem|menuitemradio|menuitemcheckbox|checkbox|radio|option|switch|combobox):(.+)$/s;

export type Tap =
  | { kind: "regex"; re: RegExp; role?: string }
  | { kind: "loose" | "exact"; text: string; role?: string };

/**
 * `tap <name>` exact, `tap ~<text>` starts with or contains, `tap /<regex>/<flags>`; any of them
 * after `<role>:` (`tap link:/^Barolo/`) means only a control of that role.
 */
export function parseTap(rest: string): Tap {
  const roled = TAP_ROLE_PREFIX.exec(rest);
  if (roled) return { ...parseTap(roled[2] ?? ""), role: roled[1] ?? "" };
  const re = /^\/(.+)\/([a-z]*)$/.exec(rest);
  if (re) return { kind: "regex", re: new RegExp(re[1] ?? "", re[2]) };
  if (rest.startsWith("~"))
    return { kind: "loose", text: rest.slice(1).trim() };
  return { kind: "exact", text: rest };
}

export interface Named {
  readonly role: string;
  readonly name: string;
}

/**
 * Every one of `all` a tap means, best first: for a regex, page order; for an exact tap, that name;
 * for a loose tap, the name itself, then names starting with the text, then names containing it.
 */
export function rankNames(tap: Tap, all: readonly Named[]): Named[] {
  const candidates =
    tap.role === undefined ? all : all.filter((c) => c.role === tap.role);
  const seen = new Set<string>();
  const out: Named[] = [];
  const add = (list: readonly Named[]) => {
    for (const c of list) {
      const key = `${c.role}\u0000${c.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(c);
      }
    }
  };
  if (tap.kind === "regex") add(candidates.filter((c) => tap.re.test(c.name)));
  else if (tap.kind === "exact")
    add(candidates.filter((c) => c.name === tap.text));
  else {
    const t = tap.text.toLowerCase();
    add(candidates.filter((c) => c.name.toLowerCase() === t));
    add(candidates.filter((c) => c.name.toLowerCase().startsWith(t)));
    add(candidates.filter((c) => c.name.toLowerCase().includes(t)));
  }
  return out;
}

/** The first of `candidates` a tap means, or null. */
export function matchName(
  tap: Tap,
  candidates: readonly Named[],
): Named | null {
  return rankNames(tap, candidates)[0] ?? null;
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const here = row[j] ?? 0;
      row[j] = Math.min(
        here + 1,
        (row[j - 1] ?? 0) + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = here;
    }
  }
  return row[b.length] ?? 0;
}

/** The name most like `text`, ignoring case and the digits a count carries; null when none is near. */
export function closestName(
  text: string,
  names: readonly string[],
): string | null {
  const norm = (s: string) => s.toLowerCase().replace(/\d+/g, "#");
  const t = norm(text);
  let best: string | null = null;
  let score = Number.POSITIVE_INFINITY;
  for (const name of new Set(names)) {
    if (name === "") continue;
    const n = norm(name);
    const d = distance(t, n) / Math.max(t.length, n.length);
    if (d < score) {
      score = d;
      best = name;
    }
  }
  return score <= 0.6 ? best : null;
}

/** `Shell-Me "Settings": tap "Sign out": no element named that (closest: "Sign Out")`. */
export function describeFailure(
  step: { label: string },
  action: string,
  problem: string,
  closest?: string | null,
): string {
  const { verb, rest } = parseAction(action);
  return `${step.label}: ${verb} "${rest}": ${problem}${closest ? ` (closest: "${closest}")` : ""}`;
}

/** A YAML scalar's text: single-quoted (`''` is a quote), double-quoted (JSON escapes), or plain. */
function unquoteYaml(item: string): string {
  if (item.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'/.exec(item);
    return m ? (m[1] ?? "").replaceAll("''", "'") : item;
  }
  if (item.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"/.exec(item);
    try {
      return m ? (JSON.parse(`"${m[1]}"`) as string) : item;
    } catch {
      return item;
    }
  }
  return item;
}

/** Playwright's `ariaSnapshot()` YAML → [{ role, name }] for every named node, in page order. */
export function parseAriaSnapshot(yaml: string): Named[] {
  const out: Named[] = [];
  for (const line of yaml.split("\n")) {
    const item = /^\s*-\s+(.*)$/.exec(line)?.[1];
    if (item === undefined) continue;
    const m = /^([a-z]+)\s+"((?:[^"\\]|\\.)*)"/.exec(unquoteYaml(item));
    if (m)
      out.push({
        role: m[1] ?? "",
        name: (m[2] ?? "").replace(/\\(.)/g, "$1"),
      });
  }
  return out;
}

/* ── fixtures ──────────────────────────────────────────────────────────────────────────── */

/**
 * Fixture names and their user keys, from `bun run dev:fixture --list --json`
 * (`[{ name, line, users }]`, users as keys or `{ key, email }`), or from a `--fixtures` file in the
 * same shape, a JSON list of names, or one name per line. A fixture whose users are not given maps
 * to null.
 */
export function fixtureList(
  text: string,
): Map<string, readonly { key: string; email?: string }[] | null> {
  const out = new Map<
    string,
    readonly { key: string; email?: string }[] | null
  >();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    for (const line of text.split("\n")) {
      const name = /^([a-z0-9][a-z0-9-]*)(\s|$)/.exec(line.trim())?.[1];
      if (name) out.set(name, null);
    }
    return out;
  }
  if (!Array.isArray(json)) throw new Error("a fixture list is a JSON list");
  for (const f of json) {
    if (typeof f === "string") out.set(f, null);
    else if (f && typeof f === "object" && typeof f.name === "string") {
      const users = Array.isArray(f.users)
        ? (f.users as unknown[]).flatMap((u) =>
            typeof u === "string"
              ? [{ key: u }]
              : u &&
                  typeof u === "object" &&
                  typeof (u as { key?: unknown }).key === "string"
                ? [
                    {
                      key: (u as { key: string }).key,
                      ...(typeof (u as { email?: unknown }).email === "string"
                        ? { email: (u as { email: string }).email }
                        : {}),
                    },
                  ]
                : [],
          )
        : null;
      out.set(f.name, users);
    } else throw new Error(`cannot read fixture ${JSON.stringify(f)}`);
  }
  return out;
}

/** The user a step signs in as (L10): its own, else `me`, else `test` on a fixture without `me`. */
export function userOf(
  step: { user?: string },
  users: readonly { key: string }[] | null | undefined,
): string {
  if (step.user !== undefined) return step.user;
  if (users && !users.some((u) => u.key === "me")) return "test";
  return users ? "me" : "test";
}
