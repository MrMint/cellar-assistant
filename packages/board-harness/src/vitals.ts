// Ported from node-red-config tools/review-harness/vitals.mjs and vitals-budget.mjs for
// `qa vitals` (qa.ts). Per route: TTFB, FCP, LCP (and its element), CLS, long tasks and TBT; per
// listed tap, the time from the input to the next paint. Judged against a checked-in budget
// (vitals-budget.json); a route with no budget is listed, and is a row only under --strict.
//
// LOADS are cold: each measurement runs in a fresh context (empty HTTP cache, no service worker).
// PHONE is throttled through CDP, as Fettle's phone profile is: CPU ×4 and DevTools' "Fast 4G"
// (165 ms RTT, 9 Mbps × 0.9 down, 1.5 Mbps × 0.9 up); desk is not. `throttle: false` turns it off.
// CLOCK: every time counts from the moment the load was asked for. Under CDP emulation Chromium
// applies the navigation's latency before the page's time origin, so Navigation Timing alone
// under-reports TTFB by the whole RTT; the shift is `lag`, and TTFB is the wall time until the
// document committed (its first bytes reached the page) when that is later.
// TAPS are real presses: point them at controls that write nothing (a segment, a filter chip, a
// sheet's opener). qa blocks GraphQL mutations anyway. A tap's figure is the requestAnimationFrame
// + setTimeout estimate of the next paint after pointerdown (INP's stand-in), with the Event Timing
// duration beside it.
// A number from a dev server measures the compiler, not the app: judge `bun run dev:client` or the
// shared lane's image (both `next start`), never a host `next dev`.
import type { Browser, CDPSession, Page } from "playwright";
import { firstLine, settle } from "./lib.ts";
import {
  blockWrites,
  newQaContext,
  type Theme,
  type Viewport,
} from "./qa-page.ts";
import type { Finding } from "./qa-report.ts";

export const METRICS = [
  "ttfb",
  "fcp",
  "lcp",
  "cls",
  "tbt",
  "longTasks",
  "tap",
] as const;
export type Metric = (typeof METRICS)[number];
export type Limits = Partial<Record<Metric, number>>;
export interface RouteBudget extends Limits {
  phone?: Limits;
  desk?: Limits;
}
export interface Budget {
  readonly routes: Readonly<Record<string, RouteBudget>>;
}

const FAST_4G = {
  offline: false,
  latency: 165,
  downloadThroughput: (9_000_000 / 8) * 0.9,
  uploadThroughput: (1_500_000 / 8) * 0.9,
};

/** A budget file, checked: every limit a known metric with a number. */
export function parseBudget(text: string, name: string): Budget {
  const raw = JSON.parse(text) as { routes?: unknown };
  if (raw === null || typeof raw.routes !== "object" || raw.routes === null)
    throw new Error(
      `${name}: expected { "routes": { <route name>: { <metric>: <limit> } } }`,
    );
  const checkLimits = (where: string, o: unknown, nested: boolean) => {
    if (typeof o !== "object" || o === null)
      throw new Error(`${name}: ${where}: expected an object`);
    for (const [k, v] of Object.entries(o)) {
      if (nested && (k === "phone" || k === "desk")) {
        checkLimits(`${where}.${k}`, v, false);
        continue;
      }
      if (!(METRICS as readonly string[]).includes(k))
        throw new Error(
          `${name}: ${where}: unknown metric "${k}" (one of ${METRICS.join(", ")})`,
        );
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
        throw new Error(`${name}: ${where}.${k}: expected a number ≥ 0`);
    }
  };
  for (const [route, b] of Object.entries(raw.routes))
    checkLimits(`routes.${route}`, b, true);
  return { routes: raw.routes as Record<string, RouteBudget> };
}

/** A route's limits at a viewport: the route's own, with the viewport's on top. Null: no budget. */
export function limitsFor(
  budget: Budget,
  route: string,
  viewport: Viewport,
): Limits | null {
  const b = budget.routes[route];
  if (b === undefined) return null;
  const { phone, desk, ...own } = b;
  return { ...own, ...(viewport === "phone" ? phone : desk) };
}

