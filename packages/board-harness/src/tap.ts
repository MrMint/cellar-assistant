// Ported from node-red-config tools/review-harness/tap.mjs.
//
// A board-shot `tap`, done as a person does it: on the copy of the name the screen shows, at a
// point nothing covers, and pressed again when the first press did nothing.
//
//   tapOn(page, rest)   resolves to the element pressed, or throws TapMissed (with the closest name)
//
// Why each part:
//   - A name can belong to several elements, and the first in page order can be one the screen
//     hides (a 0 px duplicate the other layout keeps, or a control under an open sheet's scrim).
//     The best-named target a person could press wins: visible and hit-testable first, then
//     merely visible.
//   - A press that lands before React wires the handler does nothing: it is made once more.
//   - A press that navigates waits for the new route's first paint, not its skeleton.
//   - An input inside a label (a segmented option's sr-only radio) is pressed on its label.
import type { Locator, Page } from "playwright";
import {
  closestName,
  type Named,
  parseAriaSnapshot,
  parseTap,
  rankNames,
  type Tap,
} from "./board-plan.ts";
import { firstPaint, whenHydrated } from "./lib.ts";

/** The roles a tap may press; anything else is reached through its text. */
export const TAP_ROLES = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "menuitemradio",
  "menuitemcheckbox",
  "checkbox",
  "radio",
  "option",
  "switch",
  "combobox",
]);

/** How long a press has to show an effect before it is made once more. */
const EFFECT_MS = 4_000;
/** How long a target may take to hydrate before it is pressed anyway. */
const HYDRATE_MS = 30_000;
/** Visible elements of one name looked at, at most. */
const PER_NAME = 12;

type AriaRole = Parameters<Page["getByRole"]>[0];

export class TapMissed extends Error {
  readonly closest: string | null;
  constructor(problem: string, closest: string | null) {
    super(problem);
    this.closest = closest;
  }
}

/** Has React wired `node` (or the control it sits in)? Plain JavaScript, run in the page. */
function hydrated(node: Element): boolean {
  const wired = (el: Element | null) =>
    el !== null && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  return wired(node) || wired(node.closest("button, a, [role]"));
}

/**
 * Whether a tap lands on `node`: a box of some size, inside the viewport, and the topmost element
 * at its centre is it, inside it, or the same control. Where it stands first; only when that fails
 * is it brought to the middle of the screen and asked again. Plain JavaScript, run in the page.
 */
function hitTestable(node: Element): boolean {
  const lands = () => {
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight)
      return false;
    const top = document.elementFromPoint(x, y);
    if (top === null) return false;
    if (node.contains(top) || top.contains(node)) return true;
    const control = (el: Element) =>
      el.closest("button, a, summary, label, [role]");
    return control(top) !== null && control(top) === control(node);
  };
  if (lands()) return true;
  node.scrollIntoView({ block: "center", inline: "nearest" });
  return lands();
}

/** Leaves `el` where it stands when a tap at its middle lands on it, and centres it only when not. */
export async function bringToTap(el: Locator): Promise<void> {
  await el.evaluate(hitTestable).catch(() => {});
}

/** What a person presses for `el`: the label wrapping it when `el` is an input inside one. */
async function pressableOf(el: Locator): Promise<Locator> {
  const wrapped = await el
    .evaluate(
      (node) =>
        node instanceof HTMLInputElement && node.closest("label") !== null,
    )
    .catch(() => false);
  return wrapped ? el.locator("xpath=ancestor::label[1]") : el;
}

/**
 * The elements a tap (or a hold) means, best first: each ranked name's elements, then text that
 * says it exactly, then (loose and regex taps) text that contains it. A regex tap's controls are
 * found by the pattern, one locator per role, never by the name the snapshot read: a name can
 * change under the tap.
 */
export function tapLocators(
  page: Page,
  tap: Tap,
  named: readonly Named[],
): Locator[] {
  const hits = rankNames(
    tap,
    named.filter((n) => TAP_ROLES.has(n.role)),
  );
  const lists =
    tap.kind === "regex"
      ? [...new Set(hits.map((hit) => hit.role))].map((role) =>
          page.getByRole(role as AriaRole, { name: tap.re }),
        )
      : hits.map((hit) =>
          page.getByRole(hit.role as AriaRole, { name: hit.name, exact: true }),
        );
  // A role-qualified tap means a control of that role, never text that only says the name.
  if (tap.role !== undefined) {
    return tap.kind === "regex"
      ? [page.getByRole(tap.role as AriaRole, { name: tap.re })]
      : lists;
  }
  if (tap.kind !== "regex")
    lists.push(page.getByText(tap.text, { exact: true }));
  if (tap.kind === "regex") lists.push(page.getByText(tap.re));
  else if (tap.kind === "loose") lists.push(page.getByText(tap.text));
  return lists;
}

