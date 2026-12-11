// Ported from node-red-config tools/review-harness/a11y.mjs (axe, the Tab walk, the wrap) for
// `qa a11y` (qa.ts). Per page:
//
//   axe       axe-core (pinned in package.json) over the settled page, WCAG 2.0/2.1 A and AA and
//             WCAG 2.2 AA only (AXE_TAGS); critical is a blocker, serious major, the rest minor.
//   focus     a Tab walk from the top of the page, up to `tabs` stops, ending when focus comes back
//             to the first. Each stop is read once the page's motion has finished (a stop read
//             mid-transition saw a ring that was still fading in as no ring). A stop is judged by
//             the focused node's OWN paint: its outline (a visible one), box-shadow, background and
//             border colours, against the same node's paint at rest, read before the walk with
//             nothing focused. Equal is `focus-not-painted`: `:focus-visible` matching proves
//             nothing if it paints nothing. A node that paints nothing itself (no box, hidden, its
//             own opacity 0) is `focus-hidden`; an ancestor's opacity is not asked, since a sheet
//             fading in holds its controls at an ancestor's 0 for its first frames. A <body> stop
//             between the document's last tabbable and its first is the browser's own wrap, not a
//             loss (markWraps); any other <body> stop is `focus-lost`.
//   targets   phone only: each visible control under 44×44 (AGENTS.md § Layout), its hit area
//             probed with elementFromPoint so a pseudo-element that extends it counts. Under 24 px
//             (WCAG 2.2's 2.5.8 floor) is major, under 44 minor. A link inside running text is
//             WCAG's inline exception and is not judged.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import { waitForMotion } from "./lib.ts";
import { installKit } from "./qa-page.ts";
import type { Finding, Severity, Where } from "./qa-report.ts";

/** The axe rule tags a run is held to. */
export const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

/** How long a Tab stop waits for the page's motion before it is read. */
export const STOP_SETTLE_MS = 1_500;
/** The smallest touch target AGENTS.md allows, and WCAG 2.2's AA floor. */
export const TARGET_PX = 44;
export const TARGET_FLOOR_PX = 24;

let axeSource: string | null = null;
function axe(): string {
  axeSource ??= readFileSync(
    createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
    "utf8",
  );
  return axeSource;
}

export interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: { target: string; html: string; summary: string }[];
}

/** axe over the page as it stands: its violations under AXE_TAGS. */
export async function runAxe(page: Page): Promise<AxeViolation[]> {
  const has = () =>
    page.evaluate(() => typeof (window as { axe?: unknown }).axe === "object");
  if (!(await has().catch(() => false))) {
    await page.addScriptTag({ content: axe() }).catch(() => {});
    // A page whose CSP refused the tag: evaluated through the protocol instead.
    if (!(await has().catch(() => false))) await page.evaluate(axe());
  }
  return page.evaluate(
    async (tags) => {
      type Run = (
        ctx: Document,
        o: object,
      ) => Promise<{
        violations: {
          id: string;
          impact?: string | null;
          help: string;
          helpUrl: string;
          nodes: { target: unknown[]; html: string; failureSummary?: string }[];
        }[];
      }>;
      const a = (window as unknown as { axe: { run: Run } }).axe;
      const r = await a.run(document, {
        runOnly: { type: "tag", values: tags },
        resultTypes: ["violations"],
      });
      return r.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help,
        helpUrl: v.helpUrl,
        nodes: v.nodes.map((n) => ({
          target: n.target
            .map((t) => (Array.isArray(t) ? t.join(" ") : String(t)))
            .join(" "),
          html: n.html.slice(0, 200),
          summary: (n.failureSummary ?? "").slice(0, 400),
        })),
      }));
    },
    [...AXE_TAGS],
  );
}

const AXE_SEVERITY: Readonly<Record<string, Severity>> = {
  critical: "blocker",
  serious: "major",
};

/** One finding per failing node. */
export function axeFindings(
  violations: readonly AxeViolation[],
  where: Where,
): Finding[] {
  return violations.flatMap((v) =>
    v.nodes.map((n) => {
      // "Fix any of the following:\n  Element does not have …": the first specific line.
      const line =
        n.summary
          .split("\n")
          .map((s) => s.trim())
          .find(
            (s) => s !== "" && !/^Fix (any|all) of the following:?$/.test(s),
          ) ?? "";
      return {
        ...where,
        tool: "a11y" as const,
        severity: AXE_SEVERITY[v.impact ?? ""] ?? "minor",
        rule: `axe/${v.id}`,
        what: `${v.help}${line ? `: ${line}` : ""}`.slice(0, 240),
        selector: n.target,
      };
    }),
  );
}