export interface TapMeasure {
  name: string;
  selector: string;
  nextPaint: number | null;
  event: number | null;
  error?: string;
}

export interface Measure {
  path: string;
  landed: string;
  status: number | null;
  conditions: string;
  ttfb: number | null;
  fcp: number | null;
  lcp: number | null;
  lcpEl: string | null;
  cls: number | null;
  longTasks: number | null;
  tbt: number | null;
  lag: number;
  taps: TapMeasure[];
  /** A PNG of the page as measured, for a failing row. */
  shot?: Buffer;
}

interface Vitals {
  lcp: number | null;
  lcpEl: string | null;
  shifts: { t: number; value: number; input: boolean }[];
  longtasks: { t: number; d: number }[];
  events: { name: string; d: number }[];
  taps: { nextPaint: number }[];
  supported: Record<string, boolean>;
}
declare global {
  interface Window {
    __vitals?: Vitals;
  }
}

/** In the page, before the app: buffered observers for every number. */
function observe(): void {
  const v: Vitals = {
    lcp: null,
    lcpEl: null,
    shifts: [],
    longtasks: [],
    events: [],
    taps: [],
    supported: {},
  };
  window.__vitals = v;
  const types = PerformanceObserver.supportedEntryTypes ?? [];
  for (const t of [
    "largest-contentful-paint",
    "layout-shift",
    "longtask",
    "event",
    "paint",
  ])
    v.supported[t] = types.includes(t);
  const on = (
    type: string,
    fn: (e: PerformanceEntry) => void,
    extra: object = {},
  ) => {
    if (types.includes(type))
      new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({
        type,
        buffered: true,
        ...extra,
      });
  };
  on("largest-contentful-paint", (e) => {
    v.lcp = e.startTime;
    const el = (e as PerformanceEntry & { element?: Element | null }).element;
    v.lcpEl = el
      ? `${el.tagName.toLowerCase()}${el.textContent ? ` "${el.textContent.trim().slice(0, 40)}"` : ""}`
      : null;
  });
  on("layout-shift", (e) => {
    const s = e as PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    };
    v.shifts.push({ t: s.startTime, value: s.value, input: s.hadRecentInput });
  });
  on("longtask", (e) => v.longtasks.push({ t: e.startTime, d: e.duration }));
  on("event", (e) => v.events.push({ name: e.name, d: e.duration }), {
    durationThreshold: 16,
  });
  addEventListener(
    "pointerdown",
    (ev) => {
      const t0 = ev.timeStamp;
      requestAnimationFrame(() =>
        setTimeout(() => v.taps.push({ nextPaint: performance.now() - t0 }), 0),
      );
    },
    { capture: true },
  );
}

/** In the page: the numbers, from the observers. */
function read() {
  const v = window.__vitals;
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  const fcp =
    performance.getEntriesByName("first-contentful-paint")[0]?.startTime ??
    null;
  if (v === undefined) return null;
  // CLS as the metric defines it: the largest session window (gap < 1 s, span ≤ 5 s).
  let cls = 0;
  let win = 0;
  let first = 0;
  let last = 0;
  for (const s of v.shifts.filter((x) => !x.input)) {
    if (win > 0 && s.t - last < 1000 && s.t - first < 5000) win += s.value;
    else {
      win = s.value;
      first = s.t;
    }
    last = s.t;
    cls = Math.max(cls, win);
  }
  const tbt = v.longtasks
    .filter((l) => fcp === null || l.t >= fcp)
    .reduce((a, l) => a + Math.max(0, l.d - 50), 0);
  return {
    ttfb: nav ? nav.responseStart - nav.startTime : null,
    fcp,
    lcp: v.supported["largest-contentful-paint"] ? v.lcp : null,
    lcpEl: v.lcpEl,
    // null, never 0, where the browser has no observer for it.
    cls: v.supported["layout-shift"] ? cls : null,
    longTasks: v.supported.longtask ? v.longtasks.length : null,
    tbt: v.supported.longtask ? tbt : null,
  };
}

/** One CDP session for the throttle: a second session's Network.enable dropped the first one's conditions. */
async function throttlePage(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", FAST_4G);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  return cdp;
}

