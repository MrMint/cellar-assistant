// Ported from node-red-config tools/review-harness/step-run.mjs.
//
// A manifest step reached on the app: its route visited on a signed-in context, then each setup
// action run (grammar: manifest.ts's header), the page settled, and the writes it made counted.
//
//   const at = await reachStep(context, step, { base, route });   // throws StepError
//   … shoot at.page …
//   await closePage(at.page);
//
// A write here is a mutation POSTed to /api/graphql that the server answered (lib.ts isMutation);
// Fettle counted revalidating server actions. Dropped with the health verbs (L13): record, clock,
// device, fault and share, the receipt deadline (a health Undo's 8 s), and the virtual clock.
// Fixtures and sign-in are board-shot's (session.ts); this file starts and stops nothing.

import { extname } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { clearAiScenario, writeAiScenario } from "./ai-scenario.ts";
import { closestName, describeFailure, parseTap } from "./board-plan.ts";
import {
  failNextWrite,
  firstLine,
  hideDevBadge,
  isMutation,
  settle,
  waitForMotion,
} from "./lib.ts";
import {
  chosenFile,
  DRAG_PATTERN,
  GEO_POINT,
  HOLD_WRITES,
  parseAction,
} from "./manifest.ts";
import {
  API_MODES,
  type ApiMode,
  CAMERA_MODES,
  type CameraMode,
  stubAiOff,
  stubApi,
  stubCamera,
  stubGeolocationDeny,
} from "./stubs.ts";
import {
  bringToTap,
  fieldLocator,
  namedOn,
  TapMissed,
  tapLocators,
  tapOn,
} from "./tap.ts";

/** A setup action failed: the message is already `<label>: <verb> "<arg>": <problem>`. */
export class StepError extends Error {}

/** How long a fill or select waits for its field: a sheet's body lands a moment after its tap. */
export const FIELD_WAIT_MS = 5_000;
/** `until` waits this long for its element; then its entrance this long. */
export const UNTIL_WAIT_MS = 8_000;
export const UNTIL_ENTRANCE_MS = 400;
/** How long a hold keeps the pointer down: past a long-press threshold. */
export const HOLD_MS = 700;

export interface ActContext {
  readonly step: { readonly label: string };
  /** Load another path (placeholders already filled by the caller's `visit`). */
  readonly visit: (path: string) => Promise<void>;
  /** Fills placeholders in a setup's value (`storage`); the identity when absent. */
  readonly fill?: (text: string) => string;
  readonly offline?: (handle: { dropped: () => boolean }) => void;
  readonly untilMs?: number;
  readonly press?: { effectMs?: number; hydrateMs?: number };
}

/** The path and query the page stands on, to load it again. */
const pathOf = (page: Page) => {
  const here = new URL(page.url());
  return here.pathname + here.search;
};

