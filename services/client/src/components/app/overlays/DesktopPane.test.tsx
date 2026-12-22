/**
 * FR-8 / F-43: a pane with no `photo` draws the slim head (Lists-desktop
 * `.paneh`): no 320 photo and no glass discs, the title and 44 outlined
 * controls in one 68 row. A pane with a photo keeps the photo head.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";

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

describe("DesktopPane position (F-256, Cellars-desktop shelf-pane)", () => {
  test("a stepping pane says where it is, 'n of m', in its head", async () => {
    for (const head of [null, undefined]) {
      await render(
        <DesktopPane
          open
          onClose={() => {}}
          title="Ridge"
          photo={head}
          position="1 of 27"
          onNext={() => {}}
        >
          <p>body</p>
        </DesktopPane>,
      );
      const at = pane()?.querySelector('[data-slot="pane-position"]');
      assert.equal(at?.textContent, "1 of 27", `photo ${String(head)}`);
    }
  });

  test("H-31: over a photo, a count tightens the row so ⋯ stays on the pane", async () => {
    // Measured in Chromium at 440: "113 of 335" ended 14 px past the inset at
    // gap-2, and "1113 of 2335" fits at gap-1.
    const gap = async (position?: string) => {
      await render(
        <DesktopPane
          open
          onClose={() => {}}
          title="Ridge"
          photo={null}
          position={position}
        >
          <p>body</p>
        </DesktopPane>,
      );
      const row = pane()?.querySelector('[data-slot="pane-discs"]');
      return /\bgap-\d\b/.exec(row?.className ?? "")?.[0];
    };
    assert.equal(await gap("113 of 335"), "gap-1");
    assert.equal(await gap(), "gap-2");
  });

  test("no position, no count (the prop is optional)", async () => {
    await render(
      <DesktopPane open onClose={() => {}} title="Ridge" photo={null}>
        <p>body</p>
      </DesktopPane>,
    );
    assert.equal(pane()?.querySelector('[data-slot="pane-position"]'), null);
  });
});

const photo = <span data-photo="" />;

describe("DesktopPane bar head (F-146, header F-51)", () => {
  test("pageLink: a bar with the page link and Close, the photo below with no discs", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane
        open
        onClose={() => {}}
        title="Barolo"
        photo={photo}
        pageLink="Item page"
        onExpand={() => {}}
        onNext={() => {}}
      >
        <p data-body="" />
      </DesktopPane>,
    );
    const bar = markup.indexOf('data-slot="pane-bar"');
    assert.ok(bar >= 0, "a bar head");
    assert.match(markup, />Item page</);
    assert.match(markup, /aria-label="Close"/);
    assert.doesNotMatch(markup, /data-slot="glass-disc"/);
    assert.doesNotMatch(markup, /aria-label="Open page"/);
    const at = markup.indexOf("data-photo");
    assert.ok(bar < at && at < markup.indexOf("data-body"), "bar, photo, body");
  });

  test("no pageLink: the photo head keeps its discs", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane
        open
        onClose={() => {}}
        title="Barolo"
        photo={photo}
        onExpand={() => {}}
      >
        <p />
      </DesktopPane>,
    );
    assert.match(markup, /data-slot="glass-disc"/);
    assert.doesNotMatch(markup, /data-slot="pane-bar"/);
  });

  test("no photo: the slim head (FR-8) is unchanged", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane open onClose={() => {}} title="Draft">
        <p />
      </DesktopPane>,
    );
    assert.match(markup, /data-slot="pane-head"/);
    assert.doesNotMatch(markup, /data-slot="(pane-bar|glass-disc)"/);
  });
});

describe("DesktopPane Open page in words (F-274)", () => {
  test("photo head: expandLabel gives the glass Open page its words", async () => {
    let expanded = 0;
    await render(
      <DesktopPane
        open
        onClose={() => {}}
        title="Ridge"
        photo={<span />}
        onExpand={() => (expanded += 1)}
        expandLabel="Open page"
      >
        <p>body</p>
      </DesktopPane>,
    );
    const open = pane()?.querySelector<HTMLElement>('[aria-label="Open page"]');
    assert.ok(open);
    assert.equal(open.textContent?.includes("Open page"), true);
    assert.equal(open.dataset.slot, "glass-disc");
    assert.match(open.className, /\bh-11\b/);
    // DESK-25: the disc's `has-[>svg]:p-0` beats a plain `px-3.5`.
    assert.match(open.className, /has-\[>svg\]:px-3\.5/);
    await act(async () => open.click());
    assert.equal(expanded, 1);
  });

  test("slim head: expandLabel gives the outlined Open page its words", async () => {
    await render(
      <DesktopPane
        open
        onClose={() => {}}
        title="Ridge"
        onExpand={() => {}}
        expandLabel="Open page"
      >
        <p>body</p>
      </DesktopPane>,
    );
    const head = pane()?.querySelector<HTMLElement>('[data-slot="pane-head"]');
    const open = head?.querySelector<HTMLElement>('[aria-label="Open page"]');
    assert.equal(open?.textContent?.includes("Open page"), true);
  });

  test("no expandLabel: the glyph alone, as before", async () => {
    await render(
      <DesktopPane
        open
        onClose={() => {}}
        title="Ridge"
        photo={<span />}
        onExpand={() => {}}
      >
        <p>body</p>
      </DesktopPane>,
    );
    const open = pane()?.querySelector<HTMLElement>('[aria-label="Open page"]');
    assert.equal(open?.textContent?.trim(), "");
  });
});