export interface MeasureOptions {
  base: string;
  path: string;
  viewport: Viewport;
  theme: Theme;
  state?: string | null;
  /** CPU ×4 and Fast 4G on the phone (default true). */
  throttle?: boolean;
  /** How long after network idle the numbers are read (LCP and CLS settle). */
  afterMs?: number;
  /** A tap with `only` is measured at that viewport alone. */
  taps?: readonly { name: string; selector: string; only?: Viewport }[];
}

/** One cold load of `path` (and each tap after a reload), in a fresh context. Throws when the load fails. */
export async function measureRoute(
  browser: Browser,
  o: MeasureOptions,
): Promise<Measure> {
  const context = await newQaContext(
    browser,
    o.viewport,
    o.theme,
    o.state ?? null,
  );
  try {
    await context.addInitScript(observe);
    const page = await context.newPage();
    await blockWrites(page);
    // Commit the page to the target's origin first: CDP conditions set on about:blank did not
    // survive the cross-site navigation in Fettle (measured: TTFB 55 ms under a 165 ms RTT).
    await page
      .goto(`${o.base}/favicon.ico`, { timeout: 60_000 })
      .catch(() => {});
    const throttled = (o.throttle ?? true) && o.viewport === "phone";
    if (throttled) await throttlePage(page);
    const wallStart = Date.now();
    const res = await page.goto(`${o.base}${o.path}`, {
      waitUntil: "commit",
      timeout: 180_000,
    });
    const commitMs = Date.now() - wallStart;
    await page.waitForLoadState("load", { timeout: 180_000 });
    await page
      .waitForLoadState("networkidle", { timeout: 30_000 })
      .catch(() => {});
    await page.waitForTimeout(o.afterMs ?? 2_500);
    const m = await page.evaluate(read);
    if (m === null)
      throw new Error(
        "the page lost its observers (a hard navigation after load?)",
      );
    const lag = Math.max(
      0,
      (await page.evaluate(() => performance.timeOrigin)) - wallStart,
    );
    const shift = (x: number | null) => (x === null ? null : x + lag);
    const url = new URL(page.url());
    const out: Measure = {
      path: o.path,
      landed: url.pathname + url.search,
      status: res?.status() ?? null,
      conditions: throttled ? "CPU ×4 · Fast 4G" : "unthrottled",
      ttfb: Math.max(shift(m.ttfb) ?? 0, commitMs),
      fcp: shift(m.fcp),
      lcp: shift(m.lcp),
      lcpEl: m.lcpEl,
      cls: m.cls,
      longTasks: m.longTasks,
      tbt: m.tbt,
      lag: Math.round(lag),
      taps: [],
      shot: await page.screenshot().catch(() => undefined),
    };
    const taps = (o.taps ?? []).filter(
      (t) => t.only === undefined || t.only === o.viewport,
    );
    for (const [i, tap] of taps.entries()) {
      if (i > 0) {
        await page
          .reload({ waitUntil: "load", timeout: 180_000 })
          .catch(() => {});
      }
      await settle(page, 300);
      out.taps.push(await timeTap(page, tap, o.viewport === "phone"));
    }
    return out;
  } finally {
    await context.close().catch(() => {});
  }
}

async function timeTap(
  page: Page,
  tap: { name: string; selector: string },
  touch: boolean,
): Promise<TapMeasure> {
  const base = {
    name: tap.name,
    selector: tap.selector,
    nextPaint: null,
    event: null,
  };
  try {
    const el = page.locator(tap.selector).filter({ visible: true }).first();
    if ((await el.count()) === 0)
      return { ...base, error: "nothing visible matches" };
    await el.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => ({
      e: window.__vitals?.events.length ?? 0,
      t: window.__vitals?.taps.length ?? 0,
    }));
    if (touch) await el.tap({ timeout: 5_000 });
    else await el.click({ timeout: 5_000 });
    await page.waitForTimeout(1_000);
    const r = await page.evaluate((b) => {
      const v = window.__vitals;
      if (v === undefined) return null;
      const ev = v.events
        .slice(b.e)
        .filter((e) =>
          [
            "pointerdown",
            "pointerup",
            "click",
            "mousedown",
            "mouseup",
            "touchstart",
            "touchend",
          ].includes(e.name),
        );
      return {
        nextPaint: v.taps[b.t]?.nextPaint ?? null,
        event: ev.reduce<number | null>(
          (a, e) => (a === null || e.d > a ? e.d : a),
          null,
        ),
      };
    }, before);
    if (r === null)
      return { ...base, error: "the tap navigated away (a hard load)" };
    return { ...base, ...r };
  } catch (error) {
    return { ...base, error: firstLine(error) };
  }
}