/** `until`'s text as a regex: exact (anchored), loose (contains) or the regex given. */
export function untilPattern(rest: string): RegExp {
  const want = parseTap(rest);
  if (want.kind === "regex") return want.re;
  const body = want.text
    .split(/['’]/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("['’]");
  return new RegExp(want.kind === "exact" ? `^\\s*${body}\\s*$` : body, "i");
}

/** Whether an element named `rest` shows within `timeoutMs`; once it does, its entrance is let finish. */
async function untilShown(
  page: Page,
  rest: string,
  timeoutMs: number,
): Promise<boolean> {
  const re = untilPattern(rest);
  const el = page
    .getByText(re)
    .or(page.getByLabel(re))
    .filter({ visible: true })
    .first();
  const shown = await el.waitFor({ state: "visible", timeout: timeoutMs }).then(
    () => true,
    () => false,
  );
  if (!shown) return false;
  await el
    .evaluate(
      (node, ms) =>
        Promise.race([
          Promise.all(
            node
              .getAnimations({ subtree: true })
              .filter(
                (a) =>
                  a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY,
              )
              .map((a) => a.finished.catch(() => {})),
          ),
          new Promise((done) => setTimeout(done, ms)),
        ]),
      UNTIL_ENTRANCE_MS,
    )
    .catch(() => {});
  return true;
}

/** The element `hold <rest>` means, read as a tap reads its name: the first one a person can see. */
async function holdTarget(page: Page, rest: string) {
  const tap = parseTap(rest);
  const named = await namedOn(page);
  for (const list of tapLocators(page, tap, named)) {
    const shown = list.filter({ visible: true });
    if ((await shown.count()) > 0) return { el: shown.first() };
  }
  return {
    missed: true as const,
    closest:
      tap.kind === "regex"
        ? null
        : closestName(
            tap.text,
            named.map((n) => n.name),
          ),
  };
}

/** How long `choose` waits for the page to have a file input. */
const CHOOSE_MS = 5000;

/** The drop zone `drag <n> onto <rest>` means: a group or region by that name, else what a tap would hit. */
async function dropTarget(page: Page, rest: string) {
  const want = parseTap(rest);
  const name = want.kind === "regex" ? want.re : want.text;
  const exact = want.kind === "exact";
  const zone = page
    .getByRole("group", { name, exact })
    .or(page.getByRole("region", { name, exact }))
    .filter({ visible: true });
  if ((await zone.count()) > 0) return { el: zone.first() };
  return holdTarget(page, rest);
}

/**
 * One setup action on `page`. A target that is not there throws a StepError naming the step, the
 * action and (for a tap or hold) the closest name on the page.
 */
export async function act(
  page: Page,
  action: string,
  ctx: ActContext,
): Promise<void> {
  const { verb, rest, label, value } = parseAction(action);
  const failWith = (problem: string, closest?: string | null): never => {
    throw new StepError(describeFailure(ctx.step, action, problem, closest));
  };
  switch (verb) {
    case "tap": {
      try {
        await tapOn(page, rest, ctx.press);
        return;
      } catch (error) {
        if (error instanceof TapMissed) failWith(error.message, error.closest);
        throw error;
      }
    }
    case "hold":
    case "down": {
      const target = await holdTarget(page, rest);
      if ("missed" in target)
        return failWith("no element named that", target.closest);
      await bringToTap(target.el);
      const box = await target.el.boundingBox();
      if (box === null)
        return failWith("the element to hold has no box on the page");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(HOLD_MS);
      // `down` keeps the pointer pressed for the shot (CEL-56, CEL-79: a hold never commits a tap).
      if (verb === "hold") await page.mouse.up();
      return;
    }
    case "hover": {
      const target = await holdTarget(page, rest);
      if ("missed" in target)
        return failWith("no element named that", target.closest);
      await bringToTap(target.el);
      // A map row under a moving canvas can stay "not stable" for ever: then hover where it is.
      await target.el
        .hover({ timeout: FIELD_WAIT_MS })
        .catch(() => target.el.hover({ force: true }));
      return;
    }
    case "pick": {
      // A ⌘-click on macOS, Ctrl elsewhere: the multi-select lists and the map read either.
      await page.keyboard.down("ControlOrMeta");
      try {
        await tapOn(page, rest, ctx.press);
        return;
      } catch (error) {
        if (error instanceof TapMissed) failWith(error.message, error.closest);
        throw error;
      } finally {
        await page.keyboard.up("ControlOrMeta");
      }
    }
    case "drag": {
      const [, count = "1", onto] = DRAG_PATTERN.exec(rest.trim()) ?? [];
      let zone = page.locator("body");
      if (onto !== undefined) {
        const target = await dropTarget(page, onto);
        if ("missed" in target)
          return failWith("no element named that", target.closest);
        zone = target.el;
      }
      // Files held over the page and not let go: dragenter and dragover, never drop (no write).
      await zone.evaluate((el, n) => {
        const data = new DataTransfer();
        for (let i = 0; i < n; i++)
          data.items.add(
            new File([""], `photo-${i + 1}.jpg`, { type: "image/jpeg" }),
          );
        for (const type of ["dragenter", "dragover"])
          el.dispatchEvent(
            new DragEvent(type, {
              bubbles: true,
              cancelable: true,
              dataTransfer: data,
            }),
          );
      }, Number(count));
      return;
    }
    case "choose": {
      // What the person picks in the phone's file chooser, which no page can show: straight to
      // the page's file input that takes this kind of file.
      const path = chosenFile(rest);
      if (path === null) return failWith(`no asset named ${rest}`);
      const inputs = page.locator('input[type="file"]');
      await inputs
        .first()
        .waitFor({ state: "attached", timeout: CHOOSE_MS })
        .catch(() => undefined);
      const takes = await inputs.evaluateAll(
        (els, ext) =>
          els.findIndex((el) => {
            const accept = (el as HTMLInputElement).accept.toLowerCase();
            return accept === "" || accept.split(/,\s*/).includes(ext);
          }),
        extname(path).toLowerCase(),
      );
      if (takes < 0) return failWith(`no file input takes ${rest}`);
      await inputs.nth(takes).setInputFiles(path);
      return;
    }
    case "fill":
    case "select": {
      const field = fieldLocator(page, label);
      await field
        .first()
        .waitFor({ state: "attached", timeout: FIELD_WAIT_MS })
        .catch(() => {});
      if ((await field.count()) === 0)
        return failWith("no field labelled that");
      if (verb === "fill") await field.first().fill(value ?? "");
      else await field.first().selectOption({ label: value ?? "" });
      return;
    }
    case "press":
      return page.keyboard.press(rest);
    case "scroll": {
      const want = parseTap(rest);
      const text = (
        want.kind === "regex"
          ? page.getByText(want.re)
          : page.getByText(want.text, { exact: want.kind === "exact" })
      ).filter({ visible: true });
      if ((await text.count()) === 0) return failWith("no text that says that");
      await text.first().scrollIntoViewIfNeeded();
      return bringToTap(text.first());
    }
    case "wait":
      return page.waitForTimeout(Number(rest) || 0);
    case "until": {
      const ms = ctx.untilMs ?? UNTIL_WAIT_MS;
      if (!(await untilShown(page, rest, ms)))
        failWith(`never showed in ${Math.round(ms / 1000)} s`);
      return;
    }
    case "goto":
      return ctx.visit(rest);
    case "motion": {
      if (rest !== "reduce")
        return failWith("names no motion setting (reduce)");
      await page.emulateMedia({ reducedMotion: "reduce" });
      return ctx.visit(pathOf(page));
    }
    case "offline": {
      const handle = await failNextWrite(page);
      ctx.offline?.(handle);
      return;
    }
    case "camera": {
      const mode = rest.trim();
      if (!(CAMERA_MODES as readonly string[]).includes(mode))
        return failWith(`names no camera mode (${CAMERA_MODES.join(", ")})`);
      await stubCamera(page, mode as CameraMode);
      return ctx.visit(pathOf(page));
    }
    case "geolocation": {
      const point = GEO_POINT.exec(rest.trim());
      if (point) {
        // The list page's Near you, Add a place's candidates: they ask the browser, not the cookie.
        await page.context().grantPermissions(["geolocation"]);
        await page.context().setGeolocation({
          latitude: Number(point[1]),
          longitude: Number(point[2]),
        });
        return ctx.visit(pathOf(page));
      }
      if (rest.trim() !== "deny")
        return failWith("names no geolocation (deny, or <lat>,<lng>)");
      await stubGeolocationDeny(page);
      return ctx.visit(pathOf(page));
    }
    case "ai": {
      const words = rest.trim().split(/\s+/);
      if (words[0] === "scenario" && words.length === 2) {
        // L74: the fixture provider's next answers; the page is untouched.
        writeAiScenario(words[1] ?? "");
        return;
      }
      if (rest.trim() !== "off")
        return failWith("names no ai setting (off, scenario <name>)");
      await stubAiOff(page);
      return ctx.visit(pathOf(page));
    }
    case "api": {
      const mode = rest.trim();
      if (mode === HOLD_WRITES) {
        // Never answered, so never counted as a write; queries pass. No reload: the page stands.
        await page.route("**/*", async (route) => {
          if (isMutation(route.request())) return;
          await route.fallback().catch(() => {});
        });
        return;
      }
      if (!(API_MODES as readonly string[]).includes(mode))
        return failWith(
          `names no api mode (${[...API_MODES, HOLD_WRITES].join(", ")})`,
        );
      await stubApi(page, mode as ApiMode);
      return ctx.visit(pathOf(page));
    }
    case "network": {
      if (rest.trim() !== "offline")
        return failWith("names no network setting (offline)");
      return page.context().setOffline(true);
    }
    case "storage":
    case "cookie": {
      if (value === undefined || label === "")
        return failWith("names no key = value");
      let filled: string;
      try {
        filled = ctx.fill ? ctx.fill(value) : value;
      } catch (error) {
        return failWith(firstLine(error));
      }
      if (verb === "cookie")
        await page
          .context()
          .addCookies([{ name: label, value: filled, url: page.url() }]);
      else
        await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [
          label,
          filled,
        ] as const);
      return ctx.visit(pathOf(page));
    }
    default:
      return failWith(
        "is not a setup action (tap, hold, fill, select, press, scroll, wait, until, goto, motion, offline, camera, geolocation, ai, api, network, storage, cookie, down, hover, pick, drag)",
      );
  }
}