/** The locator a tap means: one a person could press, else one that is at least visible. */
async function targetOf(
  page: Page,
  tap: Tap,
  named: readonly Named[],
): Promise<Locator | null> {
  let visible: Locator | null = null;
  for (const list of tapLocators(page, tap, named)) {
    const shown = list.filter({ visible: true });
    const n = Math.min(await shown.count(), PER_NAME);
    for (let i = 0; i < n; i++) {
      const el = await pressableOf(shown.nth(i));
      if (!(await el.isVisible().catch(() => false))) continue;
      visible ??= el;
      if (await el.evaluate(hitTestable).catch(() => false)) return el;
    }
  }
  return visible;
}

/** Watches `page` for any sign a press did something: the URL moved, a request, or the DOM changed. */
async function watchEffect(page: Page) {
  const url = page.url();
  let requests = 0;
  const onRequest = (req: import("playwright").Request) => {
    if (
      ["fetch", "xhr", "document", "eventsource"].includes(req.resourceType())
    )
      requests++;
  };
  page.on("request", onRequest);
  await page
    .evaluate(() => {
      const w = window as unknown as {
        __tapMutations: number;
        __tapObserver?: MutationObserver;
      };
      w.__tapMutations = 0;
      w.__tapObserver?.disconnect();
      w.__tapObserver = new MutationObserver((list) => {
        w.__tapMutations += list.length;
      });
      w.__tapObserver.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    })
    .catch(() => {});
  const seen = async () =>
    page.url() !== url ||
    requests > 0 ||
    (await page
      .evaluate(
        () =>
          ((window as unknown as { __tapMutations?: number }).__tapMutations ??
            0) > 0,
      )
      .catch(() => true));
  return {
    url,
    /** Something reached the server or the URL moved. */
    asked: () => page.url() !== url || requests > 0,
    async wait(ms: number): Promise<boolean> {
      const until = Date.now() + ms;
      for (;;) {
        if (await seen()) return true;
        if (Date.now() > until) return false;
        await page.waitForTimeout(100);
      }
    },
    stop() {
      page.off("request", onRequest);
      page
        .evaluate(() =>
          (
            window as unknown as { __tapObserver?: MutationObserver }
          ).__tapObserver?.disconnect(),
        )
        .catch(() => {});
    },
  };
}

export interface PressOptions {
  readonly effectMs?: number;
  readonly hydrateMs?: number;
}

/**
 * Click as a person taps: once React has hydrated the target, where it stands, once more when the
 * first press showed no effect, and, when the tap navigates, after the new route's first paint.
 */
export async function press(
  page: Page,
  target: Locator,
  { effectMs = EFFECT_MS, hydrateMs = HYDRATE_MS }: PressOptions = {},
): Promise<void> {
  await target.waitFor({ state: "visible", timeout: 10_000 });
  await whenHydrated(target, hydrateMs);
  for (let attempt = 1; attempt <= 2; attempt++) {
    await bringToTap(target);
    const wiredBefore = await target.evaluate(hydrated).catch(() => true);
    const effect = await watchEffect(page);
    try {
      await target.click({ timeout: 10_000 });
      const did = await effect.wait(effectMs);
      await page
        .waitForURL((u) => u.toString() !== effect.url, {
          timeout: did ? 1_500 : 1,
        })
        .catch(() => {});
      if (page.url() !== effect.url) {
        await firstPaint(page);
        return;
      }
      if (attempt === 2 || !(await target.isVisible().catch(() => false)))
        return;
      // A press React had not wired yet: the DOM changed, but not for the press. Made again once wired.
      const pressedUnwired =
        !wiredBefore &&
        !effect.asked() &&
        (await target.evaluate(hydrated).catch(() => false)) &&
        (await target.evaluate(hitTestable).catch(() => false));
      if (did && !pressedUnwired) return;
      await whenHydrated(target, hydrateMs);
    } finally {
      effect.stop();
    }
  }
}

/**
 * The field `fill <label> = …` (and `select`) means, its label read as a tap reads a name: exact,
 * `~<text>` containing the text, or `/<regex>/`. With a `<role>:` prefix, a control of that role.
 */
export function fieldLocator(page: Page, label: string): Locator {
  const want = parseTap(label);
  const name = want.kind === "regex" ? want.re : want.text;
  if (want.role !== undefined)
    return page.getByRole(want.role as AriaRole, {
      name,
      exact: want.kind === "exact",
    });
  return page.getByLabel(name, { exact: want.kind === "exact" });
}

/** The page's named nodes, from its accessibility snapshot. */
export async function namedOn(page: Page): Promise<Named[]> {
  return parseAriaSnapshot(
    await page
      .locator("body")
      .ariaSnapshot({ timeout: 10_000 })
      .catch(() => ""),
  );
}

/** `tap <rest>` on `page`: the element pressed, or TapMissed naming the closest name on the page. */
export async function tapOn(
  page: Page,
  rest: string,
  opts: PressOptions = {},
): Promise<Locator> {
  const tap = parseTap(rest);
  const named = await namedOn(page);
  const target = await targetOf(page, tap, named);
  if (target === null) {
    throw new TapMissed(
      "no element named that",
      tap.kind === "regex"
        ? null
        : closestName(
            tap.text,
            named.map((n) => n.name),
          ),
    );
  }
  await press(page, target, opts);
  return target;
}
