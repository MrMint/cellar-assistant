#!/usr/bin/env node
// Ported from node-red-config tools/review-harness/board-shot.mjs.
//
// board-shot: renders design-board states to PNGs, shoots the app's routes in each state, and puts
// the two side by side, all from one manifest (manifest.ts's header has its grammar).
//
//   board-shot check  --manifest FILE [--boards DIR] [--fixtures FILE]
//   board-shot boards --manifest FILE [--boards DIR] [--out DIR] [--board PREFIX] [--owner ID]
//                     [--fixtures FILE] [--scale 1|2] [--fresh]
//   board-shot routes --manifest FILE [--boards DIR] [--out DIR] [--base-url URL] [--board PREFIX]
//                     [--owner ID] [--fixtures FILE] [--no-fixture [--cast FILE]]
//   board-shot pairs  [--out DIR]
//
// --boards defaults to the manifest's folder; --out to `<worktree>/.review/boards`. Each command
// reads and checks the manifest first: an unknown board, state, fixture or user, or a malformed
// setup, is an error naming the entry's index, and nothing is shot.
//
// BOARDS. Every step in each theme the board draws (its `theme` enum, light first), or the entry's
// `theme`, rendered by dc-board.ts (the board's own script, no runtime) at its `$preview` size with
// the state prop set to the step and every other prop at its default or the entry's `props`.
// Reduced motion on, fonts and images loaded. The boards dir is served as given over a loopback
// port, and each state's page sits beside its board, so `./support.js` and the board's other
// relative files resolve. An unchanged frame is copied from the shot cache (shot-cache.ts).
//
// ROUTES. Steps grouped by fixture. Before a group: `bun run dev:fixture <name>`, then
// `bun run dev:fixture --export-cast` for its cast (L11). Each step signs in as its user (L10), its
// route's placeholders filled from the cast (cast.ts), its setup run (step-run.ts), and is shot at
// the board frame's size in each theme: one load, shot light, switched to the dark scheme on the same
// page, shot again (a setup ending on a wait or until gets a load per theme). A setup that wrote
// re-applies the fixture before the next step; on a step not marked `writes` it is reported as
// "setup wrote". `--no-fixture` shoots what the database holds, with placeholders from `--cast`.
// A fixture run against :3003 is refused (L9). The base URL defaults to this worktree's web port;
// with nothing listening there the run stops, naming `bun run dev:client` and `bun run dev`.
//
// PAIRS. One PNG per step, a row per theme: the board frame left, the route shot right.
//
// Output (MC-shot-out), under --out:
//   frames/<code>.<step>.<theme>.png       frames/<code>.<step>.outline.json    frames/<code>.<step>.text.txt
//   routes/<code>.<step>.<theme>.png       routes/<code>.<step>.outline.json    routes/<code>.<step>.text.txt
//   pairs/<code>.<step>.png                report.json (every path)
// <code> is the board's full file stem (L20), <step> the state's name as a slug. The outline and
// the text are per step, read in the light theme (the only theme, on a one-theme step).
//
// Dropped from Fettle (each runs a host `bun run dev` / `next build`, which AGENTS.md forbids, or
// is health-only): spec-lanes and `--lanes`, prod.mjs and `--url` review builds, vclock, run-slot
// chunking and `--budget`, `.next` clearing and the dev-server restart, step boards (`figure.step`),
// and the health verbs (L13).
//
// Exit: 0 written, 1 a problem with the manifest or a step that could not be done, 2 on usage.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import {
  dirname,
  extname,
  join,
  normalize,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "playwright";
import {
  fixtureList,
  orderSteps,
  type PlanStep,
  planFromManifest,
  userOf,
} from "./board-plan.ts";
import type { BoardProps } from "./board-rules.ts";
import { type Cast, fillPlaceholders, parseCast } from "./cast.ts";
import { type Board, loadBoard, renderFor } from "./dc-board.ts";
import { CONTEXT_PERMISSIONS, launchOptions } from "./fake-camera.ts";
import {
  closePage,
  firstLine,
  pngSize,
  redact,
  SHOT_OPTIONS,
  settle,
} from "./lib.ts";
import {
  boardProps,
  checkManifest,
  discoverBoards,
  ManifestError,
  manifestFixtureClock,
  parseManifest,
  stepSlug,
  type Theme,
} from "./manifest.ts";
import {
  answers,
  applyFixture,
  defaultBaseUrl,
  listFixtures,
  nothingListening,
  refusal,
  SEEDED_EMAILS,
  signIn,
  statePath,
  worktreeRoot,
} from "./session.ts";
import {
  boardHash,
  frameKey,
  harnessHash,
  openCache,
  reuseDecision,
  takenWords,
} from "./shot-cache.ts";
import { endsOnWait, reachStep, StepError } from "./step-run.ts";
import { setFixtureClock } from "./stubs.ts";

const SRC = dirname(fileURLToPath(import.meta.url));

const USAGE = `usage: board-shot check  --manifest FILE [--boards DIR] [--fixtures FILE]
       board-shot boards --manifest FILE [--boards DIR] [--out DIR] [--board PREFIX] [--owner ID] [--fixtures FILE] [--scale 1|2] [--fresh]
       board-shot routes --manifest FILE [--boards DIR] [--out DIR] [--base-url URL] [--board PREFIX] [--owner ID] [--fixtures FILE] [--no-fixture [--cast FILE]]
       board-shot pairs  [--out DIR]`;

