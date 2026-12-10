/**
 * F-167 (F-133, #988): `holdHeight` holds the dialog at its tallest layout
 * height. The open animation scales it to 95%, so a measure taken mid-open
 * must read the unscaled box (`offsetHeight`), not the transformed rect, or
 * Add's Label to Menu still jumps (538 to 511 at 1440x900).
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { holdTallest } from "./ResponsiveDialog";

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

process.on("exit", () => {
  globalThis.ResizeObserver = realObserver;
});
