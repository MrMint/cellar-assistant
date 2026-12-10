/**
 * F-254 (v3 walk-a N-5): a phone sheet takes the desktop dialog's opening
 * focus (F-233), so focus is inside it and its trap holds Tab, but never a
 * text field (that raises the keyboard). F-253: a control marked
 * `data-opening-focus` wins.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { BottomSheet, openingFocus, SHEET_FOCUS_SLOTS } = await import(
  "./BottomSheet"
);

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const sheet = () =>
  document.querySelector<HTMLElement>('[data-slot="bottom-sheet"]');

describe("BottomSheet opening focus (F-254)", () => {
  test("focus moves into the sheet, to its first control", async () => {
    const opener = document.createElement("button");
    opener.textContent = "New list";
    document.body.append(opener);
    opener.focus();
    await act(async () => {
      root.render(
        <BottomSheet open onOpenChange={() => {}} title="New list">
          <button type="button" tabIndex={-1}>
            Wine
          </button>
          <button type="button" id="kind">
            Beer
          </button>
        </BottomSheet>,
      );
      await wait(20);
    });
    assert.equal(document.activeElement?.id, "kind");
  });

  test("closing hands focus back to the opener while vaul still holds the sheet", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const sheetWith = (open: boolean) => (
      <BottomSheet open={open} onOpenChange={() => {}} title="New list">
        <button type="button">Beer</button>
      </BottomSheet>
    );
    await act(async () => {
      root.render(sheetWith(true));
      await wait(20);
    });
    assert.notEqual(document.activeElement, opener);
    await act(async () => {
      root.render(sheetWith(false));
      await wait(20);
    });
    assert.equal(document.activeElement, opener);
  });

  test("a text field first: the sheet itself takes focus, not the field", async () => {
    await act(async () => {
      root.render(
        <BottomSheet open onOpenChange={() => {}} title="New list">
          <input aria-label="Name" />
          <button type="button">Wine</button>
        </BottomSheet>,
      );
      await wait(20);
    });
    assert.ok(sheet() !== null);
    assert.equal(document.activeElement, sheet());
  });
});

describe("openingFocus", () => {
  const mount = (html: string) => {
    const node = document.createElement("div");
    node.innerHTML = html;
    document.body.replaceChildren(node);
    return node;
  };

  test("F-253: a control marked data-opening-focus wins over the first control", () => {
    const node = mount(`
      <div data-slot="dialog-body">
        <button id="back">Back to Add</button>
        <input id="name" data-opening-focus />
      </div>`);
    assert.equal(openingFocus(node).id, "name");
  });

  test("keyboardless: never a marked text field either", () => {
    const node = mount(`
      <div data-slot="sheet-body">
        <input id="name" data-opening-focus />
        <button id="b">B</button>
      </div>`);
    assert.equal(
      openingFocus(node, { slots: SHEET_FOCUS_SLOTS, keyboardless: true }),
      node,
    );
  });

  test("keyboardless: a radio is not a text field", () => {
    const node = mount(`
      <div data-slot="sheet-body"><input type="radio" id="r" /></div>`);
    assert.equal(
      openingFocus(node, { slots: SHEET_FOCUS_SLOTS, keyboardless: true }).id,
      "r",
    );
  });
});
