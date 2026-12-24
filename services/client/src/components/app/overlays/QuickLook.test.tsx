/** Quick look opened from a list that counts bottles (A9). */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

// happy-dom's Web Animations reject on cancel; motion jumps to its end.
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { QuickLook } = await import("./QuickLook");

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));
const press = (el: Element | null | undefined) =>
  act(async () => (el as HTMLElement).click());
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const ITEMS = [{ id: "a", title: "Muga Reserva", href: "/wines/a" }];
const look = (extra = {}) =>
  render(
    <QuickLook
      items={ITEMS}
      index={0}
      onIndexChange={() => {}}
      open
      onOpenChange={() => {}}
      {...extra}
    />,
  );

describe("QuickLook's top row", () => {
  test("counts and only closes, unless told", async () => {
    await look();
    assert.ok(document.querySelector('[data-slot="quick-look-counter"]'));
    assert.ok(button("Close"));
  });
  test("no counter, and a control before Close", async () => {
    let selected = 0;
    await look({
      counter: false,
      action: (
        <button type="button" onClick={() => (selected += 1)}>
          Select
        </button>
      ),
    });
    assert.equal(
      document.querySelector('[data-slot="quick-look-counter"]'),
      null,
    );
    await press(button("Select"));
    assert.equal(selected, 1);
    assert.equal(button("Select")?.nextElementSibling, button("Close"));
  });
});
