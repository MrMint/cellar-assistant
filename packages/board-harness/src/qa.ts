#!/usr/bin/env node
// qa: three headless checks over the app's routes, for a verify round. Ported from
// node-red-config tools/review-harness (a11y.mjs, vitals.mjs, motion.mjs --assert-sheet).
//
//   qa a11y   [common] [--tabs N]
//   qa sheet  [common]
//   qa vitals [common] [--budget FILE] [--strict] [--runs N] [--no-throttle] [--after-ms MS]
//
//   common: [--routes FILE] [--route NAME[,NAME…]] [--base-url URL] [--as USER] [--cast FILE]
//           [--only phone|desk] [--theme dark|light] [--out DIR]
//
// Each route (qa-routes.json; qa-routes.ts has its grammar) at phone 390×844 and desk 1280×800, in
// dark and light, signed in as its user (session.ts signIn, one storageState per user) or anon.
// The base URL defaults to this worktree's web port (`bun run dev:env`); with nothing listening the
// run stops and says how to get a client. qa never starts or stops a `next` process, applies no
// fixture and lets no GraphQL mutation through, so it may run against the shared lane's :3003.
//
// Output under --out (default `<worktree>/.review/qa/<tool>/`): report.json and report.md, rows of
// severity · route · viewport · theme · rule · what · selector, the same node failing the same
// rule at several viewports and themes folded into one row (qa-report.ts). Screenshots, under
// shots/, only for failing rows. Exit 0 with no blocker or major row, 1 with one (or when no route
// could be checked), 2 on usage, 3 with nothing listening.
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "playwright";
import { checkA11yPage } from "./a11y.ts";
import { type Cast, parseCast } from "./cast.ts";
import { closePage, firstLine, firstPaint, redact, settle } from "./lib.ts";
import {
  blockWrites,
  landedElsewhere,
  newQaContext,
  pageTheme,
  THEME_NAMES,
  type Theme,
  VIEWPORT_NAMES,
  type Viewport,
} from "./qa-page.ts";
import {
  dedupe,
  type Finding,
  failing,
  type Report,
  rowKey,
  type Tool,
  type Where,
  writeReport,
} from "./qa-report.ts";
import {
  emailFor,
  parseRoutes,
  type QaRoute,
  resolvePath,
} from "./qa-routes.ts";
import {
  answers,
  defaultBaseUrl,
  nothingListening,
  SHARED_CLIENT_PORT,
  signIn,
  statePath,
  worktreeRoot,
} from "./session.ts";
import { checkSheet } from "./sheet.ts";
import {
  judgeVitals,
  type Measure,
  measureRoute,
  medianOf,
  parseBudget,
} from "./vitals.ts";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_ROUTES = join(PACKAGE, "qa-routes.json");
export const DEFAULT_BUDGET = join(PACKAGE, "vitals-budget.json");
/** The most screenshots one run writes. */
const MAX_SHOTS = 80;

const COMMON = `common flags:
  --routes FILE        the route list (default: qa-routes.json in this package)
  --route NAME[,…]     only these routes
  --base-url URL       the client (default: this worktree's web port, from \`bun run dev:env\`)
  --as USER            sign every signed-in route in as USER (an email, a cast key, or test/test2)
  --cast FILE          a cast (\`bun run dev:fixture <name> --export-cast FILE\`) to fill id placeholders;
                       without one, a route with a placeholder is skipped
  --only phone|desk    one viewport (phone 390×844 touch, desk 1280×800)
  --theme dark|light   one theme
  --out DIR            default <worktree>/.review/qa/<tool>/
  -h, --help`;

