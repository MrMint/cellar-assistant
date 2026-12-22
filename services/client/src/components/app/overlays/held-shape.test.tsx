/**
 * VQ-2 to VQ-8: an overlay keeps the shape it opened in, so a phone turned
 * past `md` keeps what is typed, the focus and the caret. The first
 * correction on a cold desktop load still happens.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ResponsiveDialog } = await import("../ResponsiveDialog");
const { VAUL_SETTLE_MS } = await import("../sheet-physics");
const { openLayers, resetLayers } = await import("./layers");
const width = {
  set: (px: number) => {
    // happy-dom takes every query for unmatched until its first resize.
    window.dispatchEvent(new Event("resize"));
    (
      window as unknown as {
        happyDOM: { setViewport: (size: { width: number }) => void };
      }
    ).happyDOM.setViewport({ width: px });
  },
};

/** As the forms do: the text is the content's own state. */
function Field() {
  const [text, setText] = useState("");
  return (
    <input
      aria-label="Name"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}

let root: ReturnType<typeof createRoot>;
const show = (open: boolean) =>
  act(async () =>
    root.render(
      <ResponsiveDialog open={open} onOpenChange={() => {}} title="Form">
        <Field />
      </ResponsiveDialog>,
    ),
  );
const turn = (px: number) => act(async () => width.set(px));
const shape = () =>
  document.querySelector('[data-slot="bottom-sheet"]')
    ? "sheet"
    : document.querySelector('[data-slot="dialog-content"]')
      ? "dialog"
      : null;
const field = () => {
  const input = document.querySelector<HTMLInputElement>("input");
  assert.ok(input);
  return input;
};
const type = (text: string) =>
  act(async () => {
    const input = field();
    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(() => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("an overlay keeps the shape it opened in", () => {
  for (const [from, to, opened] of [
    [430, 932, "sheet"],
    [1180, 820, "dialog"],
  ] as const) {
    test(`${opened}: ${from} to ${to} and back keeps the text and the focus`, async () => {
      width.set(from);
      await show(false);
      await show(true);
      assert.equal(shape(), opened);
      await type("Rack 3");
      const typedIn = field();
      for (const px of [to, from]) {
        await turn(px);
        assert.equal(shape(), opened);
        assert.equal(field(), typedIn);
        assert.equal(field().value, "Rack 3");
        assert.equal(document.activeElement, typedIn);
        // Back still has one layer to close.
        assert.equal(openLayers(), 1);
      }
    });
  }

  test("already open on a cold desktop load, it becomes the dialog", async () => {
    width.set(1440);
    await show(true);
    assert.equal(shape(), "dialog");
  });

  test("closed after a turn, it opens in the width's own shape", async () => {
    width.set(430);
    await show(true);
    await turn(932);
    assert.equal(shape(), "sheet");
    await show(false);
    await act(() => new Promise((r) => setTimeout(r, VAUL_SETTLE_MS + 50)));
    await show(true);
    assert.equal(shape(), "dialog");
  });

  test("opened again before the close has ended, it takes the width's shape", async () => {
    width.set(430);
    await show(true);
    await turn(932);
    await show(false);
    await show(true);
    assert.equal(shape(), "dialog");
  });

  // vaul pins a height at the first resize with a field focused.
  for (const [keyboard, height] of [
    [false, ""],
    [true, "387px"],
  ] as const) {
    test(`turned ${keyboard ? "under a keyboard, the sheet's height stays vaul's" : "without a keyboard, the sheet takes its own height again"}`, async () => {
      width.set(430);
      await show(false);
      await show(true);
      await type("Rack 3");
      const seen: Element[] = [];
      field().scrollIntoView = function (this: Element) {
        seen.push(this);
      };
      const sheet = field().closest<HTMLElement>("[data-vaul-drawer]");
      assert.ok(sheet);
      sheet.style.height = "387px";
      const real = Object.getOwnPropertyDescriptor(window, "visualViewport");
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: Object.assign(new EventTarget(), {
          height: window.innerHeight - (keyboard ? 250 : 0),
        }),
      });
      try {
        await turn(932);
        await act(() => new Promise((r) => setTimeout(r, 50)));
        assert.equal(sheet.style.height, height);
        assert.deepEqual(seen, [field()], "the field is brought into view");
      } finally {
        if (real) Object.defineProperty(window, "visualViewport", real);
        else Reflect.deleteProperty(window, "visualViewport");
      }
    });
  }
});
