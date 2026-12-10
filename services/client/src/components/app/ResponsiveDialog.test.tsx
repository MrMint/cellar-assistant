/**
 * F-167 (F-133, #988): `holdHeight` holds the dialog at its tallest layout
 * height. The open animation scales it to 95%, so a measure taken mid-open
 * must read the unscaled box (`offsetHeight`), not the transformed rect, or
 * Add's Label to Menu still jumps (538 to 511 at 1440x900).
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();

const { holdTallest, openingFocus } = await import("./ResponsiveDialog");

type Callback = () => void;
const observers: { cb: Callback; disconnected: boolean }[] = [];
const realObserver = globalThis.ResizeObserver;

globalThis.ResizeObserver = class {
  private entry: { cb: Callback; disconnected: boolean };
  constructor(cb: Callback) {
    this.entry = { cb, disconnected: false };
    observers.push(this.entry);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    this.entry.disconnected = true;
  }
} as unknown as typeof ResizeObserver;

afterEach(() => {
  observers.length = 0;
});

/** A dialog mid-open: laid out `layout` tall, drawn at `scale` of it. */
const dialog = (layout: number, scale: number) => {
  const node = {
    offsetHeight: layout,
    style: { minHeight: "" },
    getBoundingClientRect: () => ({ height: node.offsetHeight * scale }),
  };
  return node;
};

const fire = () => {
  for (const o of observers) if (!o.disconnected) o.cb();
};

describe("ResponsiveDialog holdHeight (F-167)", () => {
  test("holds the unscaled height measured mid-open, not the 95% rect", () => {
    const node = dialog(538, 0.95);
    holdTallest(node as unknown as HTMLElement);
    fire();
    assert.equal(node.style.minHeight, "min(538px, 85dvh)");
  });

  test("grows with the body and never shrinks (Label to Menu)", () => {
    const node = dialog(538, 1);
    holdTallest(node as unknown as HTMLElement);
    fire();
    node.offsetHeight = 511;
    fire();
    assert.equal(node.style.minHeight, "min(538px, 85dvh)");
    node.offsetHeight = 600;
    fire();
    assert.equal(node.style.minHeight, "min(600px, 85dvh)");
  });

  test("F-178: never reads the rect; a box with no layout height holds nothing", () => {
    const node = dialog(0, 1);
    node.getBoundingClientRect = () => {
      throw new Error("read the transformed rect");
    };
    holdTallest(node as unknown as HTMLElement);
    fire();
    assert.equal(node.style.minHeight, "");
    node.offsetHeight = 420;
    fire();
    assert.equal(node.style.minHeight, "min(420px, 85dvh)");
  });

  test("the returned cleanup disconnects the observer", () => {
    const stop = holdTallest(dialog(100, 1) as unknown as HTMLElement);
    stop?.();
    assert.ok(observers.every((o) => o.disconnected));
  });
});

/**
 * F-233 (F-223, #1011): a chip group keeps one stop in the tab order and
 * gives the rest `tabindex="-1"`. The opening focus must land where Tab
 * would, the first tabbable control, never a skipped chip.
 */
describe("ResponsiveDialog opening focus (F-233)", () => {
  const mount = (html: string) => {
    const root = document.createElement("div");
    root.innerHTML = html;
    document.body.replaceChildren(root);
    return root;
  };

  test("skips a button taken out of the tab order", () => {
    const root = mount(`
      <div data-slot="dialog-body">
        <button tabindex="-1" id="skipped">Wine</button>
        <button tabindex="0" id="chip">Beer</button>
      </div>`);
    assert.equal(openingFocus(root).id, "chip");
  });

  test("skips an input taken out of the tab order", () => {
    const root = mount(`
      <div data-slot="dialog-body">
        <input tabindex="-1" id="skipped" />
        <textarea id="notes"></textarea>
      </div>`);
    assert.equal(openingFocus(root).id, "notes");
  });

  test("falls through to the footer when the body has only skipped controls", () => {
    const root = mount(`
      <div data-slot="dialog-body"><button tabindex="-1">Wine</button></div>
      <div data-slot="dialog-footer"><button id="done">Done</button></div>`);
    assert.equal(openingFocus(root).id, "done");
  });

  test("lands on the dialog when nothing is tabbable", () => {
    const root = mount(
      `<div data-slot="dialog-body"><button disabled>Wine</button></div>`,
    );
    assert.equal(openingFocus(root), root);
  });
});

process.on("exit", () => {
  globalThis.ResizeObserver = realObserver;
});