export interface Stop {
  n: number;
  what: string;
  selector?: string;
  atBody: boolean;
  lost: boolean;
  first: boolean;
  last: boolean;
  /** The focused node paints itself (a box, not hidden, its own opacity not 0). */
  painted?: boolean;
  /** Its focus paint differs from its paint at rest; null when there was nothing to compare. */
  ringDrawn?: boolean | null;
  wrapped?: boolean;
  cycle?: boolean;
}

/**
 * The walk with each <body> stop that sits between the document's last tabbable and its first (or
 * ends the walk right after the last) marked `wrapped` and no longer lost: Tab past the last control
 * leaves the document, and the next Tab comes back at the top. Any other <body> stop stays lost.
 */
export function markWraps(stops: readonly Stop[]): Stop[] {
  return stops.map((s, i) => {
    const next = stops[i + 1];
    return s.atBody &&
      stops[i - 1]?.last === true &&
      (next === undefined || next.first === true)
      ? { ...s, lost: false, wrapped: true }
      : s;
  });
}

/** Plain JavaScript run in the page: every tabbable's paint at rest, by a `data-qa-id` it is given. */
function restingPaint(): void {
  const qa = window.__qa;
  if (qa === undefined) return;
  (document.activeElement as HTMLElement | null)?.blur?.();
  let n = 0;
  for (const el of qa.tabbables()) {
    el.dataset.qaId ??= `q${n++}`;
    el.dataset.qaRest = qa.paintOf(el);
  }
}

/** Plain JavaScript run in the page: what has focus now. */
function focusNow() {
  const qa = window.__qa;
  const el = document.activeElement as HTMLElement | null;
  if (
    qa === undefined ||
    el === null ||
    el === document.body ||
    el === document.documentElement
  ) {
    return { atBody: true, what: "body" } as const;
  }
  const tabbable = qa.tabbables();
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  el.dataset.qaId ??= `f${Math.random().toString(36).slice(2)}`;
  return {
    atBody: false,
    what: qa.describe(el),
    selector: qa.selectorOf(el),
    id: el.dataset.qaId,
    rest: el.dataset.qaRest ?? null,
    paint: qa.paintOf(el),
    painted:
      r.width > 0 &&
      r.height > 0 &&
      cs.visibility !== "hidden" &&
      Number(cs.opacity) !== 0,
    first: el === tabbable[0],
    last: el === tabbable.at(-1),
  } as const;
}

/** Plain JavaScript run in the page: the paint of the node with `data-qa-id=id` with focus taken off it, then focus put back. */
function paintUnfocused(id: string): string | null {
  const qa = window.__qa;
  const el = document.querySelector<HTMLElement>(`[data-qa-id="${id}"]`);
  if (qa === undefined || el === null) return null;
  el.blur();
  // Transitions are skipped for this read: the style is resolved at once, not mid-fade.
  const was = el.style.transition;
  el.style.transition = "none";
  const out = qa.paintOf(el);
  el.style.transition = was;
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  return out;
}

/**
 * Up to `tabs` Tab presses from the top of the page, each stop read once the motion has settled,
 * with each wrap marked. Ends at the first stop come round again.
 */
