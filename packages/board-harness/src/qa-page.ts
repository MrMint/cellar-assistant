// What every qa check shares about a page: the two viewports, a context for a viewport and a theme,
// the in-page kit (a selector for a node, the document's tabbables, a node's own paint), and the
// guard that keeps a qa run read-only.
//
// THE KIT is installed into the page once per check (`installKit`) and read as `window.__qa`, so
// the functions each check sends with page.evaluate stay small and self-contained.
import type { Browser, BrowserContext, Page } from "playwright";
import { isMutation } from "./lib.ts";

export type Viewport = "phone" | "desk";
export type Theme = "dark" | "light";
export const VIEWPORT_NAMES: readonly Viewport[] = ["phone", "desk"];
export const THEME_NAMES: readonly Theme[] = ["dark", "light"];

/**
 * Phone is a touch phone (390×844, `hasTouch`, `isMobile`), so `pointer-coarse:` styles render as
 * on a phone; desk is 1280×800 with a mouse.
 */
export const VIEWPORTS: Readonly<
  Record<
    Viewport,
    {
      viewport: { width: number; height: number };
      hasTouch: boolean;
      isMobile: boolean;
    }
  >
> = {
  phone: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  },
  desk: {
    viewport: { width: 1280, height: 800 },
    hasTouch: false,
    isMobile: false,
  },
};

/** A fresh context at `viewport` in `theme`, signed in when `state` names a storageState. */
export function newQaContext(
  browser: Browser,
  viewport: Viewport,
  theme: Theme,
  state: string | null,
): Promise<BrowserContext> {
  return browser.newContext({
    ...VIEWPORTS[viewport],
    colorScheme: theme,
    // axe is injected as a script tag; the app's CSP must not refuse it.
    bypassCSP: true,
    ...(state === null ? {} : { storageState: state }),
  });
}

/**
 * Keeps the page read-only: every GraphQL mutation it posts is aborted (a qa run may point at the
 * shared :3003, which reads the shared database). Returns how many were dropped so far.
 */
export async function blockWrites(page: Page): Promise<() => number> {
  let dropped = 0;
  await page.route("**/*", async (route) => {
    if (isMutation(route.request())) {
      dropped++;
      await route.abort("blockedbyclient").catch(() => {});
      return;
    }
    await route.fallback().catch(() => {});
  });
  return () => dropped;
}

/** The page's own theme: `data-theme` on <html>, else its color-scheme, else null. */
export function pageTheme(page: Page): Promise<string | null> {
  return page
    .evaluate(() => {
      const d = document.documentElement;
      const t = d.dataset.theme ?? getComputedStyle(d).colorScheme;
      return /dark/.test(t) ? "dark" : /light/.test(t) ? "light" : null;
    })
    .catch(() => null);
}

/**
 * Where a page opened at `requested` (a path) went instead, when the app sent it on: the landed
 * path, search and hash, or null when it stayed (a trailing slash and a hash alone do not count).
 * A route that redirects is its target's page, so its rows would be its target's again.
 */
export function landedElsewhere(
  requested: string,
  landed: string,
): string | null {
  const at = (u: URL) => `${u.pathname.replace(/(.)\/$/, "$1")}${u.search}`;
  const asked = new URL(requested, "http://qa.invalid");
  const got = new URL(landed, "http://qa.invalid");
  return at(asked) === at(got)
    ? null
    : `${got.pathname}${got.search}${got.hash}`;
}

/** What the kit puts on `window.__qa`. */
export interface QaKit {
  selectorOf(el: Element): string;
  describe(el: Element): string;
  tabbables(root?: ParentNode): HTMLElement[];
  paintOf(el: Element): string;
  ancestorPaint(el: Element): string;
  visible(el: Element): boolean;
}

declare global {
  interface Window {
    __qa?: QaKit;
  }
}