const HELP: Readonly<Record<Tool | "qa", string>> = {
  qa: `usage: qa a11y|sheet|vitals [flags]   (qa <tool> --help for each)
  a11y    axe (WCAG 2.0/2.1 A+AA, 2.2 AA), focus that paints nothing, touch targets under 44×44
  sheet   each route's sheet openers: arrives in budget, takes focus, holds Tab, Escape closes, focus returns
  vitals  TTFB, FCP, LCP, CLS, long tasks, TBT and tap-to-next-paint against vitals-budget.json
${COMMON}`,
  a11y: `usage: qa a11y [flags]
Per route, viewport and theme: axe-core over the settled page; a Tab walk (up to --tabs stops) that
flags a stop whose focus paints nothing (its own outline, shadow, background and border, read after
the motion settles, against the same node at rest), a focus that falls to <body> short of the wrap,
and (phone) each control whose hit area is under 44×44.
  --tabs N             Tab stops per page (default 40; 0 skips the walk)
${COMMON}`,
  sheet: `usage: qa sheet [flags]
Per route's "sheets" entry: tap the opener, then the dialog arrives (role=dialog, visible) and its
entrance settles within 600 ms (vaul's 500 ms settle + 100 ms slack), focus moves inside, Tab and
Shift+Tab stay inside, Escape closes it, and focus returns to the opener.
${COMMON}`,
  vitals: `usage: qa vitals [flags]
Per route and viewport (in one theme: dark unless --theme), a cold load in a fresh context: TTFB,
FCP, LCP, CLS, long tasks, TBT, and each of the route's "taps" timed to its next paint. Phone is
throttled (CPU ×4, Fast 4G) unless --no-throttle. Judged against the budget; a route with no
budget is listed, and fails only with --strict.
  --budget FILE        default: vitals-budget.json in this package
  --strict             a route with no budget is a major row
  --runs N             loads per route, medians judged (default 1)
  --no-throttle        phone unthrottled
  --after-ms MS        wait after network idle before reading (default 2500)
${COMMON}`,
};

interface Flags {
  routes?: string;
  route?: string;
  "base-url"?: string;
  as?: string;
  cast?: string;
  only?: string;
  theme?: string;
  out?: string;
  tabs?: string;
  budget?: string;
  strict?: boolean;
  runs?: string;
  "no-throttle"?: boolean;
  "after-ms"?: string;
  help?: boolean;
}

class Usage extends Error {}

/** A route the app sent elsewhere: noted once, with its target, and not checked as the target. */
class Redirected extends Error {
  readonly target: string;
  constructor(target: string) {
    super(`redirects to ${target}`);
    this.target = target;
  }
}

/** The note for a route that redirects (a Set, so every viewport, theme and tool says it once). */
function redirectNote(run: Run, route: QaRoute, path: string, target: string) {
  const to = new URL(target, "http://qa.invalid").pathname;
  const named = run.routes.find(
    (r) => new URL(r.path, "http://qa.invalid").pathname === to,
  )?.route.name;
  run.notes.add(
    `${route.name}: ${path} redirects to ${target}${named === undefined ? "" : ` (route "${named}")`}; not checked, its target's rows stand for it`,
  );
}

interface Run {
  tool: Tool;
  root: string;
  base: string;
  out: string;
  routes: { route: QaRoute; path: string }[];
  viewports: Viewport[];
  themes: Theme[];
  cast: Cast | null;
  as: string | null;
  skipped: { route: string; why: string }[];
  errors: (Where & { error: string })[];
  notes: Set<string>;
  findings: Finding[];
  shot: Set<string>;
  shots: number;
  checked: number;
  states: Map<string, string | { problem: string }>;
}

function oneOf<T extends string>(
  flag: string,
  value: string | undefined,
  all: readonly T[],
): T[] {
  if (value === undefined) return [...all];
  if (!(all as readonly string[]).includes(value))
    throw new Usage(`--${flag} is ${all.join(" or ")}, not "${value}"`);
  return [value as T];
}

/** The storageState for `email`, signed in once per run; a problem when the app refused. */
async function stateFor(
  run: Run,
  email: string,
): Promise<string | { problem: string }> {
  const had = run.states.get(email);
  if (had !== undefined) return had;
  const path = statePath(run.root, "qa", email);
  let got: string | { problem: string };
  try {
    await signIn(run.base, email, path);
    got = path;
  } catch (error) {
    got = { problem: redact(firstLine(error)) };
  }
  run.states.set(email, got);
  return got;
}

/** The state path for a route's user: null for anon, a problem when there is no email or sign-in failed. */
async function sessionFor(
  run: Run,
  route: QaRoute,
): Promise<string | null | { problem: string }> {
  const email = emailFor(route.as, run.cast, run.as);
  if (email === null || typeof email === "object") return email;
  return stateFor(run, email);
}

/** Screenshots for findings whose row has none yet. */
async function shoot(run: Run, page: Page, fs: Finding[]): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const f of fs) {
    const key = rowKey(f);
    if (run.shot.has(key) || run.shots >= MAX_SHOTS) {
      out.push(f);
      continue;
    }
    run.shot.add(key);
    const file = join(
      run.out,
      "shots",
      `${String(++run.shots).padStart(3, "0")}-${f.route}-${f.viewport}-${f.theme}-${f.rule.replace(/[^\w-]+/g, "_")}.png`,
    );
    mkdirSync(dirname(file), { recursive: true });
    const el =
      f.tool === "a11y" && f.selector !== ""
        ? page.locator(f.selector).first()
        : null;
    const ok = await (
      el === null
        ? page.screenshot({ path: file })
        : el
            .screenshot({ path: file, timeout: 2_000 })
            .catch(() => page.screenshot({ path: file }))
    ).then(
      () => true,
      () => false,
    );
    out.push({ ...f, shot: ok ? file : null });
  }
  return out;
}

