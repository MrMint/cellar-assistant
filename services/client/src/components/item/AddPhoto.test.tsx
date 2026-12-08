/**
 * Add photo in a DOM: the full-screen camera (FI2-1) and its failure state
 * (ITM-22, F-102). A refused save says "Couldn’t save it" with one Try
 * again, which sends the same photo again; the library stays the title
 * bar's one control. `CaptureCamera` is stood in for by a shutter button.
 */
import { mock } from "bun:test";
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

type CameraProps = {
  onCapture: (dataUrl: string) => void;
  footer?: React.ReactNode;
  overlay?: React.ReactNode;
  dimShutter?: boolean;
};
mock.module("@/components/capture/CaptureCamera", () => ({
  CaptureCamera: ({ onCapture, footer, overlay, dimShutter }: CameraProps) => (
    <div data-testid="capture-camera">
      {overlay}
      <button
        type="button"
        data-testid="shutter"
        data-dim={dimShutter ? "yes" : "no"}
        onClick={() => onCapture("data:image/jpeg;base64,aGVsbG8=")}
      >
        Take the photo
      </button>
      {footer}
    </div>
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddPhotoModal } = await import("./AddPhoto");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const flush = () => act(async () => {});
const byText = (text: string) =>
  [...document.querySelectorAll("button")].filter(
    (button) => button.textContent?.trim() === text,
  );

describe("Add photo camera (FI2-1)", () => {
  test("opens full screen, not as a bottom sheet", async () => {
    await act(async () =>
      root.render(
        <AddPhotoModal
          open
          onClose={() => {}}
          onCapture={async () => {}}
          title="Photo of this bottle"
        />,
      ),
    );
    const dialog = document.querySelector('[data-slot="add-photo"]');
    assert.ok(dialog !== null, "the camera dialog is not mounted");
    assert.equal(dialog.getAttribute("role"), "dialog");
    assert.match(dialog.className, /fixed inset-0/);
    assert.equal(document.querySelector('[data-slot="drawer-content"]'), null);
    assert.equal(document.querySelector("[data-vaul-drawer]"), null);
    // The title names the dialog.
    const labelledBy = dialog.getAttribute("aria-labelledby");
    assert.ok(labelledBy !== null);
    assert.equal(
      document.getElementById(labelledBy)?.textContent,
      "Photo of this bottle",
    );
  });

  test("Close closes it", async () => {
    let closed = 0;
    await act(async () =>
      root.render(
        <AddPhotoModal
          open
          onClose={() => {
            closed += 1;
          }}
          onCapture={async () => {}}
        />,
      ),
    );
    const close = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Close the camera"]',
    );
    assert.ok(close !== null);
    await act(async () => close.click());
    assert.ok(closed >= 1);
  });
});

describe("Add photo failure state (ITM-22)", () => {
  test("a refused save: Couldn’t save it, one Try again that resends the photo", async () => {
    const sent: File[] = [];
    let refuse = true;
    await act(async () =>
      root.render(
        <AddPhotoModal
          open
          onClose={() => {}}
          onCapture={async (file) => {
            sent.push(file);
            if (refuse) throw new Error("The upload was refused.");
          }}
        />,
      ),
    );
    const shutter = document.querySelector<HTMLButtonElement>(
      '[data-testid="shutter"]',
    );
    assert.ok(shutter !== null);
    await act(async () => shutter.click());
    await flush();

    const alert = document.querySelector('[data-slot="photo-stage"]');
    assert.ok(alert !== null, "no failure stage");
    assert.equal(alert.getAttribute("role"), "alert");
    assert.match(alert.textContent ?? "", /Couldn’t save it/);
    assert.match(alert.textContent ?? "", /The upload was refused\./);
    // One retry, one library (the title bar's); no "Choose a photo".
    assert.equal(byText("Try again").length, 1);
    assert.equal(
      document.querySelectorAll('[aria-label="Choose from your photos"]')
        .length,
      1,
    );
    assert.equal(byText("Choose a photo").length, 0);
    assert.equal(byText("Choose from library").length, 0);

    refuse = false;
    const retry = byText("Try again")[0];
    assert.ok(retry !== undefined);
    await act(async () => retry.click());
    await flush();
    assert.equal(sent.length, 2);
    assert.equal(sent[1], sent[0], "Try again sends the same photo");
    assert.equal(document.querySelector('[data-slot="photo-stage"]'), null);
  });

  test("while saving the shutter dims and the stage says Saving", async () => {
    let finish: () => void = () => {};
    await act(async () =>
      root.render(
        <AddPhotoModal
          open
          onClose={() => {}}
          onCapture={() =>
            new Promise<void>((resolve) => {
              finish = resolve;
            })
          }
        />,
      ),
    );
    const shutter = document.querySelector<HTMLButtonElement>(
      '[data-testid="shutter"]',
    );
    assert.ok(shutter !== null);
    await act(async () => shutter.click());
    const stage = document.querySelector('[data-slot="photo-stage"]');
    assert.equal(stage?.getAttribute("role"), "status");
    assert.match(stage?.textContent ?? "", /Saving/);
    assert.equal(
      document
        .querySelector('[data-testid="shutter"]')
        ?.getAttribute("data-dim"),
      "yes",
    );
    await act(async () => finish());
    await flush();
  });
});