/** Plain JavaScript run in the page: defines `window.__qa`. */
function kit(): void {
  /** How many ancestors a focus ring may be drawn on (a field inside a span inside its wrapper). */
  const ANCESTORS = 3;
  const unique = (sel: string) => {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  };
  const quote = (v: string) => `"${v.replace(/["\\]/g, "\\$&")}"`;
  const selectorOf = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    if (el.id && unique(`#${CSS.escape(el.id)}`))
      return `#${CSS.escape(el.id)}`;
    for (const attr of ["data-testid", "aria-label", "name", "data-slot"]) {
      const v = el.getAttribute(attr);
      if (v && unique(`${tag}[${attr}=${quote(v)}]`))
        return `${tag}[${attr}=${quote(v)}]`;
    }
    const parts: string[] = [];
    for (
      let e: Element | null = el;
      e !== null && e !== document.body && e !== document.documentElement;
      e = e.parentElement
    ) {
      if (e !== el && e.id && unique(`#${CSS.escape(e.id)}`)) {
        parts.unshift(`#${CSS.escape(e.id)}`);
        break;
      }
      let part = e.tagName.toLowerCase();
      const same = [...(e.parentElement?.children ?? [])].filter(
        (c) => c.tagName === e?.tagName,
      );
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(e) + 1})`;
      parts.unshift(part);
      if (unique(parts.join(" > "))) return parts.join(" > ");
    }
    return parts.join(" > ");
  };
  const describe = (el: Element): string => {
    const role = el.getAttribute("role");
    const name = (
      el.getAttribute("aria-label") ??
      (el as HTMLElement).innerText ??
      el.getAttribute("title") ??
      ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50);
    return `${el.tagName.toLowerCase()}${role ? `[role=${role}]` : ""}${name ? ` "${name}"` : ""}`;
  };
  const visible = (el: Element) =>
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden";
  const tabbables = (root: ParentNode = document) =>
    [
      ...root.querySelectorAll<HTMLElement>(
        "a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable='true'], [contenteditable='']",
      ),
    ].filter((e) => {
      const input = e as HTMLInputElement;
      if (e.tabIndex < 0 || input.disabled || input.type === "hidden")
        return false;
      if (e.closest("[inert]") !== null || !visible(e)) return false;
      // A radio group is one stop: its checked radio, or its first when none is.
      if (input.type === "radio" && input.name !== "" && !input.checked) {
        const group = [
          ...document.querySelectorAll<HTMLInputElement>(
            `input[type=radio][name="${CSS.escape(input.name)}"]`,
          ),
        ];
        if (group.some((o) => o.checked) || group[0] !== input) return false;
      }
      return true;
    });
  const clear = (c: string) =>
    /^transparent$|rgba\([^)]*,\s*0\)$|\/\s*0\)$/.test(c.trim());
  /** One box's paint: a visible outline, its box-shadow, its background and border colours. */
  const boxPaint = (cs: CSSStyleDeclaration) => {
    const outline =
      cs.outlineStyle !== "none" &&
      Number.parseFloat(cs.outlineWidth) > 0 &&
      !clear(cs.outlineColor)
        ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor} ${cs.outlineOffset}`
        : "none";
    return {
      outline,
      shadow: cs.boxShadow,
      background: cs.backgroundColor,
      border: [
        cs.borderTopColor,
        cs.borderRightColor,
        cs.borderBottomColor,
        cs.borderLeftColor,
      ].join(" "),
    };
  };
  /** A pseudo-element's paint, or null when it has no content (no box). */
  const pseudoPaint = (el: Element, which: "::before" | "::after") => {
    const cs = getComputedStyle(el, which);
    return cs.content === "none" || cs.content === "normal"
      ? null
      : boxPaint(cs);
  };
  /**
   * The node's focus paint: its own box and its ::before and ::after (a stretched link rings its
   * ::after, Tailwind's `focus-visible:after:outline-2`).
   */
  const paintOf = (el: Element): string =>
    JSON.stringify({
      ...boxPaint(getComputedStyle(el)),
      before: pseudoPaint(el, "::before"),
      after: pseudoPaint(el, "::after"),
    });
  /** The paint of the node's nearest ANCESTORS ancestors (a field's wrapper rings on :focus-within). */
  const ancestorPaint = (el: Element): string => {
    const out: string[] = [];
    let a = el.parentElement;
    for (let i = 0; i < ANCESTORS && a !== null && a !== document.body; i++) {
      out.push(paintOf(a));
      a = a.parentElement;
    }
    return JSON.stringify(out);
  };
  window.__qa = {
    selectorOf,
    describe,
    tabbables,
    paintOf,
    ancestorPaint,
    visible,
  };
}

/** Installs the kit (idempotent). */
export async function installKit(page: Page): Promise<void> {
  // Sent as an expression, as lib.ts waitForMotion is.
  await page.evaluate(`(${kit.toString()})()`);
}