/** Opens `path` on a fresh page, settled; the theme the page shows; throws when it landed on /sign-in. */
async function open(
  run: Run,
  ctx: Awaited<ReturnType<typeof newQaContext>>,
  route: QaRoute,
  path: string,
  viewport: Viewport,
  theme: Theme,
): Promise<{ page: Page; where: Where }> {
  const page = await ctx.newPage();
  const dropped = await blockWrites(page);
  page.once("close", () => {
    if (dropped() > 0)
      run.notes.add(
        `${route.name}: ${dropped()} GraphQL write(s) dropped (qa is read-only)`,
      );
  });
  await page.goto(`${run.base}${path}`, {
    waitUntil: "commit",
    timeout: 180_000,
  });
  await firstPaint(page);
  await settle(page);
  const landed = new URL(page.url()).pathname;
  if (route.as !== "anon" && /^\/sign-in\b/.test(landed)) {
    await closePage(page);
    throw new Error(`landed on ${landed}: the session was refused`);
  }
  const elsewhere = landedElsewhere(path, page.url());
  if (elsewhere !== null) {
    await closePage(page);
    throw new Redirected(elsewhere);
  }
  const shown = (await pageTheme(page)) ?? theme;
  if (shown !== theme)
    run.notes.add(
      `${route.name} · ${viewport}: asked for ${theme}, the page showed ${shown} (the account's Appearance setting outranks the system scheme); its rows say ${shown}`,
    );
  return { page, where: { route: route.name, viewport, theme: shown } };
}

type PerPage = (
  page: Page,
  where: Where,
  route: QaRoute,
  path: string,
  first: boolean,
) => Promise<Finding[]>;

/** Every route at every viewport and theme, one context per (viewport, theme, user). */
async function eachPage(
  run: Run,
  browser: Browser,
  perPage: PerPage,
  wants: (r: QaRoute) => boolean,
): Promise<void> {
  for (const viewport of run.viewports) {
    for (const [ti, theme] of run.themes.entries()) {
      const byUser = new Map<string, { route: QaRoute; path: string }[]>();
      for (const r of run.routes) {
        if (r.route.only !== undefined && r.route.only !== viewport) continue;
        if (!wants(r.route)) continue;
        const key = r.route.as === "anon" ? "anon" : (run.as ?? r.route.as);
        byUser.set(key, [...(byUser.get(key) ?? []), r]);
      }
      for (const group of byUser.values()) {
        const first = group[0];
        if (first === undefined) continue;
        const state = await sessionFor(run, first.route);
        if (state !== null && typeof state === "object") {
          for (const r of group)
            run.errors.push({
              route: r.route.name,
              viewport,
              theme,
              error: state.problem,
            });
          continue;
        }
        const ctx = await newQaContext(browser, viewport, theme, state);
        try {
          for (const { route, path } of group) {
            const label = `${route.name} · ${viewport} · ${theme}`;
            let page: Page | null = null;
            try {
              const opened = await open(run, ctx, route, path, viewport, theme);
              page = opened.page;
              const fs = await perPage(
                page,
                opened.where,
                route,
                path,
                ti === 0,
              );
              run.findings.push(...(await shoot(run, page, fs)));
              run.checked++;
              console.log(`   ${label}: ${fs.length} finding(s)`);
            } catch (error) {
              if (error instanceof Redirected) {
                redirectNote(run, route, path, error.target);
                continue;
              }
              const e = redact(firstLine(error));
              run.errors.push({ route: route.name, viewport, theme, error: e });
              console.error(`   ✗ ${label}: ${e}`);
            } finally {
              await closePage(page);
            }
          }
        } finally {
          await ctx.close().catch(() => {});
        }
      }
    }
  }
}

async function a11yRun(
  run: Run,
  browser: Browser,
  flags: Flags,
): Promise<void> {
  const tabs = Number(flags.tabs ?? 40);
  if (!Number.isInteger(tabs) || tabs < 0)
    throw new Usage("--tabs takes a whole number");
  await eachPage(
    run,
    browser,
    (page, where, _route, _path, first) =>
      // Touch targets do not change with the theme: read in the first theme only.
      checkA11yPage(page, where, {
        tabs,
        touch: where.viewport === "phone" && first,
      }),
    () => true,
  );
}

