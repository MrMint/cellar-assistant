/**
 * The open-sheet signal (ux-c M5): while a `BottomSheet` is open, `<html>`
 * carries `data-sheet-open` and `--sheet-inset` (viewport bottom to the
 * topmost sheet's top edge, once it settles and on resize); both go when the
 * last sheet closes. Sheets stack, and the topmost wins.
 *
 * happy-dom does no layout, so each sheet's top edge is stubbed from a
 * `sheet-top-<px>` class the test passes through `className`.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
/** `min-width` queries match while this is set (the desktop dialog tests). */
let desktopViewport = false;
window.matchMedia = ((query: string) => ({
  matches: desktopViewport && query.includes("min-width"),
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

let viewportHeight = 800;
Object.defineProperty(window, "innerHeight", {
  configurable: true,
  get: () => viewportHeight,
});
const realRect = HTMLElement.prototype.getBoundingClientRect;
HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  const match = /sheet-top-(\d+)/.exec(this.className);
  if (match === null) return realRect.call(this);
  const top = Number(match[1]);
  return {
    top,
    bottom: viewportHeight,
    left: 0,
    right: 390,
    width: 390,
    height: viewportHeight - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
};

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { BottomSheet, SHEET_INSET_PROPERTY, SHEET_OPEN_ATTRIBUTE } =
  await import("./BottomSheet");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  viewportHeight = 800;
  desktopViewport = false;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Past vaul's 0.5 s transition, when a sheet with no `transitionend` settles. */
const SETTLED_MS = 560;

const html = document.documentElement;
const isOpen = () => html.hasAttribute(SHEET_OPEN_ATTRIBUTE);
const inset = () => html.style.getPropertyValue(SHEET_INSET_PROPERTY);

const render = async (
  sheets: { lower: boolean; upper: boolean },
  settleMs = 0,
) => {
  await act(async () => {
    root.render(
      <>
        <BottomSheet
          open={sheets.lower}
          onOpenChange={() => {}}
          title="Lower"
          className="sheet-top-500"
        >
          <p>lower</p>
        </BottomSheet>
        <BottomSheet
          open={sheets.upper}
          onOpenChange={() => {}}
          title="Upper"
          className="sheet-top-200"
        >
          <p>upper</p>
        </BottomSheet>
      </>,
    );
    await wait(20);
  });
  // Passive effects flush as `act` exits, so the settle timer starts only
  // then: wait for it in an `act` of its own.
  if (settleMs > 0) await act(async () => wait(settleMs));
};

describe("BottomSheet open-sheet signal", () => {
  test("sets data-sheet-open on open, the inset once settled, and clears both on close", async () => {
    await render({ lower: false, upper: false });
    assert.equal(isOpen(), false);
    assert.equal(inset(), "");

    await render({ lower: true, upper: false });
    assert.equal(isOpen(), true);
    await act(async () => wait(SETTLED_MS));
    assert.equal(inset(), "300px");

    await render({ lower: false, upper: false });
    assert.equal(isOpen(), false);
    assert.equal(inset(), "");
  });

  test("settles early on the sheet's own transitionend", async () => {
    await render({ lower: true, upper: false });
    assert.equal(inset(), "");
    const sheet = document.querySelector('[data-slot="bottom-sheet"]');
    assert.ok(sheet !== null);
    await act(async () => {
      sheet.dispatchEvent(new Event("transitionend"));
    });
    assert.equal(inset(), "300px");
  });

  test("nested sheets: the topmost wins, and the one beneath is measured again when it closes", async () => {
    await render({ lower: true, upper: false }, SETTLED_MS);
    assert.equal(inset(), "300px");

    await render({ lower: true, upper: true }, SETTLED_MS);
    assert.equal(isOpen(), true);
    assert.equal(inset(), "600px");

    await render({ lower: true, upper: false });
    assert.equal(isOpen(), true);
    assert.equal(inset(), "300px");

    await render({ lower: false, upper: false });
    assert.equal(isOpen(), false);
    assert.equal(inset(), "");
  });

  test("closing the lower sheet first leaves the upper one published", async () => {
    await render({ lower: true, upper: true }, SETTLED_MS);
    assert.equal(inset(), "600px");
    await render({ lower: false, upper: true });
    assert.equal(isOpen(), true);
    assert.equal(inset(), "600px");
    await render({ lower: false, upper: false });
    assert.equal(isOpen(), false);
  });

  test("re-measures on resize", async () => {
    await render({ lower: true, upper: false }, SETTLED_MS);
    assert.equal(inset(), "300px");
    viewportHeight = 700;
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    assert.equal(inset(), "200px");
  });

  test("settles on the sheet's own animationend (vaul's rise is an animation)", async () => {
    await render({ lower: true, upper: false });
    assert.equal(inset(), "");
    const sheet = document.querySelector('[data-slot="bottom-sheet"]');
    assert.ok(sheet !== null);
    await act(async () => {
      sheet.dispatchEvent(new Event("animationend"));
    });
    assert.equal(inset(), "300px");
  });

  test("a sheet that has not risen yet never publishes 0px (W-4)", async () => {
    await act(async () => {
      root.render(
        <BottomSheet
          open
          onOpenChange={() => {}}
          title="Share"
          className="sheet-top-800"
        >
          <p>share</p>
        </BottomSheet>,
      );
      await wait(20);
    });
    const sheet = document.querySelector('[data-slot="bottom-sheet"]');
    assert.ok(sheet !== null);
    await act(async () => {
      sheet.dispatchEvent(new Event("transitionend"));
    });
    assert.equal(isOpen(), true);
    assert.notEqual(inset(), "0px");
  });

  test("waits for a running rise, then measures", async () => {
    await render({ lower: true, upper: false });
    const sheet = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"]',
    );
    assert.ok(sheet !== null);
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const realClass = sheet.className;
    // Mid-rise: still low on the screen.
    sheet.className = realClass.replace("sheet-top-500", "sheet-top-780");
    sheet.getAnimations = () =>
      [{ playState: "running", finished }] as unknown as Animation[];
    await act(async () => {
      sheet.dispatchEvent(new Event("transitionend"));
    });
    assert.equal(inset(), "", "measured mid-rise");
    sheet.className = realClass;
    sheet.getAnimations = () => [];
    await act(async () => {
      finish();
      await wait(0);
    });
    assert.equal(inset(), "300px");
  });

  test("re-measures when the open sheet's height changes (W-4)", async () => {
    const callbacks: ResizeObserverCallback[] = [];
    const RealResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      await render({ lower: true, upper: false }, SETTLED_MS);
      assert.equal(inset(), "300px");
      const sheet = document.querySelector<HTMLElement>(
        '[data-slot="bottom-sheet"]',
      );
      assert.ok(sheet !== null);
      // Its content arrived: the sheet grew, its top rose to 200.
      sheet.className = sheet.className.replace(
        "sheet-top-500",
        "sheet-top-200",
      );
      await act(async () => {
        for (const callback of callbacks) callback([], {} as ResizeObserver);
      });
      assert.equal(inset(), "600px");
    } finally {
      globalThis.ResizeObserver = RealResizeObserver;
    }
  });

  test("unmounting an open sheet clears the signal", async () => {
    await render({ lower: true, upper: false }, SETTLED_MS);
    assert.equal(isOpen(), true);
    await act(async () => root.render(null));
    assert.equal(isOpen(), false);
    assert.equal(inset(), "");
  });
});

/*
 * The bottom-bar signal (LST-44, WALK-18) the Toaster reads beside the sheet
 * signal: a bar declares itself with `data-bottom-bar`, and
 * `--bottom-bar-inset` on `<html>` is the viewport bottom to the highest
 * bar's top edge, so a toast rises 12 above it instead of covering its
 * buttons. Bars are stubbed with the same `sheet-top-<px>` class.
 */
const { ActionBar } = await import("./ActionBar");
const { BOTTOM_BAR_ATTRIBUTE, BOTTOM_BAR_INSET_PROPERTY, watchBottomBars } =
  await import("./toastLayer");
const {
  TOAST_OFFSET,
  DESKTOP_TOAST_OFFSET,
  DESKTOP_TOASTER_STYLE,
  TOAST_ACTION_CLASS,
} = await import("./Toaster");
const { ResponsiveDialog } = await import("./ResponsiveDialog");

const barInset = () => html.style.getPropertyValue(BOTTOM_BAR_INSET_PROPERTY);
/** One animation frame and a bit: the watcher measures once per frame. */
const frame = () => act(async () => wait(40));

describe("bottom-bar signal", () => {
  let stop: () => void = () => {};
  afterEach(() => stop());

  test("ActionBar declares itself a bottom bar", async () => {
    await act(async () => root.render(<ActionBar>Pour</ActionBar>));
    const bar = container.querySelector('[data-slot="action-bar"]');
    assert.ok(bar !== null);
    assert.equal(bar.hasAttribute(BOTTOM_BAR_ATTRIBUTE), true);
  });

  test("publishes the highest bar, follows bars mounting and unmounting, and clears on stop", async () => {
    stop = watchBottomBars();
    assert.equal(barInset(), "");

    await act(async () =>
      root.render(<ActionBar className="sheet-top-700">Pour</ActionBar>),
    );
    await frame();
    assert.equal(barInset(), "100px");

    await act(async () =>
      root.render(
        <>
          <ActionBar className="sheet-top-700">Pour</ActionBar>
          <div {...{ [BOTTOM_BAR_ATTRIBUTE]: "" }} className="sheet-top-640" />
        </>,
      ),
    );
    await frame();
    assert.equal(barInset(), "160px");

    await act(async () => root.render(null));
    await frame();
    assert.equal(barInset(), "");

    await act(async () =>
      root.render(<ActionBar className="sheet-top-700">Pour</ActionBar>),
    );
    await frame();
    assert.equal(barInset(), "100px");
    stop();
    assert.equal(barInset(), "");
  });

  test("a bar below the screen is not in the way", async () => {
    stop = watchBottomBars();
    await act(async () =>
      root.render(<ActionBar className="sheet-top-900">Pour</ActionBar>),
    );
    await frame();
    assert.equal(barInset(), "");
  });

  test("an element that does not declare itself is never a bar", async () => {
    stop = watchBottomBars();
    await act(async () => root.render(<div className="sheet-top-300" />));
    await frame();
    assert.equal(barInset(), "");
  });

  test("the toast offsets read the bar inset beside the sheet inset", () => {
    assert.match(TOAST_OFFSET, /var\(--sheet-inset, 0px\)/);
    assert.match(TOAST_OFFSET, /var\(--bottom-bar-inset, 0px\)/);
    assert.match(
      DESKTOP_TOAST_OFFSET,
      /var\(--bottom-bar-inset, 0px\) \+ 12px/,
    );
  });

  test("the toast's action is outlined (O-4)", () => {
    assert.match(TOAST_ACTION_CLASS, /!border(\s|$)/);
    assert.match(TOAST_ACTION_CLASS, /!border-toast-act/);
  });
});

describe("sheet title weight (L34)", () => {
  test("a sheet's title uses the light t-large, not t-title", async () => {
    await act(async () =>
      root.render(
        <BottomSheet open onOpenChange={() => {}} title="Move to">
          <p>body</p>
        </BottomSheet>,
      ),
    );
    await act(async () => wait(20));
    const title = Array.from(document.querySelectorAll("h2")).find(
      (node) => node.textContent === "Move to",
    );
    assert.ok(title !== undefined, "no sheet title rendered");
    assert.match(title.className, /\bt-large\b/);
    assert.doesNotMatch(title.className, /\bt-title\b/);
  });
});

describe("desktop overlays sit on the content column", () => {
  test("the toaster is shifted by half the 88 rail, inline so sonner's margin: 0 cannot undo it (W-17)", () => {
    const style = DESKTOP_TOASTER_STYLE as Record<string, unknown>;
    assert.equal(style.marginLeft, "2.75rem");
    assert.equal(style["--width"], "460px");
  });

  test("the desktop dialog's column never outgrows its box (FI-1)", async () => {
    desktopViewport = true;
    await act(async () =>
      root.render(
        <ResponsiveDialog open onOpenChange={() => {}} title="New list">
          <div style={{ display: "flex", whiteSpace: "nowrap" }}>wide row</div>
        </ResponsiveDialog>,
      ),
    );
    await act(async () => wait(20));
    const content = document.querySelector('[data-slot="dialog-content"]');
    assert.ok(content !== null, "no desktop dialog rendered");
    assert.match(content.className, /grid-cols-\[minmax\(0,1fr\)\]/);
    const body = content.querySelector('[data-slot="dialog-body"]');
    assert.ok(body !== null);
    assert.match(body.className, /\bmin-w-0\b/);
  });
});