/** A `wait` or an `until` is the step's timing: nothing settles after it, and a setup ending on one is shot at once. */
const shootsAtOnce = (action: string) =>
  ["wait", "until"].includes(parseAction(action).verb);
export const startsOnUntil = (setup: readonly string[]) =>
  setup.length > 0 && parseAction(setup[0] ?? "").verb === "until";
export const endsOnWait = (setup: readonly string[]) =>
  setup.length > 0 && shootsAtOnce(setup.at(-1) ?? "");

/** A setup's `offline` that dropped no mutation: the step's failure, or null. */
export function offlineMissed(
  label: string,
  offlines: readonly { dropped: () => boolean }[],
): string | null {
  return offlines.some((o) => !o.dropped())
    ? `${label}: offline did not catch a write (no mutation was sent after it)`
    : null;
}

/** The writes a step's pages make: mutations the server answered, and the first one's path. */
export function writeWatch() {
  const watched = new WeakSet<Page>();
  const w = {
    count: 0,
    firstOperation: null as string | null,
    watch(page: Page) {
      if (watched.has(page)) return;
      watched.add(page);
      page.on("response", (res) => {
        const req = res.request();
        if (!isMutation(req)) return;
        w.count++;
        if (w.firstOperation === null) {
          const name = /mutation\s+(\w+)/.exec(req.postData() ?? "")?.[1];
          w.firstOperation = `${new URL(req.url()).pathname}${name ? ` (${name})` : ""}`;
        }
      });
    },
  };
  return w;
}

