/**
 * F-195 (FR-8): a toast's action can carry an accessible name that says
 * more than its visible word ("Undo moving Rioja" behind "Undo"), and a toast
 * kept up on its action (`keepOnAction`) takes the step's outcome in place —
 * the tier list's Undo → "Put Rioja back · Redo" — instead of that update
 * landing on a toast already leaving the screen.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/lib/feedback", () => ({ feedback: () => {} }));

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Toaster, toast } = await import("sonner");
const { actionLabelNode, notify } = await import("./notify");

const wait = (ms: number) =>
  act(async () => new Promise((r) => setTimeout(r, ms)));

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Toaster)));
});
afterEach(async () => {
  toast.dismiss();
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const actionButton = () =>
  document.querySelector<HTMLButtonElement>("button[data-action]");

describe("notify: an action's accessible name (F-195)", () => {
  test("without one, the action is the bare word", () => {
    assert.equal(actionLabelNode("Undo"), "Undo");
    assert.equal(actionLabelNode("Undo", "Undo"), "Undo");
  });

  test("with one, the word shows and the name is what is read", async () => {
    notify("Moved to #2 · Good", {
      id: "edit",
      undo: () => {},
      actionAriaLabel: "Undo moving Rioja",
    });
    await wait(20);
    const button = actionButton();
    assert.ok(button, "no action button");
    const shown = button.querySelector('[aria-hidden="true"]');
    const read = button.querySelector(".sr-only");
    assert.equal(shown?.textContent, "Undo");
    assert.equal(read?.textContent, "Undo moving Rioja");
  });

  test("kept up on its action, the toast takes the step's outcome in place", async () => {
    let step: Promise<void> | undefined;
    notify("Moved to #2 · Good", {
      id: "edit",
      keepOnAction: true,
      actionAriaLabel: "Undo moving Rioja",
      undo: () => {
        // The step answers a moment later, as a server round trip does.
        step = new Promise<void>((resolve) =>
          setTimeout(() => {
            notify("Put Rioja back in its place", {
              id: "edit",
              actionLabel: "Redo",
              keepOnAction: true,
              undo: () => {},
            });
            resolve();
          }, 50),
        );
      },
    });
    await wait(20);
    await act(async () => actionButton()?.click());
    await act(async () => step);
    await wait(500);
    assert.match(document.body.textContent ?? "", /Put Rioja back/);
    assert.equal(actionButton()?.textContent, "Redo");
  });
});

/**
 * F-150 (F-121, W-b-19): a toast can offer a second action beside Undo —
 * "Saved as “Friday”" with Open list and Undo. It is outlined like the first
 * (O-4), runs its own handler, and a later update without it drops it.
 */
describe("notify: a second action (F-150)", () => {
  const secondButton = () =>
    document.querySelector<HTMLButtonElement>("button[data-cancel]");

  test("shows beside Undo, outlined, and runs its own handler", async () => {
    let opened = 0;
    let undone = 0;
    notify("Saved as “Friday”", {
      id: "saved",
      undo: () => {
        undone += 1;
      },
      secondAction: {
        label: "Open list",
        onClick: () => {
          opened += 1;
        },
      },
    });
    await wait(20);
    const second = secondButton();
    assert.ok(second, "no second action");
    assert.equal(second.textContent, "Open list");
    assert.match(second.className, /border-toast-act/);
    assert.equal(actionButton()?.textContent, "Undo");
    await act(async () => second.click());
    assert.equal(opened, 1);
    assert.equal(undone, 0);
  });

  test("its outline is the Toaster's action outline", async () => {
    const { SECOND_ACTION_CLASS } = await import("./notify");
    const { TOAST_ACTION_CLASS } = await import("./Toaster");
    assert.equal(SECOND_ACTION_CLASS, TOAST_ACTION_CLASS);
  });

  test("an update without it drops it", async () => {
    notify("Saved as “Friday”", {
      id: "saved",
      undo: () => {},
      secondAction: { label: "Open list", onClick: () => {} },
    });
    await wait(20);
    notify("Saved", { id: "saved", undo: () => {} });
    await wait(20);
    assert.equal(secondButton(), null);
  });
});

describe("focus after a toast (R-90)", () => {
  for (const leaves of ["its action", "its second action"]) {
    test(`${leaves} gives focus back at once, so its going never takes it`, async () => {
      const { Popover, PopoverAnchor, PopoverContent } =
        await import("@/components/ui/popover");
      const opener = document.createElement("button");
      document.body.append(opener);
      opener.focus();
      notify("Poured", {
        undo: () => notify("Pour undone", { durationMs: 150 }),
        secondAction: {
          label: "Rate it",
          onClick: () => void notify("Pour undone", { durationMs: 150 }),
        },
      });
      await wait(20);
      const pressed =
        leaves === "its action"
          ? actionButton()
          : document.querySelector<HTMLButtonElement>("button[data-cancel]");
      assert.ok(pressed);
      await act(async () => {
        pressed.focus();
        pressed.click();
      });
      assert.equal(document.activeElement, opener);

      const closes: boolean[] = [];
      const host = document.createElement("div");
      document.body.append(host);
      const over = createRoot(host);
      await act(async () =>
        over.render(
          createElement(
            Popover,
            { open: true, onOpenChange: (next) => closes.push(next) },
            createElement(PopoverAnchor),
            createElement(PopoverContent, null, createElement("button")),
          ),
        ),
      );
      await wait(900);
      assert.equal(document.querySelector("[data-sonner-toast]"), null);
      assert.deepEqual(closes, [], "the toast's going closed the popover");
      await act(async () => over.unmount());
    });
  }
});

describe("a toast updated in place and its clock (VH-2)", () => {
  const up = () => document.querySelector("[data-sonner-toast]") !== null;
  const same = () => {};
  for (const [what, first, next, stays] of [
    [
      "a new outcome gets its whole time",
      { tone: "error", undo: () => {}, actionLabel: "Try again" },
      { undo: () => {} },
      true,
    ],
    [
      "new words alone keep the time that is left",
      { undo: same },
      { undo: same },
      false,
    ],
  ] as const) {
    test(what, async () => {
      const id = `clock-${what}`;
      notify("First", { ...first, id, keepOnAction: true, durationMs: 600 });
      await wait(20);
      // A pointer on the toast stops sonner's clock, which keeps what is left.
      const list = document.querySelector("[data-sonner-toaster]");
      assert.ok(list);
      await wait(380);
      const move = (type: string) =>
        act(async () =>
          list.dispatchEvent(new MouseEvent(type, { bubbles: true })),
        );
      await move("mousemove");
      await wait(20);
      notify("Second", { ...next, id, durationMs: 600 });
      await wait(20);
      await move("mouseout");
      await wait(450);
      const shown =
        up() && document.querySelector('[data-removed="true"]') === null;
      assert.equal(shown, stays);
      await wait(700);
      assert.equal(up(), false, "it still leaves in the end");
    });
  }
});