/* ── outline ───────────────────────────────────────────────────────────────────────────── */

/** One outline line: a labelled region, heading or control. */
export interface OutlineNode {
  role: string;
  name: string;
  level?: number;
}

/**
 * Plain JavaScript run in the board or in a route's page: the outline of one frame. What nobody
 * can see or hear is left out (display none, `hidden`, `aria-hidden`, `inert`); a visually hidden
 * label stays, as it does in the accessibility tree. Boards and routes share it (MC-shot-out).
 */
export function outlineOf(frame: Element): OutlineNode[] {
  const text = (el: Element) =>
    ((el as HTMLElement).innerText ?? el.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  const INPUT_ROLE: Record<string, string> = {
    checkbox: "checkbox",
    radio: "radio",
    range: "slider",
    number: "spinbutton",
    search: "searchbox",
    button: "button",
    submit: "button",
    reset: "button",
    image: "button",
  };
  const inputRole = (el: Element) =>
    INPUT_ROLE[(el.getAttribute("type") ?? "text").toLowerCase()] ?? "textbox";
  const out: OutlineNode[] = [];
  for (const el of frame.querySelectorAll(
    "section[aria-label], nav, header, footer, [role], h1, h2, h3, h4, h5, h6, button, a, input, select, textarea",
  )) {
    if (
      el.closest('[aria-hidden="true"], [hidden], [inert]') ||
      (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true }))
    )
      continue;
    const tag = el.tagName.toLowerCase();
    const heading = /^h\d$/.test(tag);
    const role =
      el.getAttribute("role") ??
      (heading
        ? "heading"
        : tag === "a"
          ? "link"
          : tag === "section"
            ? "region"
            : tag === "input"
              ? inputRole(el)
              : tag === "textarea"
                ? "textbox"
                : tag);
    const name =
      el.getAttribute("aria-label") ??
      (["region", "nav", "header", "footer"].includes(role) ? "" : text(el));
    out.push({ role, name, ...(heading ? { level: Number(tag[1]) } : {}) });
  }
  return out;
}

/** Plain JavaScript: a state's frame, the `.fx` root or the first element. */
const stateFrame = () =>
  document.querySelector(".fx") ??
  document.body.firstElementChild ??
  document.body;

/* ── serving the boards dir ────────────────────────────────────────────────────────────── */

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Serves `dir` read-only on a loopback port, nothing outside it, plus generated pages: `pages` maps a
 * URL path to its HTML, so a state's page can sit beside its board.
 */
