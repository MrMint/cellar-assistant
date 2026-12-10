/**
 * FR-24 (F-251, F-253): a modal hands focus back to what opened it, even when
 * that control is gone by then — a menu item (to the menu's trigger), or a
 * button inside another modal that closed (to what opened that one).
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useReturnFocus } = await import("./useReturnFocus");

type Handle = { close: () => void };

/** A modal that, once open, holds the hook's close handler. */
function Modal({ open, handle }: { open: boolean; handle: Handle }) {
  const returnFocus = useReturnFocus(open);
  handle.close = () => returnFocus(new Event("close", { cancelable: true }));
  return null;
}

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
const page = document.createElement("div");
document.body.append(page);

afterEach(async () => {
  await act(async () => root.render(null));
  page.replaceChildren();
});

const render = async (open: boolean, handle: Handle) =>
  act(async () => root.render(<Modal open={open} handle={handle} />));

/** A menu's trigger and its open popup, as Radix Popover draws them. */
const menu = () => {
  page.innerHTML = `
    <button id="more" aria-haspopup="dialog" aria-controls="menu-1">More</button>
    <div id="menu-1" role="menu"><button id="add" role="menuitem">Add another</button></div>`;
  const item = document.getElementById("add") as HTMLElement;
  item.focus();
  return item;
};

describe("useReturnFocus (FR-24)", () => {
  test("a still-present opener gets focus back", async () => {
    page.innerHTML = `<button id="open">Open</button>`;
    (document.getElementById("open") as HTMLElement).focus();
    const handle: Handle = { close: () => {} };
    await render(true, handle);
    (document.activeElement as HTMLElement).blur();
    await render(false, handle);
    handle.close();
    assert.equal(document.activeElement?.id, "open");
  });

  test("F-251: a menu item that closed returns focus to the menu's trigger", async () => {
    menu();
    const handle: Handle = { close: () => {} };
    await render(true, handle);
    document.getElementById("menu-1")?.remove();
    await render(false, handle);
    handle.close();
    assert.equal(document.activeElement?.id, "more");
  });

  test("F-251: the menu item already unmounted as the modal opened still counts", async () => {
    menu();
    // The popup closes in the same commit that opens the modal: focus is
    // on <body> by the time the modal reads its opener.
    document.getElementById("menu-1")?.remove();
    assert.equal(document.activeElement, document.body);
    const handle: Handle = { close: () => {} };
    await render(true, handle);
    await render(false, handle);
    handle.close();
    assert.equal(document.activeElement?.id, "more");
  });

  test("F-253: a modal opened from a modal that closed returns to the first opener", async () => {
    page.innerHTML = `<button id="rail-add">Add</button>`;
    (document.getElementById("rail-add") as HTMLElement).focus();
    const outerRoot = createRoot(document.createElement("div"));
    const add: Handle = { close: () => {} };
    await act(async () => outerRoot.render(<Modal open handle={add} />));
    // Inside Add: Type it takes focus, then Add unmounts with it.
    const typeIt = document.createElement("button");
    page.append(typeIt);
    typeIt.focus();
    typeIt.remove();
    await act(async () => outerRoot.render(null));
    const typeItDialog: Handle = { close: () => {} };
    await render(true, typeItDialog);
    await render(false, typeItDialog);
    typeItDialog.close();
    assert.equal(document.activeElement?.id, "rail-add");
  });

  test("focus a click moved off a control still present is no opener", async () => {
    page.innerHTML = `<button id="elsewhere">Elsewhere</button>`;
    const control = document.getElementById("elsewhere") as HTMLElement;
    control.focus();
    control.blur();
    const handle: Handle = { close: () => {} };
    await render(true, handle);
    await render(false, handle);
    handle.close();
    assert.equal(document.activeElement, document.body);
  });
});