async function sheetRun(run: Run, browser: Browser): Promise<void> {
  const none = run.routes
    .filter((r) => r.route.sheets.length === 0)
    .map((r) => r.route.name);
  if (none.length > 0)
    run.notes.add(`no sheets listed for: ${none.join(", ")}`);
  await eachPage(
    run,
    browser,
    async (page, where, route, path) => {
      const out: Finding[] = [];
      for (const [i, s] of route.sheets.entries()) {
        if (s.only !== undefined && s.only !== where.viewport) continue;
        if (i > 0) {
          await page.goto(`${run.base}${path}`, {
            waitUntil: "commit",
            timeout: 180_000,
          });
          await firstPaint(page);
          await settle(page);
        }
        const r = await checkSheet(page, s.opener, { where });
        out.push(
          ...r.findings.map((f) => ({ ...f, what: `${s.name}: ${f.what}` })),
        );
        console.log(
          `   ${route.name} · ${where.viewport} · ${s.name}: entrance ${r.entranceMs ?? "—"} ms`,
        );
      }
      return out;
    },
    (r) => r.sheets.length > 0,
  );
}

async function vitalsRun(
  run: Run,
  browser: Browser,
  flags: Flags,
): Promise<{ unbudgeted: string[]; measures: unknown[] }> {
  const budgetFile = resolve(flags.budget ?? DEFAULT_BUDGET);
  const budget = parseBudget(readFileSync(budgetFile, "utf8"), budgetFile);
  const runs = Number(flags.runs ?? 1);
  if (!Number.isInteger(runs) || runs < 1)
    throw new Usage("--runs takes a whole number ≥ 1");
  const afterMs = Number(flags["after-ms"] ?? 2_500);
  const theme = run.themes[0] ?? "dark";
  if (run.themes.length > 1)
    run.notes.add(
      `vitals ran in ${theme} only (timing does not depend on the theme; --theme picks)`,
    );
  const unbudgeted = new Set<string>();
  const measures: unknown[] = [];
  for (const viewport of run.viewports) {
    for (const { route, path } of run.routes) {
      if (route.only !== undefined && route.only !== viewport) continue;
      const label = `${route.name} · ${viewport}`;
      const state = await sessionFor(run, route);
      if (state !== null && typeof state === "object") {
        run.errors.push({
          route: route.name,
          viewport,
          theme,
          error: state.problem,
        });
        continue;
      }
      try {
        const all: Measure[] = [];
        for (let i = 0; i < runs; i++)
          all.push(
            await measureRoute(browser, {
              base: run.base,
              path,
              viewport,
              theme,
              state,
              throttle: !flags["no-throttle"],
              afterMs,
              taps: route.taps,
            }),
          );
        const m = medianOf(all);
        if (route.as !== "anon" && /^\/sign-in\b/.test(m.landed))
          throw new Error(`landed on ${m.landed}: the session was refused`);
        const elsewhere = landedElsewhere(path, m.landed);
        if (elsewhere !== null) {
          redirectNote(run, route, path, elsewhere);
          continue;
        }
        const { shot, ...rest } = m;
        measures.push({ route: route.name, viewport, runs, ...rest });
        const judged = judgeVitals(route.name, viewport, theme, m, budget, {
          strict: Boolean(flags.strict),
        });
        run.checked++;
        if (judged.unbudgeted) unbudgeted.add(route.name);
        let file: string | null = null;
        if (
          judged.findings.length > 0 &&
          shot !== undefined &&
          run.shots < MAX_SHOTS
        ) {
          file = join(
            run.out,
            "shots",
            `${String(++run.shots).padStart(3, "0")}-${route.name}-${viewport}.png`,
          );
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, shot);
        }
        run.findings.push(
          ...judged.findings.map((f) => ({ ...f, shot: file })),
        );
        const n = (x: number | null) => (x === null ? "—" : Math.round(x));
        console.log(
          `   ${label}: TTFB ${n(m.ttfb)} FCP ${n(m.fcp)} LCP ${n(m.lcp)} CLS ${m.cls?.toFixed(3) ?? "—"} TBT ${n(m.tbt)}${m.taps.map((t) => ` · ${t.name} ${t.error ?? `${n(t.nextPaint)} ms`}`).join("")} (${m.conditions})${judged.unbudgeted ? " · no budget" : ""}`,
        );
      } catch (error) {
        const e = redact(firstLine(error));
        run.errors.push({ route: route.name, viewport, theme, error: e });
        console.error(`   ✗ ${label}: ${e}`);
      }
    }
  }
  return { unbudgeted: [...unbudgeted], measures };
}