/** A step as reached: the page, what it wrote, and the last tap's addresses. */
export interface Reached {
  page: Page;
  writes: () => number;
  firstWrite: () => string | null;
  lastTap: { before: string; after: string } | null;
}

export interface ReachOptions {
  /** The app's origin, `http://localhost:3340`. */
  readonly base: string;
  /** The route with its placeholders filled. */
  readonly route: string;
  /** Fills a goto's placeholders. */
  readonly fill?: (path: string) => string;
  readonly untilMs?: number;
  readonly press?: { effectMs?: number; hydrateMs?: number };
}

/**
 * Step `s` on a new page of `context`: the route visited and settled, each setup action run and
 * settled, then the last settle. Throws a StepError naming the step and the action.
 */
export async function reachStep(
  context: BrowserContext,
  s: { label: string; setup: readonly string[] },
  { base, route, fill = (p) => p, untilMs, press }: ReachOptions,
): Promise<Reached> {
  // L74: no step inherits the last one's AI scenario.
  clearAiScenario();
  const writes = writeWatch();
  const page = await context.newPage();
  const at: Reached = {
    page,
    writes: () => writes.count,
    firstWrite: () => writes.firstOperation,
    lastTap: null,
  };
  writes.watch(page);
  const visit = async (path: string) => {
    let filled: string;
    try {
      filled = fill(path);
    } catch (error) {
      throw new StepError(`${s.label}: ${path}: ${firstLine(error)}`);
    }
    await page.goto(new URL(filled, base).toString(), {
      waitUntil: "load",
      timeout: 60_000,
    });
  };
  try {
    await page.goto(new URL(route, base).toString(), {
      waitUntil: "load",
      timeout: 60_000,
    });
  } catch (error) {
    throw new StepError(
      `${s.label}: ${route} did not load: ${firstLine(error)}`,
    );
  }
  if (!startsOnUntil(s.setup)) await settle(page);
  const offlines: { dropped: () => boolean }[] = [];
  const setup = s.setup;
  for (let i = 0; i < setup.length; i++) {
    const action = setup[i] ?? "";
    const before = page.url();
    try {
      await hideDevBadge(page);
      await act(page, action, {
        step: s,
        visit,
        fill,
        offline: (h) => offlines.push(h),
        ...(untilMs !== undefined ? { untilMs } : {}),
        ...(press !== undefined ? { press } : {}),
      });
    } catch (error) {
      if (error instanceof StepError) throw error;
      throw new StepError(describeFailure(s, action, firstLine(error)));
    }
    at.lastTap = /^tap\b/.test(action.trim())
      ? {
          before: before.replace(base, ""),
          after: page.url().replace(base, ""),
        }
      : null;
    // Nothing after a wait or an until; nothing before an until; the network only before a wait.
    if (shootsAtOnce(action)) continue;
    const next = setup[i + 1];
    if (next !== undefined && parseAction(next).verb === "until") continue;
    if (next !== undefined && parseAction(next).verb === "wait")
      await settle(page, 0, { animations: false });
    else await settle(page, 300);
  }
  const missed = offlineMissed(s.label, offlines);
  if (missed !== null) throw new StepError(missed);
  if (!endsOnWait(setup)) await settle(page, 600);
  // A setup that ends on a key press (Escape closing a sheet): wait out the sheet's exit.
  const last = setup.at(-1);
  if (last !== undefined && /^press\b/.test(last.trim())) {
    await page.waitForTimeout(SHEET_EXIT_MS);
    await waitForMotion(page, 1_000);
  }
  await hideDevBadge(page);
  return at;
}

/** A closing sheet's exit, with a margin: what a shot waits after a setup's last key press. */
export const SHEET_EXIT_MS = 300;