const median = (xs: readonly (number | null | undefined)[]): number | null => {
  const v = xs
    .filter((x): x is number => typeof x === "number")
    .sort((a, b) => a - b);
  return v.length === 0 ? null : (v[Math.floor((v.length - 1) / 2)] ?? null);
};

/** The median of each figure over several runs of the same route (the last run's shot and element). */
export function medianOf(runs: readonly Measure[]): Measure {
  const last = runs.at(-1);
  if (last === undefined) throw new Error("no runs");
  const pick = (k: "ttfb" | "fcp" | "lcp" | "cls" | "longTasks" | "tbt") =>
    median(runs.map((r) => r[k]));
  return {
    ...last,
    ttfb: pick("ttfb"),
    fcp: pick("fcp"),
    lcp: pick("lcp"),
    cls: pick("cls"),
    longTasks: pick("longTasks"),
    tbt: pick("tbt"),
    taps: last.taps.map((t, i) => ({
      ...t,
      nextPaint: median(runs.map((r) => r.taps[i]?.nextPaint)),
      event: median(runs.map((r) => r.taps[i]?.event)),
    })),
  };
}

const LABEL: Readonly<Record<Metric, string>> = {
  ttfb: "TTFB",
  fcp: "FCP",
  lcp: "LCP",
  cls: "CLS",
  tbt: "TBT",
  longTasks: "long tasks",
  tap: "next paint",
};
const show = (k: Metric, x: number) =>
  k === "cls"
    ? x.toFixed(3)
    : k === "longTasks"
      ? String(x)
      : `${Math.round(x)} ms`;

/**
 * A measure against its route's budget: one major finding per figure over its limit (a figure not
 * read is not judged), and whether the route has a budget at all. With no budget the route is
 * listed, and under `strict` it is a major row too.
 */
export function judgeVitals(
  route: string,
  viewport: Viewport,
  theme: string,
  m: Measure,
  budget: Budget,
  { strict }: { strict: boolean },
): { findings: Finding[]; unbudgeted: boolean } {
  const where = {
    route,
    viewport,
    theme,
    tool: "vitals" as const,
    severity: "major" as const,
  };
  const limits = limitsFor(budget, route, viewport);
  if (limits === null)
    return {
      unbudgeted: true,
      findings: strict
        ? [
            {
              ...where,
              rule: "vitals/no-budget",
              what: `no budget recorded for "${route}" in vitals-budget.json`,
              selector: "",
            },
          ]
        : [],
    };
  const findings: Finding[] = [];
  for (const k of METRICS) {
    if (k === "tap") continue;
    const x = m[k];
    const limit = limits[k];
    if (typeof x !== "number" || limit === undefined || x <= limit) continue;
    findings.push({
      ...where,
      rule: `vitals/${k}`,
      what: `${LABEL[k]} ${show(k, x)} over ${show(k, limit)}${k === "lcp" && m.lcpEl ? ` (LCP element ${m.lcpEl})` : ""}`,
      selector: "",
    });
  }
  for (const t of m.taps) {
    const limit = limits.tap;
    if (t.error !== undefined) {
      findings.push({
        ...where,
        severity: "minor",
        rule: "vitals/tap-missed",
        what: `tap "${t.name}": ${t.error}`,
        selector: t.selector,
      });
      continue;
    }
    const x = t.nextPaint ?? t.event;
    if (limit === undefined || x === null || x <= limit) continue;
    findings.push({
      ...where,
      rule: "vitals/tap",
      what: `tap "${t.name}": next paint ${Math.round(x)} ms over ${limit} ms`,
      selector: t.selector,
    });
  }
  return { findings, unbudgeted: false };
}