export async function main(argv: readonly string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        routes: { type: "string" },
        route: { type: "string" },
        "base-url": { type: "string" },
        as: { type: "string" },
        cast: { type: "string" },
        only: { type: "string" },
        theme: { type: "string" },
        out: { type: "string" },
        tabs: { type: "string" },
        budget: { type: "string" },
        strict: { type: "boolean" },
        runs: { type: "string" },
        "no-throttle": { type: "boolean" },
        "after-ms": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(`${firstLine(error)}\n${HELP.qa}`);
    return 2;
  }
  const flags = parsed.values as Flags;
  const [tool, ...extra] = parsed.positionals;
  const known = tool === "a11y" || tool === "sheet" || tool === "vitals";
  if (flags.help) {
    console.log(known ? HELP[tool] : HELP.qa);
    return 0;
  }
  if (!known || extra.length > 0) {
    console.error(
      tool === undefined
        ? HELP.qa
        : `unknown tool "${[tool, ...extra].join(" ")}"\n${HELP.qa}`,
    );
    return 2;
  }
  try {
    const viewports = oneOf("only", flags.only, VIEWPORT_NAMES);
    const themes = oneOf("theme", flags.theme, THEME_NAMES);
    const root = worktreeRoot();
    const routesFile = resolve(flags.routes ?? DEFAULT_ROUTES);
    let routes = parseRoutes(readFileSync(routesFile, "utf8"), routesFile);
    if (flags.route !== undefined) {
      const want = flags.route.split(",").map((s) => s.trim());
      const unknown = want.filter((w) => !routes.some((r) => r.name === w));
      if (unknown.length > 0)
        throw new Usage(
          `--route: no route named ${unknown.join(", ")} in ${routesFile}`,
        );
      routes = routes.filter((r) => want.includes(r.name));
    }
    const cast = flags.cast
      ? parseCast(readFileSync(resolve(flags.cast), "utf8"), flags.cast)
      : null;
    const base = (flags["base-url"] ?? defaultBaseUrl(root)).replace(
      /\/+$/,
      "",
    );
    if (!(await answers(base))) {
      console.error(
        `qa: ${nothingListening(base)}. Or point --base-url at the shared lane's client, http://localhost:${SHARED_CLIENT_PORT} (\`bun run stack:up\`): qa is read-only, so that is safe.`,
      );
      return 3;
    }
    const run: Run = {
      tool,
      root,
      base,
      out: resolve(flags.out ?? join(root, ".review", "qa", tool)),
      routes: [],
      viewports,
      themes,
      cast,
      as: flags.as ?? null,
      skipped: [],
      errors: [],
      notes: new Set(),
      findings: [],
      shot: new Set(),
      shots: 0,
      checked: 0,
      states: new Map(),
    };
    for (const route of routes) {
      const r = resolvePath(route, cast);
      if ("skip" in r) run.skipped.push({ route: route.name, why: r.skip });
      else run.routes.push({ route, path: r.path });
    }
    console.log(
      `qa ${tool}: ${run.routes.length} route(s) at ${base} · ${viewports.join(", ")} · ${(tool === "vitals" ? themes.slice(0, 1) : themes).join(", ")}${run.skipped.length > 0 ? ` · ${run.skipped.length} skipped` : ""}`,
    );
    const browser = await chromium.launch();
    let extraReport: Partial<Report> = {};
    try {
      if (tool === "a11y") await a11yRun(run, browser, flags);
      else if (tool === "sheet") await sheetRun(run, browser);
      else extraReport = await vitalsRun(run, browser, flags);
    } finally {
      await browser.close();
    }
    const rows = dedupe(run.findings);
    const report: Report = {
      tool,
      base,
      at: new Date().toISOString(),
      viewports,
      themes: tool === "vitals" ? themes.slice(0, 1) : themes,
      rows,
      skipped: run.skipped,
      errors: run.errors,
      notes: [...run.notes],
      ...extraReport,
    };
    const md = writeReport(run.out, report);
    const count = (s: string) => rows.filter((r) => r.severity === s).length;
    console.log(
      `\nqa ${tool}: ${rows.length} row(s) · ${count("blocker")} blocker · ${count("major")} major · ${count("minor")} minor${run.errors.length > 0 ? ` · ${run.errors.length} not checked` : ""}\nreport: ${md}`,
    );
    return failing(rows) || run.checked === 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof Usage) {
      console.error(`qa: ${error.message}`);
      return 2;
    }
    console.error(`qa: ${firstLine(error)}`);
    return 1;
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
