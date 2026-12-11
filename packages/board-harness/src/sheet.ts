// `qa sheet`: one opener on a settled page, and the sheet it opens, checked as a person meets it.
// The arrival half of node-red-config tools/review-harness/motion.mjs `--assert-sheet` (watchSheet:
// a frame loop that reads the NEW dialog from its first frame), and a11y.mjs `dialogCheck` (focus
// inside, Tab held) with Escape and the return of focus added.
//
//   arrives      a new role=dialog (or open <dialog>) stands visible within `arriveMs` of the tap,
//                else `sheet-did-not-open` (blocker).
//   entrance     from its first frame until no animation on it or its ancestors is running and its
//                top and painted opacity have held still for SETTLE_FRAMES frames. Over `budgetMs`
//                is `sheet-entrance-slow` (minor). The budget: vaul's own settle, VAUL_SETTLE_MS
//                500 ms (services/client/src/components/app/sheet-physics.ts), which outlasts
//                lib/motion.ts `spring.sheet` (settles in about 350 ms), plus 100 ms of frame slack.
//   focus        once it has arrived, focus is inside it, else `sheet-focus-not-moved` (major).
//   Tab          Tab and Shift+Tab, one more press than the sheet has stops, never leave it, else
//                `sheet-tab-escapes` (major). Checked from inside: when focus did not move in, the
//                walk starts at its first control, so the two failures are told apart.
//   Escape       closes it within CLOSE_MS, else `sheet-escape-does-not-close` (major).
//   return       focus comes back to the opener (or a node inside it), else `sheet-focus-not-returned`.
//
// Every finding's selector is the opener's, since that is how a reader finds the sheet again.
import type { Page } from "playwright";
import { waitForMotion, whenHydrated } from "./lib.ts";
import { installKit } from "./qa-page.ts";
import type { Finding, Severity, Where } from "./qa-report.ts";

export const SHEET_ENTRANCE_BUDGET_MS = 600;
export const ARRIVE_MS = 3_000;
export const CLOSE_MS = 2_000;
export const SETTLE_FRAMES = 3;
const DIALOG = "[role=dialog], [role=alertdialog], dialog[open]";

export interface SheetResult {
  findings: Finding[];
  /** First frame to settled, in ms; null when it never arrived or never settled. */
  entranceMs: number | null;
}

interface Watch {
  t0: number | null;
  settledMs: number | null;
  done: boolean;
  giveUp: number;
}

declare global {
  interface Window {
    __qaSheet?: Watch;
  }
}

/**
 * Plain JavaScript run in the page before the tap: from the first frame a dialog that was not
 * visible before stands visible, reads its top, its painted opacity (its own times every
 * ancestor's) and whether any finite animation on it, inside it or on an ancestor is running, until
 * it has held still for `frames` frames or `maxMs` has passed. Marks it `data-qa-sheet`.
 */