export async function tabWalk(
  page: Page,
  { tabs, settleMs = STOP_SETTLE_MS }: { tabs: number; settleMs?: number },
): Promise<Stop[]> {
  await installKit(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(restingPaint);
  await waitForMotion(page, settleMs);
  const stops: Stop[] = [];
  let firstId: string | null = null;
  for (let i = 1; i <= tabs; i++) {
    await page.keyboard.press("Tab");
    await waitForMotion(page, settleMs);
    const f = await page.evaluate(focusNow);
    if (f.atBody) {
      stops.push({
        n: i,
        what: "body",
        atBody: true,
        lost: true,
        first: false,
        last: false,
      });
      continue;
    }
    if (firstId === null) firstId = f.id;
    else if (f.id === firstId) {
      stops.push({
        n: i,
        what: f.what,
        atBody: false,
        lost: false,
        first: f.first,
        last: f.last,
        cycle: true,
      });
      break;
    }
    const rest = f.rest ?? (await page.evaluate(paintUnfocused, f.id));
    if (f.rest === null) await waitForMotion(page, settleMs);
    stops.push({
      n: i,
      what: f.what,
      selector: f.selector,
      atBody: false,
      lost: !f.painted,
      painted: f.painted,
      ringDrawn: rest === null ? null : rest !== f.paint,
      first: f.first,
      last: f.last,
    });
  }
  return markWraps(stops);
}

/** A walk's findings: a lost focus, a hidden one, and each stop whose focus paints nothing. */
export function walkFindings(stops: readonly Stop[], where: Where): Finding[] {
  const out: Finding[] = [];
  const at = (s: Stop, rule: string, what: string): Finding => ({
    ...where,
    tool: "a11y",
    severity: "major",
    rule,
    what,
    selector: s.selector ?? "",
  });
  let lostOnce = false;
  for (const s of stops) {
    if (s.cycle || s.wrapped) continue;
    if (s.atBody) {
      if (!lostOnce)
        out.push(
          at(
            s,
            "focus-lost",
            `Tab stop ${s.n} fell to <body>, not at the wrap`,
          ),
        );
      lostOnce = true;
    } else if (s.painted === false)
      out.push(
        at(
          s,
          "focus-hidden",
          `focus is on ${s.what}, which paints nothing itself`,
        ),
      );
    else if (s.ringDrawn === false)
      out.push(
        at(
          s,
          "focus-not-painted",
          `${s.what} looks the same focused as at rest (outline, shadow, background, border)`,
        ),
      );
  }
  return out;
}

export interface Target {
  selector: string;
  what: string;
  width: number;
  height: number;
  reaches44: boolean;
  reaches24: boolean;
}

/** Plain JavaScript run in the page: every visible control whose hit area is under `px`. */
function smallTargets({ px, floor }: { px: number; floor: number }): Target[] {
  const qa = window.__qa;
  if (qa === undefined) return [];
  const CONTROLS =
    "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=option], [tabindex]:not([tabindex='-1'])";
  const out: Target[] = [];
  const seen = new Set<Element>();
  for (const raw of document.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (!qa.visible(raw) || raw.closest("[inert], [aria-hidden=true]") !== null)
      continue;
    // A control inside another is the outer one's target.
    if (raw.parentElement?.closest(CONTROLS) != null) continue;
    let el: HTMLElement = raw;
    const input = raw as HTMLInputElement;
    if (raw.tagName === "INPUT" && input.labels && input.labels.length > 0) {
      el = input.labels[0] as HTMLElement;
    }
    if (seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    // A visually hidden input (sr-only) is pressed through its label, judged there.
    if (r.width <= 1 || r.height <= 1) continue;
    if (r.width >= px && r.height >= px) continue;
    // WCAG 2.5.8's inline exception: a link in a sentence.
    if (
      el.tagName === "A" &&
      getComputedStyle(el).display === "inline" &&
      (el.parentElement?.innerText.trim().length ?? 0) >
        el.innerText.trim().length + 2
    )
      continue;
    el.scrollIntoView({ block: "center", inline: "center" });
    const b = el.getBoundingClientRect();
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    const hits = (x: number, y: number) => {
      const h = document.elementFromPoint(x, y);
      return h !== null && (h === el || el.contains(h) || h === raw);
    };
    const reaches = (half: number) =>
      hits(cx - half, cy) &&
      hits(cx + half, cy) &&
      hits(cx, cy - half) &&
      hits(cx, cy + half);
    const probed = hits(cx, cy);
    out.push({
      selector: qa.selectorOf(raw),
      what: qa.describe(raw),
      width: Math.round(r.width),
      height: Math.round(r.height),
      reaches44: probed && reaches(px / 2 - 0.5),
      reaches24:
        (r.width >= floor && r.height >= floor) ||
        (probed && reaches(floor / 2 - 0.5)),
    });
  }
  window.scrollTo(0, 0);
  return out;
}

/** The touch-target findings on `page` (phone). */
export async function targetFindings(
  page: Page,
  where: Where,
): Promise<Finding[]> {
  await installKit(page);
  const small = await page.evaluate(smallTargets, {
    px: TARGET_PX,
    floor: TARGET_FLOOR_PX,
  });
  return small
    .filter((t) => !t.reaches44)
    .map((t) => ({
      ...where,
      tool: "a11y" as const,
      severity: t.reaches24 ? ("minor" as const) : ("major" as const),
      rule: "touch-target",
      what: `${t.what} is ${t.width}×${t.height} px, under ${TARGET_PX}×${TARGET_PX}${t.reaches24 ? "" : ` (and under WCAG's ${TARGET_FLOOR_PX} px floor)`}`,
      selector: t.selector,
    }));
}

/** Every a11y finding on a settled page: axe, then touch targets (`touch`), then the Tab walk (`tabs` > 0). */
export async function checkA11yPage(
  page: Page,
  where: Where,
  { tabs, touch }: { tabs: number; touch: boolean },
): Promise<Finding[]> {
  const out = axeFindings(await runAxe(page), where);
  if (touch) out.push(...(await targetFindings(page, where)));
  if (tabs > 0) out.push(...walkFindings(await tabWalk(page, { tabs }), where));
  return out;
}
