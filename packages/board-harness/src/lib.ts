// Ported from node-red-config tools/review-harness/lib.mjs (the parts board-shot needs).
//
// Browser helpers shared by board-shot, step-run and tap: settling a page before a shot, waiting
// out motion, hydration and first paint, dropping a write for `offline`, and closing a page that
// will not close. Dropped from Fettle's lib: the health-app target and env reading, profiles,
// People switcher, device stubs and HMR filtering (L13: health-only, or replaced by session.ts).
import type { Locator, Page, Request, Route } from "playwright";

/** The first line of an error's message, for a one-line report. */
export function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split("\n").find((l) => l.trim() !== "") ?? text;
}

/** A bearer token or cookie value in a message, hidden. */
export function redact(value: string): string {
  return value
    .replace(/(bearer\s+)[\w.-]+/gi, "$1…")
    .replace(/(session_token=)[^;\s]+/gi, "$1…");
}

/**
 * Is this animation's timing a clock rather than motion? A linear animation of a second or more
 * counts time down (an Undo strip's countdown): waiting for it waits out the receipt itself. Plain
 * JavaScript, since it is also sent to the page.
 */
export function isClock(
  timing: { duration?: unknown; easing?: unknown } | undefined,
): boolean {
  return (
    typeof timing?.duration === "number" &&
    timing.duration >= 1_000 &&
    timing.easing === "linear"
  );
}

/** Plain JavaScript run in the page: every running finite animation that is not a clock, finished, or `capMs`. */
function motionSettled(
  clock: (t: unknown) => boolean,
  capMs: number,
): Promise<boolean> {
  return Promise.race([
    Promise.all(
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            Number.isFinite(a.effect?.getComputedTiming().endTime) &&
            !clock(a.effect?.getTiming()),
        )
        .map((a) => a.finished.catch(() => {})),
    ),
    new Promise((r) => setTimeout(r, capMs)),
  ]).then(() => true);
}

/** Waits for the page's motion (each running, finite animation that is not a clock) to finish, at most `capMs`. */
export async function waitForMotion(page: Page, capMs: number): Promise<void> {
  // Sent as an expression, so the page's CSP never sees an eval of a function object.
  await page
    .evaluate(
      `(${motionSettled.toString()})(${isClock.toString()}, ${Number(capMs)})`,
    )
    .catch(() => {});
}

/**
 * Quiet enough to photograph, in order: no Next dev indicator saying "Rendering" or "Compiling",
 * the network idle, every finite animation finished (never a clock), the fonts, then a beat. Each
 * wait is bounded; none fails the shot. `animations: false` skips the animation wait.
 */
export async function settle(
  page: Page,
  beatMs = 400,
  { animations = true }: { animations?: boolean } = {},
): Promise<void> {
  await page
    .waitForFunction(
      () =>
        ![...document.querySelectorAll("nextjs-portal")].some((el) =>
          /Rendering|Compiling/.test(el.shadowRoot?.textContent ?? ""),
        ),
      null,
      { timeout: 20_000, polling: 200 },
    )
    .catch(() => {});
  await page
    .waitForLoadState("networkidle", { timeout: 10_000 })
    .catch(() => {});
  if (animations) await waitForMotion(page, 3_000);
  await page
    .evaluate(() => document.fonts.ready.then(() => true))
    .catch(() => {});
  await page.waitForTimeout(beatMs);
}

/** The Next dev indicator stands over the foot of the screen and takes a tap meant for what is under it. */
export const HIDE_DEV_BADGE = "nextjs-portal { display: none !important; }";
export async function hideDevBadge(page: Page): Promise<void> {
  await page.addStyleTag({ content: HIDE_DEV_BADGE }).catch(() => {});
}

/** Waits until React has wired `locator` (it hangs its props on the node), at most `timeoutMs`. */
export async function whenHydrated(
  locator: Locator,
  timeoutMs = 10_000,
): Promise<void> {
  if (timeoutMs <= 0) return;
  await locator
    .evaluate(
      (node, ms) =>
        new Promise((done) => {
          const until = Date.now() + ms;
          const hydrated = (el: Element | null) =>
            el !== null &&
            Object.keys(el).some((k) => k.startsWith("__reactProps"));
          const tick = () => {
            if (
              hydrated(node) ||
              hydrated(node.closest("button, a, [role]")) ||
              Date.now() > until
            ) {
              done(true);
            } else {
              setTimeout(tick, 100);
            }
          };
          tick();
        }),
      timeoutMs,
    )
    .catch(() => {});
}

/** A route's first paint after a navigation: `load`, then no loading skeleton left. Bounded. */
export async function firstPaint(
  page: Page,
  timeoutMs = 20_000,
): Promise<void> {
  await page.waitForLoadState("load", { timeout: timeoutMs }).catch(() => {});
  await page
    .waitForFunction(
      () =>
        document.querySelector(
          "[data-skel], [data-skeleton], [data-slot=skeleton]",
        ) === null,
      null,
      { timeout: timeoutMs, polling: 200 },
    )
    .catch(() => {});
}

/** The path the app's GraphQL client posts to (services/client's urql client). */
export const GRAPHQL_PATH = "/api/graphql";

/** Is this request a write: a POST to the GraphQL endpoint whose document is a mutation? */
export function isMutation(
  req: Pick<Request, "method" | "url" | "postData">,
): boolean {
  if (req.method() !== "POST") return false;
  let path: string;
  try {
    path = new URL(req.url()).pathname;
  } catch {
    return false;
  }
  if (!path.endsWith(GRAPHQL_PATH)) return false;
  return /(^|[{\s"])mutation\b/.test(req.postData() ?? "");
}

/**
 * OFFLINE (L13). The next mutation the page posts to /api/graphql fails as a dropped connection
 * would; the one after it goes through. The write is aborted before the handler is removed:
 * removing it first takes the paused request out of interception and the abort then throws.
 */
export async function failNextWrite(
  page: Page,
): Promise<{ dropped: () => boolean }> {
  let failed = false;
  const drop = async (route: Route) => {
    if (failed || !isMutation(route.request())) {
      await route.fallback().catch(() => {});
      return;
    }
    failed = true;
    await route.abort("internetdisconnected").catch(() => {});
    await page.unroute("**/*", drop).catch(() => {});
  };
  await page.route("**/*", drop);
  return { dropped: () => failed };
}

/** How long one `page.close()` may take before closePage tries again. */
export const CLOSE_WAIT_MS = 10_000;

/**
 * Closes `page`, never waiting on it forever: a close sent while a cross-document navigation
 * commits is acknowledged and never happens. Once that navigation has landed, a second close goes
 * through. Never throws.
 */
export async function closePage(
  page: Page | null,
  { waitMs = CLOSE_WAIT_MS }: { waitMs?: number } = {},
): Promise<boolean> {
  if (!page || page.isClosed()) return true;
  const closed = () =>
    new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), waitMs);
      void page
        .close()
        .catch(() => {})
        .then(() => {
          clearTimeout(timer);
          done(true);
        });
    });
  if (await closed()) return true;
  await page.waitForLoadState("load", { timeout: waitMs }).catch(() => {});
  if (await closed()) return true;
  console.error(
    `   a page would not close after ${Math.round((2 * waitMs) / 1000)} s (${page.url()}): left open`,
  );
  return false;
}

/** PNG width and height from its header. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Screenshot options every shot shares: the caret as it stands. */
export const SHOT_OPTIONS = Object.freeze({ caret: "initial" as const });
