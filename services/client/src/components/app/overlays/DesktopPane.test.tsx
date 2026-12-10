/**
 * FR-8 / F-43: a pane with no `photo` draws the slim head (Lists-desktop
 * `.paneh`): no 320 photo and no glass discs, the title and 44 outlined
 * controls in one 68 row. A pane with a photo keeps the photo head.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/activity",
  useSearchParams: () => new URLSearchParams(),
}));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { DesktopPane } = await import("./DesktopPane");
const { resetLayers } = await import("./layers");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = async (node: ReactNode) => {
  await act(async () => root.render(node));
};
const pane = () =>
  container.querySelector<HTMLElement>('[data-slot="desktop-pane"]');

beforeEach(() => {
  resetLayers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("DesktopPane slim head (F-43, FR-8)", () => {
  test("no photo: no 320 photo, no glass discs; the title and controls in a slim head", async () => {
    let closed = 0;
    let expanded = 0;
    await render(
      <DesktopPane
        open
        onClose={() => (closed += 1)}
        title="Tuesday, 3 check-ins"
        onExpand={() => (expanded += 1)}
      >
        <p>body</p>
      </DesktopPane>,
    );
    const el = pane();
    assert.ok(el);
    assert.equal(el.querySelector(".h-80"), null, "no 320 photo block");
    assert.equal(el.querySelector('[data-slot="glass-disc"]'), null);
    const head = el.querySelector<HTMLElement>('[data-slot="pane-head"]');
    assert.ok(head);
    assert.match(head.className, /\bh-17\b/);
    assert.equal(head.textContent?.includes("Tuesday, 3 check-ins"), true);
    const close = head.querySelector<HTMLElement>('[aria-label="Close"]');
    assert.ok(close);
    assert.match(close.className, /\bsize-11\b/);
    assert.match(close.className, /\bborder-edge-2\b/);
    await act(async () => close.click());
    assert.equal(closed, 1);
    const open = head.querySelector<HTMLElement>('[aria-label="Open page"]');
    assert.ok(open);
    await act(async () => open.click());
    assert.equal(expanded, 1);
    assert.equal(
      head.querySelector('[aria-label="Previous"]'),
      null,
      "no stepping offered, no stepping drawn",
    );
  });

  test("no photo, with stepping: Previous and Next in the slim head", async () => {
    await render(
      <DesktopPane open onClose={() => {}} title="Ridge" onNext={() => {}}>
        <p>body</p>
      </DesktopPane>,
    );
    const head = pane()?.querySelector('[data-slot="pane-head"]');
    assert.ok(head);
    assert.equal(
      head.querySelector<HTMLButtonElement>('[aria-label="Previous"]')
        ?.disabled,
      true,
    );
    assert.equal(
      head.querySelector<HTMLButtonElement>('[aria-label="Next"]')?.disabled,
      false,
    );
  });

  test("a photo (even an empty one) keeps the photo head with its discs", async () => {
    await render(
      <DesktopPane open onClose={() => {}} title="Ridge" photo={null}>
        <p>body</p>
      </DesktopPane>,
    );
    const el = pane();
    assert.ok(el?.querySelector(".h-80"));
    assert.ok(el?.querySelector('[data-slot="glass-disc"]'));
    assert.equal(el?.querySelector('[data-slot="pane-head"]'), null);
  });
});