export async function serve(
  dir: string,
  pages: Map<string, string> = new Map(),
): Promise<{
  base: string;
  pages: Map<string, string>;
  close: () => Promise<void>;
}> {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(
      new URL(req.url ?? "/", "http://x").pathname,
    );
    const generated = pages.get(pathname);
    if (generated !== undefined) {
      res.writeHead(200, { "content-type": TYPES[".html"] ?? "text/html" });
      res.end(generated);
      return;
    }
    const path = normalize(join(root, pathname));
    if (!path.startsWith(root + sep) || !existsSync(path)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = readFileSync(path);
      res.writeHead(200, {
        "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  const port =
    typeof address === "object" && address !== null ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    pages,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

/* ── layout and report ─────────────────────────────────────────────────────────────────── */

export interface Layout {
  out: string;
  frames: string;
  routes: string;
  pairs: string;
  report: string;
}

export function layout(out: string): Layout {
  return {
    out,
    frames: join(out, "frames"),
    routes: join(out, "routes"),
    pairs: join(out, "pairs"),
    report: join(out, "report.json"),
  };
}

type Step = Pick<PlanStep, "code" | "step">;
export const framePng = (L: Layout, s: Step, theme: Theme) =>
  join(L.frames, `${s.code}.${stepSlug(s.step)}.${theme}.png`);
export const frameOutline = (L: Layout, s: Step) =>
  join(L.frames, `${s.code}.${stepSlug(s.step)}.outline.json`);
export const frameText = (L: Layout, s: Step) =>
  join(L.frames, `${s.code}.${stepSlug(s.step)}.text.txt`);
export const routePng = (L: Layout, s: Step, theme: Theme) =>
  join(L.routes, `${s.code}.${stepSlug(s.step)}.${theme}.png`);
export const routeOutline = (L: Layout, s: Step) =>
  join(L.routes, `${s.code}.${stepSlug(s.step)}.outline.json`);
export const routeText = (L: Layout, s: Step) =>
  join(L.routes, `${s.code}.${stepSlug(s.step)}.text.txt`);
export const pairPng = (L: Layout, s: Step) =>
  join(L.pairs, `${s.code}.${stepSlug(s.step)}.png`);

export interface Shot {
  theme: Theme;
  status: "shot" | "failed";
  out: string;
  problem?: string;
  note?: string;
  reused: boolean;
  shotAt?: string;
  setupWrote?: true;
}

export interface ReportStep {
  label: string;
  code: string;
  step: string;
  board: string;
  route: string | null;
  viewport: string;
  fixture: string;
  user: string | null;
  frame: { width: number; height: number };
  themes: Theme[];
  frames: Partial<Record<Theme, string>>;
  pair: string | null;
  outline: { board: string | null; route: string | null };
  text: { board: string | null; route: string | null };
  taken: string;
  setupWrote?: true;
  wrotePath?: string | null;
  shots: Shot[];
}

export interface Report {
  manifest: string;
  boards: string;
  board: string | null;
  owner: string | null;
  seconds: number;
  steps: ReportStep[];
  unreachable: { label: string; reason: string }[];
  boardOnly: string[];
  setupWrote: string[];
  wrotePaths: Record<string, string | null>;
  load: string[];
  late: { label: string; theme: string; ms: number }[];
}

/** report.json as it stands under `L`, or null. */
export function readReport(L: Layout): Report | null {
  try {
    return JSON.parse(readFileSync(L.report, "utf8")) as Report;
  } catch {
    return null;
  }
}

/** Writes report.json, with the derived lists (setupWrote, wrotePaths) brought up to date. */
function writeReport(L: Layout, report: Report): void {
  for (const s of report.steps) s.taken = takenWords(s.shots);
  report.setupWrote = report.steps
    .filter((s) => s.setupWrote)
    .map((s) => s.label);
  report.wrotePaths = Object.fromEntries(
    report.steps
      .filter((s) => s.setupWrote)
      .map((s) => [s.label, s.wrotePath ?? null]),
  );
  mkdirSync(L.out, { recursive: true });
  writeFileSync(L.report, `${JSON.stringify(report, null, 1)}\n`);
}

/**
 * `fresh` with what `old` holds for other steps kept (FI2-24): a `--board` run used to replace
 * report.json with its own board's steps, so a second board's run dropped the first's frames and
 * `pairs` found "no board frame". A step in `fresh` wins; `old`'s other steps, and its
 * unreachable, board-only and late rows for them, follow in their old order. A report for
 * another manifest is not merged.
 */
export function mergeReport(old: Report | null, fresh: Report): Report {
  if (old === null || old.manifest !== fresh.manifest) return fresh;
  const here = new Set(fresh.steps.map((s) => s.label));
  for (const s of fresh.boardOnly) here.add(s);
  const other = (label: string) => !here.has(label);
  return {
    ...fresh,
    board: old.board === fresh.board ? fresh.board : null,
    steps: [...fresh.steps, ...old.steps.filter((s) => other(s.label))],
    unreachable: [
      ...fresh.unreachable,
      ...old.unreachable.filter((u) => other(u.label)),
    ],
    boardOnly: [...fresh.boardOnly, ...old.boardOnly.filter(other)],
    late: [...fresh.late, ...old.late.filter((l) => other(l.label))],
  };
}

/** The report for this plan: the one on disk for the same manifest with each step carried over, else fresh. */
function reportFor(L: Layout, run: Loaded, flags: Flags): Report {
  const old = readReport(L);
  return mergeReport(old, planReport(old, run, flags));
}

/** This plan's steps, each carrying what `old` held for it. */
function planReport(old: Report | null, run: Loaded, flags: Flags): Report {
  const same = old !== null && old.manifest === run.manifest;
  const prior = new Map((same ? old.steps : []).map((s) => [s.label, s]));
  const steps = run.plan.map((s): ReportStep => {
    const was = prior.get(s.label);
    return {
      label: s.label,
      code: s.code,
      step: s.step,
      board: relative(run.boardsDir, s.file).split(sep).join("/"),
      route: s.route,
      viewport: s.viewport,
      fixture: s.fixture,
      user: s.route === null ? null : userOf(s, run.fixtures?.get(s.fixture)),
      frame: { ...s.frame },
      themes: [...s.themes],
      frames: was?.frames ?? {},
      pair: was?.pair ?? null,
      outline: was?.outline ?? { board: null, route: null },
      text: was?.text ?? { board: null, route: null },
      taken: was?.taken ?? "not shot",
      ...(was?.setupWrote
        ? { setupWrote: true as const, wrotePath: was.wrotePath ?? null }
        : {}),
      shots: was?.shots ?? [],
    };
  });
  return {
    manifest: run.manifest,
    boards: run.boardsDir,
    board: flags.board ?? null,
    owner: flags.owner ?? null,
    seconds: 0,
    steps,
    unreachable: [],
    boardOnly: run.plan.filter((s) => s.route === null).map((s) => s.label),
    setupWrote: [],
    wrotePaths: {},
    load: [],
    late: [],
  };
}

/* ── loading the manifest ──────────────────────────────────────────────────────────────── */

interface Flags {
  manifest?: string;
  boards?: string;
  out?: string;
  board?: string;
  owner?: string;
  fixtures?: string;
  scale?: string;
  fresh?: boolean;
  "base-url"?: string;
  "no-fixture"?: boolean;
  cast?: string;
  help?: boolean;
}

interface Loaded {
  manifest: string;
  boardsDir: string;
  plan: PlanStep[];
  /** Fixture name → its users; undefined when no list was read. */
  fixtures:
    | Map<string, readonly { key: string; email?: string }[] | null>
    | undefined;
  /** Why the fixtures were not checked, when they were not. */
  fixturesUnchecked: string | null;
}

/** A command's failure: printed, and the exit code. */
class Stop extends Error {
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

/**
 * The manifest, parsed and checked against the boards and the fixtures, as a plan. Throws Stop
 * listing every problem. `needFixtures`: a missing fixture list is an error rather than a note.
 */
export function loadManifest(
  flags: Flags,
  root: string,
  { needFixtures = false } = {},
): Loaded {
  if (!flags.manifest) throw new Stop(`--manifest is required\n${USAGE}`, 2);
  const manifest = resolve(flags.manifest);
  if (!existsSync(manifest)) throw new Stop(`no manifest at ${manifest}`);
  const boardsDir = resolve(flags.boards ?? dirname(manifest));
  if (!existsSync(boardsDir)) throw new Stop(`no boards dir at ${boardsDir}`);
  let entries: ReturnType<typeof parseManifest>;
  try {
    entries = parseManifest(
      readFileSync(manifest, "utf8"),
      relative(root, manifest) || manifest,
    );
  } catch (error) {
    if (error instanceof ManifestError)
      throw new Stop(error.problems.join("\n"));
    throw error;
  }
  let files: ReturnType<typeof discoverBoards>;
  try {
    files = discoverBoards(boardsDir);
  } catch (error) {
    throw new Stop(firstLine(error));
  }
  const infos = new Map<string, { props: BoardProps | null }>();
  const problems: string[] = [];
  for (const e of entries) {
    const f = files.get(e.board);
    if (f === undefined || infos.has(e.board)) continue;
    try {
      infos.set(e.board, { props: boardProps(readFileSync(f.path, "utf8")) });
    } catch (error) {
      problems.push(`${f.rel}: ${firstLine(error)}`);
      infos.set(e.board, { props: null });
    }
  }
  let fixtures: Loaded["fixtures"];
  let fixturesUnchecked: string | null = null;
  try {
    const text = flags.fixtures
      ? readFileSync(resolve(flags.fixtures), "utf8")
      : listFixtures(root);
    fixtures = fixtureList(text);
  } catch (error) {
    fixturesUnchecked = `${firstLine(error)}; pass --fixtures <file> to check fixture names with the stack down`;
    if (needFixtures)
      throw new Stop(`cannot list the fixtures: ${fixturesUnchecked}`);
  }
  const keys =
    fixtures === undefined
      ? undefined
      : new Map(
          [...fixtures].map(([name, users]) => [
            name,
            users === null ? null : users.map((u) => u.key),
          ]),
        );
  problems.push(
    ...checkManifest(
      entries,
      { boards: infos, ...(keys ? { fixtures: keys } : {}) },
      relative(root, manifest) || manifest,
    ),
  );
  if (problems.length > 0) throw new Stop(problems.join("\n"));
  const boards = new Map<string, { path: string; props: BoardProps }>();
  for (const [code, info] of infos) {
    const f = files.get(code);
    if (f && info.props) boards.set(code, { path: f.path, props: info.props });
  }
  const plan = planFromManifest(entries, boards, {
    ...(flags.board !== undefined ? { board: flags.board } : {}),
    ...(flags.owner !== undefined ? { owner: flags.owner } : {}),
  });
  if (flags.board !== undefined && plan.length === 0)
    throw new Stop(`no manifest step on a board starting "${flags.board}"`);
  return { manifest, boardsDir, plan, fixtures, fixturesUnchecked };
}

/* ── boards ────────────────────────────────────────────────────────────────────────────── */

async function boardsCommand(
  flags: Flags,
  root: string,
  L: Layout,
): Promise<number> {
  const run = loadManifest(flags, root);
  if (run.fixturesUnchecked)
    console.log(`board-shot: fixtures not checked (${run.fixturesUnchecked})`);
  const scale = flags.scale === undefined ? 2 : Number(flags.scale);
  if (scale !== 1 && scale !== 2)
    throw new Stop(`--scale takes 1 or 2 (got "${flags.scale}")`, 2);
  const report = reportFor(L, run, flags);
  const started = Date.now();
  mkdirSync(L.frames, { recursive: true });
  // BOARD_SHOT_CACHE moves the cache (the tests keep theirs in a temporary folder).
  const cache = openCache(
    process.env.BOARD_SHOT_CACHE ?? join(root, ".review", "shot-cache"),
  );
  cache.prune();
  const render = harnessHash(SRC);
  const server = await serve(run.boardsDir);
  let browser: Browser | null = null;
  let failures = 0;
  const loaded = new Map<string, Board>();
  try {
    for (const s of run.plan) {
      const r = report.steps.find((x) => x.label === s.label);
      if (r === undefined) continue;
      let board = loaded.get(s.file);
      if (board === undefined) {
        try {
          board = loadBoard(readFileSync(s.file, "utf8"), s.code);
          loaded.set(s.file, board);
        } catch (error) {
          console.error(`   ${s.label}: ${firstLine(error)}`);
          failures++;
          continue;
        }
      }
      const hash = boardHash(s.file);
      r.frames = {};
      for (const theme of s.themes) {
        const png = framePng(L, s, theme);
        const key = frameKey({
          board: hash,
          step: s.step,
          theme,
          props: s.props ?? null,
          scale,
          render,
        });
        const entry = cache.get("frames", key);
        const first = theme === s.themes[0];
        if (
          reuseDecision(entry, { fresh: Boolean(flags.fresh) }).reuse &&
          entry
        ) {
          cache.copyOut("frames", key, png);
          if (first) {
            writeFileSync(
              frameOutline(L, s),
              JSON.stringify(entry.outline ?? [], null, 1),
            );
            writeFileSync(
              frameText(L, s),
              typeof entry.text === "string" ? entry.text : "",
            );
          }
          r.frames[theme] = png;
          console.log(`   ${s.label} ${theme}: unchanged → ${png}`);
          continue;
        }
        try {
          browser ??= await chromium.launch(launchOptions());
          const { outline, text, note } = await renderState(
            browser,
            server,
            run.boardsDir,
            board,
            s,
            theme,
            png,
            scale,
          );
          if (first) {
            writeFileSync(frameOutline(L, s), JSON.stringify(outline, null, 1));
            writeFileSync(frameText(L, s), text);
          }
          cache.put(
            "frames",
            key,
            { status: "shot", ...(first ? { outline, text } : {}) },
            png,
          );
          r.frames[theme] = png;
          console.log(
            `   ${s.label} ${theme}: ${s.frame.width}x${s.frame.height} → ${png}`,
          );
          if (note !== null) console.log(`   ! ${s.label} ${theme}: ${note}`);
        } catch (error) {
          console.error(`   ${s.label} ${theme}: ${firstLine(error)}`);
          failures++;
        }
      }
      r.outline.board = existsSync(frameOutline(L, s))
        ? frameOutline(L, s)
        : null;
      r.text.board = existsSync(frameText(L, s)) ? frameText(L, s) : null;
    }
  } finally {
    await browser?.close();
    await server.close();
  }
  report.seconds = Math.round((Date.now() - started) / 1000);
  writeReport(L, report);
  const planned = new Set(run.plan.map((s) => s.label));
  const frames = report.steps
    .filter((s) => planned.has(s.label))
    .reduce((n, s) => n + Object.keys(s.frames).length, 0);
  console.log(
    `\nboard-shot: ${frames} board frames for ${run.plan.length} steps${failures > 0 ? `, ${failures} failed` : ""}`,
  );
  console.log(`report: ${L.report}`);
  return failures === 0 ? 0 : 1;
}

/** One state in one theme: its page beside its board, shot at the frame's size. */
async function renderState(
  browser: Browser,
  server: Awaited<ReturnType<typeof serve>>,
  boardsDir: string,
  board: Board,
  s: PlanStep,
  theme: Theme,
  png: string,
  scale: number,
): Promise<{ outline: OutlineNode[]; text: string; note: string | null }> {
  const rel = relative(boardsDir, dirname(s.file)).split(sep).filter(Boolean);
  const path = `/${[...rel, `${s.code}.__board-shot__.${stepSlug(s.step)}.${theme}.html`].join("/")}`;
  const { html, note } = renderFor(board, {
    step: s.step,
    theme,
    prop: s.prop,
    ...(s.props ? { props: s.props } : {}),
  });
  server.pages.set(path, html);
  const context = await browser.newContext({
    viewport: { width: s.frame.width, height: s.frame.height },
    deviceScaleFactor: scale,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await page.goto(
      `${server.base}${path.split("/").map(encodeURIComponent).join("/")}`,
      {
        waitUntil: "networkidle",
        timeout: 60_000,
      },
    );
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await settle(page, 200);
    await page.screenshot({ path: png });
    const frame = await page.evaluateHandle(stateFrame);
    const outline = await frame.evaluate(outlineOf);
    const text = await frame.evaluate(
      (el) => (el as HTMLElement).innerText ?? el.textContent ?? "",
    );
    return { outline, text, note };
  } finally {
    server.pages.delete(path);
    await context.close();
  }
}

/* ── routes ────────────────────────────────────────────────────────────────────────────── */

/** How long a page may take to repaint in the other scheme before dark is shot from its own load. */
export const SCHEME_WAIT_MS = 3_000;

/** Turns `page` to `scheme` and waits for the document to say so (`data-theme`, else `color-scheme`). */
async function toScheme(page: Page, scheme: Theme): Promise<boolean> {
  await page.emulateMedia({ colorScheme: scheme });
  const turned = await page
    .waitForFunction(
      (want) => {
        const d = document.documentElement;
        return (d.dataset.theme ?? getComputedStyle(d).colorScheme).includes(
          want,
        );
      },
      scheme,
      { timeout: SCHEME_WAIT_MS, polling: 50 },
    )
    .then(
      () => true,
      () => false,
    );
  if (turned) await settle(page, 200);
  return turned;
}

/** Plain JavaScript run in the page: how far the open sheet's content runs past the screen; null with no sheet. */
function sheetOverflow(): number | null {
  const dialog = [...document.querySelectorAll("[role=dialog]")].at(-1);
  if (!dialog) return null;
  let hidden = 0;
  for (const el of [dialog, ...dialog.querySelectorAll("*")]) {
    if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
    hidden = Math.max(hidden, el.scrollHeight - el.clientHeight);
  }
  const rect = dialog.getBoundingClientRect();
  return Math.max(hidden, Math.ceil(rect.bottom - window.innerHeight), 0);
}

/** The tallest a full-frame shot grows the screen, in CSS px. */
export const FULL_FRAME_MAX = 6_000;

/** A `frame: "full"` step: the screen grows to the open sheet's whole height. Throws with no sheet. */
async function growToSheet(page: Page, label: string): Promise<void> {
  const size = page.viewportSize();
  if (size === null) return;
  let height = size.height;
  for (let i = 0; i < 4; i++) {
    const hidden = await page.evaluate(sheetOverflow);
    if (hidden === null)
      throw new StepError(
        `${label}: frame "full" found no open sheet ([role=dialog]) to measure`,
      );
    if (hidden <= 1 || height >= FULL_FRAME_MAX) break;
    height = Math.min(FULL_FRAME_MAX, height + hidden);
    await page.setViewportSize({ width: size.width, height });
    await settle(page, 200);
  }
}

async function routesCommand(
  flags: Flags,
  root: string,
  L: Layout,
): Promise<number> {
  const noFixture = Boolean(flags["no-fixture"]);
  const base = (flags["base-url"] ?? defaultBaseUrl(root)).replace(/\/+$/, "");
  const refused = refusal(base, { noFixture });
  if (refused !== null) throw new Stop(refused, 2);
  if (flags.cast && !noFixture)
    throw new Stop(
      "--cast goes with --no-fixture; a fixture run exports its own cast",
      2,
    );
  const run = loadManifest(flags, root, { needFixtures: !noFixture });
  if (run.fixturesUnchecked)
    console.log(`board-shot: fixtures not checked (${run.fixturesUnchecked})`);
  if (!(await answers(base))) throw new Stop(nothingListening(base));
  const fixedCast = flags.cast
    ? parseCast(readFileSync(resolve(flags.cast), "utf8"), flags.cast)
    : null;
  const report = reportFor(L, run, flags);
  const started = Date.now();
  mkdirSync(L.routes, { recursive: true });
  const steps = orderSteps(run.plan.filter((s) => s.route !== null));
  console.log(
    `board-shot: ${steps.length} steps to shoot at ${base}${noFixture ? " (--no-fixture)" : ""}`,
  );
  // MC-clock: every route shot runs on the manifest's fixtureClock (the boards' day by default).
  const clock = manifestFixtureClock(readFileSync(run.manifest, "utf8"));
  console.log(`board-shot: fixture clock ${clock}`);
  const browser = await chromium.launch(launchOptions());
  let failures = 0;
  let fixtureNow: string | null = null;
  let dirty = false;
  let cast: Cast | null = fixedCast;
  const signedIn = new Map<string, string>();
  try {
    for (const s of steps) {
      const r = report.steps.find((x) => x.label === s.label);
      if (r === undefined) continue;
      r.shots = [];
      r.outline.route = null;
      r.text.route = null;
      delete r.setupWrote;
      delete r.wrotePath;
      const fail = (problem: string, themes: readonly Theme[] = s.themes) => {
        for (const theme of themes) {
          r.shots.push({
            theme,
            status: "failed",
            out: routePng(L, s, theme),
            problem: redact(problem),
            reused: false,
          });
        }
        console.error(`   ✗ ${redact(problem)}`);
        failures++;
      };
      // The fixture: applied when the group changes or a write dirtied the database.
      if (!noFixture && (fixtureNow !== s.fixture || dirty)) {
        try {
          const t0 = Date.now();
          const castFile = join(
            root,
            ".review",
            "board-harness",
            `cast.${s.fixture}.json`,
          );
          applyFixture(root, s.fixture, castFile);
          cast = parseCast(readFileSync(castFile, "utf8"), castFile);
          console.log(
            `   fixture ${s.fixture} applied (${Math.round((Date.now() - t0) / 1000)} s)`,
          );
          fixtureNow = s.fixture;
          dirty = false;
          signedIn.clear();
        } catch (error) {
          fixtureNow = null;
          fail(`${s.label}: fixture "${s.fixture}": ${firstLine(error)}`);
          continue;
        }
      }
      let state: string | undefined;
      if (s.signedOut === true) {
        r.user = null;
      } else {
        // The session (L10): one sign-in per user per fixture application.
        const listed = run.fixtures?.get(s.fixture) ?? null;
        const user = userOf(s, listed ?? cast?.users ?? null);
        r.user = user;
        const email =
          cast?.users.find((u) => u.key === user)?.email ??
          listed?.find((u) => u.key === user)?.email ??
          SEEDED_EMAILS[user];
        if (email === undefined) {
          fail(
            `${s.label}: no email for user "${user}" (not in the cast, the fixture list, or the seeded accounts)`,
          );
          continue;
        }
        state = statePath(root, noFixture ? "no-fixture" : s.fixture, user);
        if (!signedIn.has(user)) {
          try {
            await signIn(base, email, state);
            signedIn.set(user, state);
          } catch (error) {
            fail(`${s.label}: ${firstLine(error)}`);
            continue;
          }
        }
      }
      let route: string;
      try {
        route = fillPlaceholders(s.route ?? "/", cast);
      } catch (error) {
        fail(`${s.label}: route ${s.route}: ${firstLine(error)}`);
        continue;
      }
      const shoot = await shootStep(browser, s, {
        base,
        route,
        state,
        cast,
        L,
        clock,
      });
      for (const shot of shoot.shots) {
        r.shots.push(shot);
        if (shot.status === "failed") {
          failures++;
          console.error(`   ✗ ${shot.problem}`);
        } else
          console.log(
            `   ${s.label} ${shot.theme} → ${shot.out}${shot.note ? ` (${shot.note})` : ""}`,
          );
      }
      if (shoot.outline) {
        writeFileSync(
          routeOutline(L, s),
          JSON.stringify(shoot.outline, null, 1),
        );
        writeFileSync(routeText(L, s), shoot.text ?? "");
        r.outline.route = routeOutline(L, s);
        r.text.route = routeText(L, s);
      }
      if (shoot.writes > 0) dirty = true;
      if (shoot.writes > 0 && s.writes !== true) {
        r.setupWrote = true;
        r.wrotePath = shoot.firstWrite;
        console.error(
          `   ✗ setup wrote: ${s.label} (first ${shoot.firstWrite ?? "an unknown write"}) on a step not marked "writes": true`,
        );
      }
    }
  } finally {
    await browser.close();
  }
  report.seconds = Math.round((Date.now() - started) / 1000);
  writeReport(L, report);
  const shooting = new Set(steps.map((s) => s.label));
  const shot = report.steps.filter(
    (s) =>
      shooting.has(s.label) &&
      s.shots.length > 0 &&
      s.shots.every((x) => x.status === "shot"),
  ).length;
  // The report keeps other boards' steps (mergeReport); this run answers for its own.
  const wrote = report.setupWrote.filter((label) => shooting.has(label));
  const boardOnly = run.plan.filter((s) => s.route === null).length;
  console.log(
    `\nboard-shot: ${shot} of ${steps.length} steps shot${failures > 0 ? ` · ${failures} failed` : ""}${wrote.length > 0 ? ` · setup wrote on ${wrote.length}` : ""}${boardOnly > 0 ? ` · ${boardOnly} board only` : ""}`,
  );
  console.log(`report: ${L.report}`);
  return failures === 0 && wrote.length === 0 ? 0 : 1;
}

/**
 * One step's route shots. ONE LOAD, BOTH THEMES: reached once in light, shot, switched to the dark
 * scheme on the same page and shot again; a setup ending on a wait or until (its moment keeps
 * playing), or a page that keeps its light scheme, gets a load per theme.
 */
async function shootStep(
  browser: Browser,
  s: PlanStep,
  {
    base,
    route,
    state,
    cast,
    L,
    clock,
  }: {
    base: string;
    route: string;
    state: string | undefined;
    cast: Cast | null;
    L: Layout;
    clock: string;
  },
): Promise<{
  shots: Shot[];
  outline?: OutlineNode[];
  text?: string;
  writes: number;
  firstWrite: string | null;
}> {
  const shots: Shot[] = [];
  let outline: OutlineNode[] | undefined;
  let text: string | undefined;
  let writes = 0;
  let firstWrite: string | null = null;
  const phone = s.viewport === "phone";
  const contextFor = async (theme: Theme): Promise<BrowserContext> => {
    const context = await browser.newContext({
      viewport: { width: s.frame.width, height: s.frame.height },
      deviceScaleFactor: 2,
      isMobile: phone,
      hasTouch: phone,
      colorScheme: theme,
      permissions: CONTEXT_PERMISSIONS,
      ...(state !== undefined ? { storageState: state } : {}),
    });
    await setFixtureClock(context, base, clock);
    return context;
  };
  const take = async (page: Page, theme: Theme, oneLoad: boolean) => {
    if (s.fullFrame === true && !oneLoad) await growToSheet(page, s.label);
    const out = routePng(L, s, theme);
    await page.screenshot({ ...SHOT_OPTIONS, path: out });
    if (outline === undefined) {
      outline = await page.locator("body").evaluate(outlineOf);
      text = await page.evaluate(() => document.body.innerText);
    }
    shots.push({
      theme,
      status: "shot",
      out,
      reused: false,
      shotAt: new Date().toISOString(),
    });
  };
  let pending: Theme[] = [...s.themes];
  const oneLoad = pending.length === 2 && !endsOnWait(s.setup);
  const reachIn = async (theme: Theme) => {
    const context = await contextFor(theme);
    const at = await reachStep(context, s, {
      base,
      route,
      fill: (p) => fillPlaceholders(p, cast),
    }).catch(async (error) => {
      await context.close();
      throw error;
    });
    return { context, at };
  };
  const record = (at: {
    writes: () => number;
    firstWrite: () => string | null;
  }) => {
    writes += at.writes();
    firstWrite ??= at.firstWrite();
  };
  const failed = (theme: Theme, error: unknown) => {
    const problem =
      error instanceof StepError
        ? error.message
        : `${s.label} ${theme}: ${firstLine(error)}`;
    shots.push({
      theme,
      status: "failed",
      out: routePng(L, s, theme),
      problem: redact(problem),
      reused: false,
    });
  };
  if (oneLoad) {
    let reached: Awaited<ReturnType<typeof reachIn>> | null = null;
    try {
      reached = await reachIn("light");
      await take(reached.at.page, "light", false);
      pending = ["dark"];
      if (await toScheme(reached.at.page, "dark")) {
        try {
          await take(reached.at.page, "dark", true);
        } catch (error) {
          failed("dark", error);
        }
        pending = [];
      } else {
        console.log(
          `   ${s.label}: the page kept its light scheme; dark is shot from its own load`,
        );
      }
    } catch (error) {
      if (pending.includes("light")) failed("light", error);
      else failed("dark", error);
      pending = pending.filter(
        (t) => t !== "light" && !shots.some((x) => x.theme === t),
      );
    } finally {
      if (reached) {
        record(reached.at);
        await closePage(reached.at.page);
        await reached.context.close();
      }
    }
  }
  for (const theme of pending) {
    let reached: Awaited<ReturnType<typeof reachIn>> | null = null;
    try {
      reached = await reachIn(theme);
      await take(reached.at.page, theme, false);
    } catch (error) {
      failed(theme, error);
    } finally {
      if (reached) {
        record(reached.at);
        await closePage(reached.at.page);
        await reached.context.close();
      }
    }
  }
  return {
    shots,
    ...(outline ? { outline, text: text ?? "" } : {}),
    writes,
    firstWrite,
  };
}

/* ── pairs ─────────────────────────────────────────────────────────────────────────────── */

const escapeHtml = (s: unknown) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );

/** One pair page: a row per theme, each side `width` CSS px wide under its label. */
export function pairHtml(
  rows: readonly {
    left: string;
    right: string;
    labels: readonly [string, string];
  }[],
  width: number,
): string {
  const side = (path: string, label: string) => {
    const bytes = readFileSync(path);
    const { width: w, height: h } = pngSize(bytes);
    const tall = Math.round((h * width) / w);
    return `<figure><figcaption>${escapeHtml(label)}</figcaption><img width="${width}" height="${tall}" src="data:image/png;base64,${bytes.toString("base64")}"></figure>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#8a857e;font:600 15px/20px system-ui,sans-serif;color:#fff}
main{display:flex;flex-direction:column;gap:32px;padding:24px;width:max-content}
.row{display:flex;gap:32px;align-items:flex-start}
figure{margin:0;display:flex;flex-direction:column;gap:8px} img{display:block;background:#fff}
</style><main>${rows.map((r) => `<div class="row">${side(r.left, r.labels[0])}${side(r.right, r.labels[1])}</div>`).join("")}</main>`;
}

async function pairsCommand(L: Layout): Promise<number> {
  const report = readReport(L);
  if (report === null)
    throw new Stop(
      `no report at ${L.report}: run board-shot boards and routes first`,
    );
  mkdirSync(L.pairs, { recursive: true });
  let made = 0;
  let missing = 0;
  const browser = await chromium.launch(launchOptions());
  try {
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 2,
    });
    for (const s of report.steps) {
      if (s.route === null) continue;
      const rows = s.themes
        .map((theme) => ({
          theme,
          left: s.frames[theme],
          right: s.shots.find((x) => x.theme === theme && x.status === "shot")
            ?.out,
        }))
        .filter((r): r is { theme: Theme; left: string; right: string } =>
          Boolean(
            r.left && r.right && existsSync(r.left) && existsSync(r.right),
          ),
        )
        .map((r) => ({
          left: r.left,
          right: r.right,
          labels: [
            `${s.label} · board · ${r.theme}`,
            `${s.route} · ${s.viewport}${r.theme === "dark" ? " · dark" : ""}`,
          ] as [string, string],
        }));
      const out = pairPng(L, s);
      if (rows.length === 0) {
        s.pair = null;
        missing++;
        console.error(
          `   ${s.label}: no pair (${Object.keys(s.frames).length === 0 ? "no board frame" : "no route shot"})`,
        );
        continue;
      }
      await page.setContent(pairHtml(rows, s.frame.width));
      await page.locator("main").screenshot({ path: out });
      s.pair = out;
      made++;
      console.log(`   pair → ${out}`);
    }
  } finally {
    await browser.close();
  }
  writeReport(L, report);
  console.log(
    `board-shot: ${made} pairs written${missing > 0 ? `, ${missing} steps unpaired` : ""}`,
  );
  return missing === 0 ? 0 : 1;
}

/* ── main ──────────────────────────────────────────────────────────────────────────────── */

export async function main(argv: readonly string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        manifest: { type: "string" },
        boards: { type: "string" },
        out: { type: "string" },
        board: { type: "string" },
        owner: { type: "string" },
        fixtures: { type: "string" },
        scale: { type: "string" },
        fresh: { type: "boolean" },
        "base-url": { type: "string" },
        "no-fixture": { type: "boolean" },
        cast: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(`${firstLine(error)}\n${USAGE}`);
    return 2;
  }
  const flags = parsed.values as Flags;
  const [command, ...extra] = parsed.positionals;
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  if (command === undefined || extra.length > 0) {
    console.error(USAGE);
    return 2;
  }
  try {
    const root = worktreeRoot();
    const L = layout(resolve(flags.out ?? join(root, ".review", "boards")));
    switch (command) {
      case "check": {
        const run = loadManifest(flags, root);
        if (run.fixturesUnchecked)
          console.log(
            `board-shot: fixtures not checked (${run.fixturesUnchecked})`,
          );
        console.log(`board-shot: ${run.plan.length} steps check out`);
        return 0;
      }
      case "boards":
        return await boardsCommand(flags, root, L);
      case "routes":
        return await routesCommand(flags, root, L);
      case "pairs":
        return await pairsCommand(L);
      default:
        console.error(`unknown command "${command}"\n${USAGE}`);
        return 2;
    }
  } catch (error) {
    if (error instanceof Stop) {
      console.error(`board-shot: ${error.message}`);
      return error.code;
    }
    throw error;
  }
}

// A bin is a symlink into node_modules/.bin: compare real paths.
if (
  process.argv[1] !== undefined &&
  realpathSync(resolve(process.argv[1])) ===
    realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await main(process.argv.slice(2));
}