function watchSheet({
  selector,
  frames,
  maxMs,
}: {
  selector: string;
  frames: number;
  maxMs: number;
}): void {
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect();
    return (
      r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"
    );
  };
  const before = new Set(
    [...document.querySelectorAll(selector)].filter(shown),
  );
  const rec: Watch = {
    t0: null,
    settledMs: null,
    done: false,
    giveUp: Number.POSITIVE_INFINITY,
  };
  window.__qaSheet = rec;
  let still = 0;
  let last = "";
  const opacity = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e !== null; e = e.parentElement)
      o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  const moving = (d: Element) =>
    document.getAnimations().some((a) => {
      const t = (a.effect as KeyframeEffect | null)?.target;
      return (
        a.playState === "running" &&
        Number.isFinite(a.effect?.getComputedTiming().endTime) &&
        t instanceof Element &&
        (d.contains(t) || t.contains(d))
      );
    });
  const frame = (now: number) => {
    const d = [...document.querySelectorAll(selector)]
      .filter((e) => !before.has(e) && shown(e))
      .at(-1);
    if (d !== undefined) {
      d.setAttribute("data-qa-sheet", "");
      if (rec.t0 === null) rec.t0 = now;
      const read = `${Math.round(d.getBoundingClientRect().top * 2) / 2}:${opacity(d).toFixed(3)}`;
      still = read === last && !moving(d) ? still + 1 : 0;
      last = read;
      if (still >= frames) {
        rec.settledMs = Math.round(now - rec.t0);
        rec.done = true;
        return;
      }
      if (now - rec.t0 > maxMs) {
        rec.done = true;
        return;
      }
    } else if (now > rec.giveUp) {
      rec.done = true;
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Plain JavaScript run in the page: where focus is, against the sheet and the opener. */
function focusPlace() {
  const el = document.activeElement;
  const qa = window.__qa;
  const atBody =
    el === null || el === document.body || el === document.documentElement;
  const sheet = document.querySelector("[data-qa-sheet]");
  const opener = document.querySelector("[data-qa-opener]");
  return {
    atBody,
    inSheet: !atBody && sheet !== null && sheet.contains(el),
    onOpener:
      !atBody &&
      opener !== null &&
      (opener === el || opener.contains(el) || (el?.contains(opener) ?? false)),
    what:
      atBody || el === null
        ? "body"
        : (qa?.describe(el) ?? el.tagName.toLowerCase()),
    stops: sheet === null || qa === undefined ? 0 : qa.tabbables(sheet).length,
  };
}

/** Plain JavaScript run in the page: whether the marked sheet has gone (removed, hidden, or closed). */
function sheetGone(): boolean {
  const d = document.querySelector("[data-qa-sheet]");
  if (d === null || !d.isConnected) return true;
  const r = d.getBoundingClientRect();
  return (
    r.width === 0 ||
    r.height === 0 ||
    getComputedStyle(d).visibility === "hidden" ||
    d.getAttribute("data-state") === "closed" ||
    d.closest("[aria-hidden=true], [inert]") !== null ||
    r.top >= window.innerHeight
  );
}

/**
 * Opens the sheet behind `opener` (a Playwright selector, or a list of them, of which the first the
 * page shows is tapped) and checks it (see the header).
 */
export async function checkSheet(
  page: Page,
  openers: string | readonly string[],
  {
    where,
    budgetMs = SHEET_ENTRANCE_BUDGET_MS,
    arriveMs = ARRIVE_MS,
  }: { where: Where; budgetMs?: number; arriveMs?: number },
): Promise<SheetResult> {
  const findings: Finding[] = [];
  const list = typeof openers === "string" ? [openers] : [...openers];
  let shown = null as string | null;
  for (const o of list) {
    if ((await page.locator(o).filter({ visible: true }).count()) > 0) {
      shown = o;
      break;
    }
  }
  const opener = shown ?? list.join(" | ");
  const find = (severity: Severity, rule: string, what: string) =>
    findings.push({
      ...where,
      tool: "sheet",
      severity,
      rule,
      what,
      selector: opener,
    });
  await installKit(page);
  const button = page.locator(opener).filter({ visible: true }).first();
  if ((await button.count()) === 0) {
    find(
      "minor",
      "sheet-opener-missing",
      `nothing visible matches the opener ${opener}`,
    );
    return { findings, entranceMs: null };
  }
  await whenHydrated(button);
  await button.evaluate((el) => el.setAttribute("data-qa-opener", ""));
  await page.evaluate(watchSheet, {
    selector: DIALOG,
    frames: SETTLE_FRAMES,
    maxMs: Math.max(budgetMs * 4, 3_000),
  });
  await button.click({ timeout: 5_000 });
  await page.evaluate((ms) => {
    if (window.__qaSheet) window.__qaSheet.giveUp = performance.now() + ms;
  }, arriveMs);
  await page
    .waitForFunction(() => window.__qaSheet?.done === true, null, {
      timeout: arriveMs + 15_000,
      polling: 50,
    })
    .catch(() => {});
  const watch = await page.evaluate(() => window.__qaSheet ?? null);
  if (watch === null || watch.t0 === null) {
    find(
      "blocker",
      "sheet-did-not-open",
      `tapping ${opener} opened no dialog within ${arriveMs} ms`,
    );
    return { findings, entranceMs: null };
  }
  const entranceMs = watch.settledMs;
  if (entranceMs === null || entranceMs > budgetMs)
    find(
      "minor",
      "sheet-entrance-slow",
      entranceMs === null
        ? `the sheet was still moving ${Math.max(budgetMs * 4, 3_000)} ms after it appeared`
        : `the entrance took ${entranceMs} ms, over the ${budgetMs} ms budget`,
    );
  await waitForMotion(page, 1_000);

  // Focus moved in.
  let at = await page.evaluate(focusPlace);
  if (!at.inSheet) {
    find(
      "major",
      "sheet-focus-not-moved",
      `focus stayed on ${at.what} after the sheet opened`,
    );
    await page.evaluate(() => {
      const d = document.querySelector("[data-qa-sheet]");
      if (d !== null) window.__qa?.tabbables(d)[0]?.focus();
    });
    at = await page.evaluate(focusPlace);
  }

  // Tab held.
  if (at.inSheet) {
    const presses = Math.min(Math.max(at.stops + 1, 3), 30);
    let escaped: string | null = null;
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let i = 1; i <= presses && escaped === null; i++) {
        await page.keyboard.press(key);
        const now = await page.evaluate(focusPlace);
        if (!now.inSheet)
          escaped = `${key} ${i} took focus out of the sheet, to ${now.what}`;
      }
      if (escaped !== null) break;
    }
    if (escaped !== null) {
      find("major", "sheet-tab-escapes", escaped);
      // Back inside, so Escape is pressed where a person would press it.
      await page.evaluate(() => {
        const d = document.querySelector("[data-qa-sheet]");
        if (d !== null) window.__qa?.tabbables(d)[0]?.focus();
      });
    }
  }

  // Escape closes it.
  await page.keyboard.press("Escape");
  const closed = await page
    .waitForFunction(sheetGone, null, { timeout: CLOSE_MS, polling: 50 })
    .then(
      () => true,
      () => false,
    );
  if (!closed) {
    find(
      "major",
      "sheet-escape-does-not-close",
      `Escape left the sheet open after ${CLOSE_MS} ms`,
    );
    return { findings, entranceMs };
  }

  // Focus comes back to the opener.
  await waitForMotion(page, 1_000);
  const back = await page
    .waitForFunction(
      () => {
        const el = document.activeElement;
        const o = document.querySelector("[data-qa-opener]");
        return o !== null && el !== null && (o === el || o.contains(el));
      },
      null,
      { timeout: 1_000, polling: 50 },
    )
    .then(
      () => true,
      () => false,
    );
  if (!back) {
    const now = await page.evaluate(focusPlace);
    find(
      "major",
      "sheet-focus-not-returned",
      `after Escape focus went to ${now.what}, not back to the opener`,
    );
  }
  return { findings, entranceMs };
}
