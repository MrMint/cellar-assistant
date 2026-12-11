/**
 * F-16 (C-add-1): a drop is read once, by the zone it lands on. Home's
 * window-wide zone stands down for a drag over a zone of its own (the Add
 * dialog's, "Drop more") and while a dialog is open, so the dialog is never
 * covered by Home's overlay and no photo is filed twice.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { DropZone } = await import("@/components/app/DropZone");

const photo = new File(["x"], "a.jpg", { type: "image/jpeg" });
const transfer = () => ({
  types: ["Files"],
  items: [{ kind: "file", type: "image/jpeg" }],
  files: [photo],
  dropEffect: "none",
});

const fire = (target: EventTarget, type: string) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: transfer() });
  target.dispatchEvent(event);
  return event;
};

describe("Home's window zone and a zone of its own (F-16)", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const got: string[] = [];

  beforeEach(() => {
    got.length = 0;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const render = async (dialog: boolean) => {
    const self = (
      <DropZone
        accept={["image/*"]}
        label="Drop photos"
        onFiles={() => got.push("dialog")}
      >
        <p>Drop label photos here</p>
      </DropZone>
    );
    await act(async () => {
      root.render(
        <>
          <DropZone
            scope="window"
            accept={["image/*"]}
            label="Drop photos"
            detail="Into Home Cellar"
            onFiles={() => got.push("home")}
          />
          {dialog ? <div role="dialog">{self}</div> : self}
        </>,
      );
    });
  };

  const windowZone = () => host.querySelector('[data-scope="window"]');
  const selfZone = () =>
    host.querySelector('[data-scope="self"]') as HTMLElement;

  test("a drop on the zone of its own is read once, by that zone", async () => {
    await render(false);
    await act(async () => {
      fire(selfZone(), "dragenter");
    });
    assert.equal(windowZone(), null, "Home's overlay stays down");
    await act(async () => {
      fire(selfZone(), "drop");
    });
    assert.deepEqual(got, ["dialog"]);
  });

  test("off the zone of its own again, Home's zone lights and stays lit", async () => {
    await render(false);
    await act(async () => {
      fire(selfZone(), "dragenter");
    });
    // The browser enters the new target before it leaves the old one.
    await act(async () => {
      fire(document.body, "dragenter");
      fire(selfZone(), "dragleave");
    });
    assert.notEqual(windowZone(), null);
  });

  test("while a dialog is open, Home's zone neither lights nor takes the drop", async () => {
    await render(true);
    const elsewhere = host.querySelector('[role="dialog"]') as HTMLElement;
    await act(async () => {
      fire(elsewhere, "dragenter");
    });
    assert.equal(windowZone(), null, "the dialog is never covered");
    let dropped: Event | undefined;
    await act(async () => {
      dropped = fire(elsewhere, "drop");
    });
    assert.deepEqual(got, []);
    // Off the dialog's zone the browser still must not open the file.
    assert.equal(dropped?.defaultPrevented, true);
    await act(async () => {
      fire(selfZone(), "dragenter");
    });
    await act(async () => {
      fire(selfZone(), "drop");
    });
    assert.deepEqual(got, ["dialog"]);
  });

  test("with no dialog and no zone under the drag, Home's zone takes it", async () => {
    await act(async () => {
      root.render(
        <DropZone
          scope="window"
          accept={["image/*"]}
          label="Drop photos"
          onFiles={() => got.push("home")}
        />,
      );
    });
    await act(async () => {
      fire(document.body, "dragenter");
    });
    assert.notEqual(windowZone(), null);
    await act(async () => {
      fire(document.body, "drop");
    });
    assert.deepEqual(got, ["home"]);
  });
});
