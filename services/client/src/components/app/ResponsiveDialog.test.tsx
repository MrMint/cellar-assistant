/**
 * The desktop dialog against the boards (Add-desktop, Lists-desktop): focus
 * lands on the first control, never the title (F-39); a 24/28 light title
 * and a 44 outlined Close beside it (F-40, F-41, F-42); and a dialog that
 * holds its height while its body changes (F-42).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const router = {
  push: () => {},
  replace: () => {},
  back: () => {},
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
};
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

/** Desktop: every min-width query up to 1440 matches. */
window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && 1440 >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;

/** A ResizeObserver the test drives by hand. */
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] =
  [];
class FakeResizeObserver {
  entry: { callback: ResizeObserverCallback; targets: Element[] };
  constructor(callback: ResizeObserverCallback) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    this.entry.targets.length = 0;
  }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver =
  FakeResizeObserver;

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { ResponsiveDialog } = await import("./ResponsiveDialog");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = async (node: ReactNode) => {
  await act(async () => root.render(node));
};
const flush = async (ms = 10) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const content = () =>
  document.querySelector<HTMLElement>('[data-slot="dialog-content"]');

beforeEach(() => {
  observers.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("ResponsiveDialog on desktop: focus on open (F-39)", () => {
  test("a title that is a control does not take focus; the body's first control does", async () => {
    await render(
      <ResponsiveDialog
        open
        onOpenChange={() => {}}
        title={
          <button type="button" aria-haspopup="listbox">
            Add to Home Cellar
          </button>
        }
      >
        <button type="button">Choose photos</button>
      </ResponsiveDialog>,
    );
    await flush();
    assert.equal(document.activeElement?.textContent, "Choose photos");
  });

  test("a body with no control: the dialog itself takes focus, not Close", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Keys">
        <p>Press ? for keys</p>
      </ResponsiveDialog>,
    );
    await flush();
    assert.equal(document.activeElement, content());
  });

  test("a control that focused itself keeps focus", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Rename">
        <button type="button">First</button>
        {/* biome-ignore lint/a11y/noAutofocus: the case under test */}
        <input aria-label="Name" autoFocus />
      </ResponsiveDialog>,
    );
    await flush();
    assert.equal(document.activeElement?.getAttribute("aria-label"), "Name");
  });
});

describe("ResponsiveDialog on desktop: head per the boards (F-40, F-41, F-42)", () => {
  test("title 24/28 light, not t-large; it names the dialog", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="New list">
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    const title = document.querySelector<HTMLElement>(
      '[data-slot="dialog-title"]',
    );
    assert.ok(title);
    assert.doesNotMatch(title.className, /\bt-large\b/);
    assert.match(title.className, /\bt-title\b/);
    assert.match(title.className, /\bfont-light\b/);
    const dialog = content();
    assert.equal(dialog?.getAttribute("aria-labelledby"), title.id);
  });

  test("Close: 44 square, outlined, after the title and before the body", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="New list">
        <button type="button">Create list</button>
      </ResponsiveDialog>,
    );
    await flush();
    const closes = document.querySelectorAll('[aria-label="Close"]');
    assert.equal(closes.length, 1, "one Close, not ui/dialog's 16 px X");
    const close = closes[0] as HTMLElement;
    assert.match(close.className, /\bsize-11\b/);
    assert.match(close.className, /\bborder-edge-2\b/);
    const title = document.querySelector('[data-slot="dialog-title"]');
    const body = document.querySelector('[data-slot="dialog-body"]');
    assert.ok(title && body);
    assert.ok(
      title.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING,
      "Close follows the title",
    );
    assert.ok(
      close.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the body follows Close",
    );
  });

  test("Close closes", async () => {
    let next: boolean | undefined;
    await render(
      <ResponsiveDialog open onOpenChange={(o) => (next = o)} title="New list">
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    await act(async () => {
      document.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
    });
    assert.equal(next, false);
  });

  test("a dialog that cannot be dismissed draws no Close", async () => {
    await render(
      <ResponsiveDialog
        open
        onOpenChange={() => {}}
        title="Saving"
        dismissible={false}
      >
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    assert.equal(document.querySelector('[aria-label="Close"]'), null);
  });

  test("hideTitle hides the heading but keeps Close", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Actions" hideTitle>
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    const title = document.querySelector<HTMLElement>(
      '[data-slot="dialog-title"]',
    );
    assert.ok(title?.closest(".sr-only"));
    const close = document.querySelector<HTMLElement>('[aria-label="Close"]');
    assert.ok(close);
    assert.equal(close.closest(".sr-only"), null);
  });
});

describe("ResponsiveDialog on desktop: holdHeight (F-42)", () => {
  const resize = async (el: HTMLElement, height: number) => {
    el.getBoundingClientRect = () =>
      ({
        height,
        width: 560,
        top: 0,
        left: 0,
        right: 560,
        bottom: height,
      }) as DOMRect;
    await act(async () => {
      for (const o of observers) {
        if (o.targets.includes(el))
          o.callback([] as ResizeObserverEntry[], {} as ResizeObserver);
      }
    });
  };

  test("the dialog never shrinks while open, so a tab switch does not jump", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Add" holdHeight>
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    const dialog = content();
    assert.ok(dialog);
    await resize(dialog, 520);
    assert.match(dialog.style.minHeight, /\b520px/);
    await resize(dialog, 494);
    assert.match(dialog.style.minHeight, /\b520px/, "kept the taller height");
    await resize(dialog, 560);
    assert.match(dialog.style.minHeight, /\b560px/);
  });

  test("without holdHeight the dialog sizes to its content", async () => {
    await render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Add">
        <p>body</p>
      </ResponsiveDialog>,
    );
    await flush();
    const dialog = content();
    assert.ok(dialog);
    await resize(dialog, 520);
    assert.equal(dialog.style.minHeight, "");
  });
});
