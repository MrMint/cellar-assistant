// Ported from node-red-config tools/review-harness/a11y.mjs (axe, the Tab walk, the wrap) for
// `qa a11y` (qa.ts). Per page:
//
//   axe       axe-core (pinned in package.json) over the settled page, WCAG 2.0/2.1 A and AA and
//             WCAG 2.2 AA only (AXE_TAGS); critical is a blocker, serious major, the rest minor.
//   focus     a Tab walk from the top of the page, up to `tabs` stops, ending when focus comes back
//             to the first. Each stop is read once the page's motion has finished (a stop read
//             mid-transition saw a ring that was still fading in as no ring). A stop is judged by
//             the focused node's paint: its outline (a visible one), box-shadow, background and
//             border colours, and the same of its ::before and ::after (a stretched link rings its
//             ::after), against the same node's paint at rest, read before the walk with nothing
//             focused. When those are equal, its nearest three ancestors are compared focused and
//             with focus taken off (a field's wrapper rings on :focus-within). Equal again is
//             `focus-not-painted`: `:focus-visible` matching proves nothing if it paints nothing.
//             A node that paints nothing itself (no box, hidden, its
//             own opacity 0) is `focus-hidden`; an ancestor's opacity is not asked, since a sheet
//             fading in holds its controls at an ancestor's 0 for its first frames. A <body> stop
//             between the document's last tabbable and its first is the browser's own wrap, not a
//             loss (markWraps); any other <body> stop is `focus-lost`.
//   targets   phone only: each visible control under 44×44 (AGENTS.md § Layout), judged by its hit
//             area: the control and every label that activates it, probed with elementFromPoint so
//             a pseudo-element that extends it counts, from the middle of the area it hits (a
//             title link on a row's top line whose ::after covers the row reaches 44). Under 24 px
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
          nodes: {
            target: unknown[];
            html: string;
            failureSummary?: string;
            element?: Element;
          }[];
        }[];
      }>;
      const a = (window as unknown as { axe: { run: Run } }).axe;
      const r = await a.run(document, {
        runOnly: { type: "tag", values: tags },
        resultTypes: ["violations"],
        elementRef: true,
      });
      // The node's text a sighted person reads: aria-hidden and hidden subtrees left out.
      const seenText = (n: Node): string => {
        if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? "";
        if (!(n instanceof Element)) return "";
        if (
          n.getAttribute("aria-hidden") === "true" ||
          (n instanceof HTMLElement && n.hidden)
        )
          return "";
        return [...n.childNodes].map(seenText).join(" ");
      };
      const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
      // axe's experimental label-content-name-mismatch counts aria-hidden text as visible (an
      // avatar initial beside "Me"): a node whose name holds all its unhidden text is not a miss.
      const falseMismatch = (el: Element | undefined) => {
        const name = el?.getAttribute("aria-label");
        if (el === undefined || name == null) return false;
        const text = norm(seenText(el));
        return text === "" || norm(name).includes(text);
      };
      return r.violations
        .map((v) =>
          v.id === "label-content-name-mismatch"
            ? { ...v, nodes: v.nodes.filter((n) => !falseMismatch(n.element)) }
            : v,
        )
        .filter((v) => v.nodes.length > 0)
        .map((v) => ({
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
    up: qa.ancestorPaint(el),
    painted:
      r.width > 0 &&
      r.height > 0 &&
      cs.visibility !== "hidden" &&
      Number(cs.opacity) !== 0,
    first: el === tabbable[0],
    last: el === tabbable.at(-1),
  } as const;
}

/**
 * Plain JavaScript run in the page: the paint of the node with `data-qa-id=id`, and of its
 * ancestors, with focus taken off it, then focus put back. Transitions are off for the read (on the
 * node, its pseudo-elements and its ancestors), so the style is resolved at once, not mid-fade.
 */
function paintUnfocused(id: string): { self: string; up: string } | null {
  const qa = window.__qa;
  const el = document.querySelector<HTMLElement>(`[data-qa-id="${id}"]`);
  if (qa === undefined || el === null) return null;
  const still = document.createElement("style");
  still.textContent =
    "*,*::before,*::after{transition:none!important;animation-play-state:paused!important}";
  document.head.append(still);
  el.blur();
  const out = { self: qa.paintOf(el), up: qa.ancestorPaint(el) };
  still.remove();
  el.focus({ preventScroll: true, focusVisible: true });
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
    // The node's own paint (with its pseudo-elements) against its paint at rest; when that shows
    // nothing, its nearest ancestors focused against the same ancestors with focus taken off (a
    // field's wrapper rings on :focus-within). The ancestors are read blurred, not at rest, so a
    // header that gains a background on scroll is not taken for a ring.
    let rest = f.rest;
    let ringDrawn: boolean | null = null;
    if (rest === null || rest === f.paint) {
      const off = await page.evaluate(paintUnfocused, f.id);
      await waitForMotion(page, settleMs);
      rest ??= off?.self ?? null;
      if (rest !== null)
        ringDrawn = rest !== f.paint || (off !== null && off.up !== f.up);
    } else ringDrawn = true;
    stops.push({
      n: i,
      what: f.what,
      selector: f.selector,
      atBody: false,
      lost: !f.painted,
      painted: f.painted,
      ringDrawn,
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
    // The hit area is the control and every label that activates it (a <label for> or a wrapping
    // label, for an input, a button or a switch): pressing any of them presses the control.
    const labels = [
      ...((raw as HTMLInputElement | HTMLButtonElement).labels ?? []),
    ] as HTMLElement[];
    const parts = [raw, ...labels].filter((e) => {
      const r = e.getBoundingClientRect();
      // A visually hidden input (sr-only) is pressed through its label, judged there.
      return r.width > 1 && r.height > 1;
    });
    if (parts.length === 0 || parts.some((e) => seen.has(e))) continue;
    for (const e of parts) seen.add(e);
    const boxes = parts.map((e) => e.getBoundingClientRect());
    if (boxes.some((r) => r.width >= px && r.height >= px)) continue;
    // WCAG 2.5.8's inline exception: a link in a sentence.
    if (
      raw.tagName === "A" &&
      getComputedStyle(raw).display === "inline" &&
      // innerText, not textContent: hidden text is no sentence to sit in (F-6).
      // biome-ignore lint/performance/useDomNodeTextContent: rendered text is the point here
      (raw.parentElement?.innerText.trim().length ?? 0) >
        // biome-ignore lint/performance/useDomNodeTextContent: rendered text is the point here
        raw.innerText.trim().length + 2
    )
      continue;
    raw.scrollIntoView({ block: "center", inline: "center" });
    // Where the hit area can reach: each part's box with a target's width around it, and, for a
    // part with a positioned ::before or ::after, that pseudo-element's containing block (a
    // stretched link's ::after covers its row, which can sit well off the link's own box).
    let top = Number.POSITIVE_INFINITY;
    let left = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    const grow = (r: DOMRect, by: number) => {
      top = Math.min(top, r.top - by);
      left = Math.min(left, r.left - by);
      bottom = Math.max(bottom, r.bottom + by);
      right = Math.max(right, r.right + by);
    };
    // The subtrees a probe answers to: a part's containing block, or its parent. Anything drawn
    // over them from elsewhere (a tab bar, a sheet's header, a sticky footer the row has scrolled
    // under) is the page's chrome at this scroll position, not the control's size, so a probe
    // looks through it.
    const scopes: Element[] = [];
    // Each part's box and each of its positioned pseudo-elements' boxes (Chrome resolves their
    // inset and size), for a point no probe can see.
    const areas: {
      left: number;
      top: number;
      right: number;
      bottom: number;
    }[] = [];
    for (const e of parts) {
      const box = e.getBoundingClientRect();
      grow(box, px);
      areas.push(box);
      const pseudos = (["::before", "::after"] as const)
        .map((w) => getComputedStyle(e, w))
        .filter(
          (cs) =>
            cs.content !== "none" &&
            cs.content !== "normal" &&
            cs.position === "absolute",
        );
      let scope: Element = e.parentElement ?? e;
      if (pseudos.length > 0)
        for (let c: Element | null = e; c !== null; c = c.parentElement) {
          const cs = getComputedStyle(c);
          if (cs.position !== "static" || cs.transform !== "none") {
            const cb = c.getBoundingClientRect();
            grow(cb, 0);
            if (c !== e) scope = c;
            for (const ps of pseudos) {
              const l = cb.left + c.clientLeft + Number.parseFloat(ps.left);
              const t = cb.top + c.clientTop + Number.parseFloat(ps.top);
              const w = Number.parseFloat(ps.width);
              const h = Number.parseFloat(ps.height);
              if ([l, t, w, h].every(Number.isFinite))
                areas.push({ left: l, top: t, right: l + w, bottom: t + h });
            }
            break;
          }
        }
      scopes.push(scope);
    }
    // The topmost element of the control's own subtrees at a point; where none is (the row is
    // clipped by a sheet resting at its peek, or covered), the boxes decide.
    const hits = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const h = document
        .elementsFromPoint(x, y)
        .find((t) => scopes.some((s) => s === t || s.contains(t)));
      if (h === undefined)
        return areas.some(
          (a) => x >= a.left && x < a.right && y >= a.top && y < a.bottom,
        );
      return parts.some((e) => e === h || e.contains(h));
    };
    // From each part's centre: the hit area's extent down a vertical line, then across a
    // horizontal one through the middle of that, then the probe from the middle of both. The best
    // part wins.
    const extent = (from: number, to: number, at: (v: number) => boolean) => {
      let lo = Number.POSITIVE_INFINITY;
      let hi = Number.NEGATIVE_INFINITY;
      for (let v = Math.ceil(from); v <= to; v += 2)
        if (at(v)) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      return lo > hi ? null : { lo, hi };
    };
    let best = { w: 0, h: 0, reaches44: false, reaches24: false };
    for (const b of boxes) {
      const x0 = b.left + b.width / 2;
      const ys = extent(top, bottom, (y) => hits(x0, y));
      const cy = ys === null ? b.top + b.height / 2 : (ys.lo + ys.hi) / 2;
      const xs = extent(left, right, (x) => hits(x, cy));
      const cx = xs === null ? x0 : (xs.lo + xs.hi) / 2;
      const reaches = (half: number) =>
        hits(cx, cy) &&
        hits(cx - half, cy) &&
        hits(cx + half, cy) &&
        hits(cx, cy - half) &&
        hits(cx, cy + half);
      const w = xs === null ? b.width : Math.max(b.width, xs.hi - xs.lo + 1);
      const h = ys === null ? b.height : Math.max(b.height, ys.hi - ys.lo + 1);
      const r44 = reaches(px / 2 - 0.5);
      const r24 =
        (b.width >= floor && b.height >= floor) || reaches(floor / 2 - 0.5);
      if (
        Number(r44) * 2 + Number(r24) >
          Number(best.reaches44) * 2 + Number(best.reaches24) ||
        (r44 === best.reaches44 &&
          r24 === best.reaches24 &&
          w * h > best.w * best.h)
      )
        best = { w, h, reaches44: r44, reaches24: r24 };
    }
    out.push({
      selector: qa.selectorOf(raw),
      what: qa.describe(raw),
      width: Math.round(best.w),
      height: Math.round(best.h),
      reaches44: best.reaches44,
      reaches24: best.reaches24,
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
