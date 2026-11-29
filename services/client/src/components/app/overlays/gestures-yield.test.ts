/**
 * The shell's gestures yield to what owns a touch (touch audit 4, 5): pull
 * to refresh and the edge swipe back must not start on a slider, a drag
 * surface, a horizontal scroller or anything marked `data-vaul-no-drag`.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });

const { touchOwnedWithin } = await import("./gestures");

let shell: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
  shell = document.createElement("main");
  document.body.append(shell);
});

/** A child of `parent`, `levels` deep, with the innermost returned. */
function nest(parent: Element, levels: number): HTMLElement {
  let node = parent;
  for (let i = 0; i < levels; i++) {
    const child = document.createElement("div");
    node.append(child);
    node = child;
  }
  return node as HTMLElement;
}

function scrollable(el: HTMLElement, overflowing: boolean) {
  el.style.overflowX = "auto";
  Object.defineProperty(el, "clientWidth", { value: 300 });
  Object.defineProperty(el, "scrollWidth", {
    value: overflowing ? 900 : 300,
  });
}

describe("touchOwnedWithin", () => {
  test("a plain element inside the shell does not own the touch", () => {
    const leaf = nest(shell, 3);
    assert.equal(touchOwnedWithin(leaf, shell), false);
  });

  test("data-vaul-no-drag on the target or an ancestor owns it", () => {
    const owner = nest(shell, 1);
    owner.setAttribute("data-vaul-no-drag", "");
    assert.equal(touchOwnedWithin(owner, shell), true);
    assert.equal(touchOwnedWithin(nest(owner, 2), shell), true);
  });

  test("a slider owns it", () => {
    const slider = nest(shell, 2);
    slider.setAttribute("role", "slider");
    assert.equal(touchOwnedWithin(nest(slider, 1), shell), true);
  });

  for (const action of ["none", "pan-x", "pan-y"]) {
    test(`touch-action: ${action} owns it`, () => {
      const surface = nest(shell, 1);
      surface.style.touchAction = action;
      assert.equal(touchOwnedWithin(nest(surface, 1), shell), true);
    });
  }

  test("touch-action: manipulation does not", () => {
    const button = nest(shell, 1);
    button.style.touchAction = "manipulation";
    assert.equal(touchOwnedWithin(button, shell), false);
  });

  test("a horizontal scroller owns it only while it overflows", () => {
    const row = nest(shell, 1);
    scrollable(row, true);
    assert.equal(touchOwnedWithin(nest(row, 1), shell), true);
    const fits = nest(shell, 1);
    scrollable(fits, false);
    assert.equal(touchOwnedWithin(nest(fits, 1), shell), false);
  });

  test("the walk stops at the shell: its own styles never count", () => {
    shell.setAttribute("data-vaul-no-drag", "");
    shell.style.touchAction = "pan-y";
    assert.equal(touchOwnedWithin(nest(shell, 2), shell), false);
  });

  test("a text node starts the walk at its parent", () => {
    const owner = nest(shell, 1);
    owner.setAttribute("role", "slider");
    const text = document.createTextNode("4.5");
    owner.append(text);
    assert.equal(touchOwnedWithin(text, shell), true);
    assert.equal(touchOwnedWithin(null, shell), false);
  });
});
