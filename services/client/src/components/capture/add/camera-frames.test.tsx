/**
 * Capture-Camera's no-feed pages and dock (J-22, J-23) under happy-dom: the
 * board's words for each reason the camera has no picture, the steps sheet
 * behind `How to turn it on`, the page following the theme while no picture
 * shows, `Light` in the header's right slot, the five-slot shoot row with a
 * dimmed (never `disabled`) shutter, the AI-off pill, and a mode whose
 * reading is not set up never asking for the camera. The scanner is stood
 * in; its `failure` is what `getUserMedia` would have thrown.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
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

let failure: { name: string } | null = null;
let torchSupported = false;
let starts = 0;
mock.module("@/hooks/useBarcodeScanner", () => ({
  useBarcodeScanner: () => ({
    videoRef: { current: null },
    isSupported: true,
    failure,
    startScanning: async () => {
      starts += 1;
    },
    stopScanning: () => {},
    toggleTorch: () => {},
    torchSupported,
    torchEnabled: false,
    captureFrame: () => null,
    sampleFrame: () => null,
  }),
}));

const setPermission = (state: string) => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: async () => ({ state }) },
  });
};

const { act } = await import("react");
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("../CaptureCamera");
const { CaptureHeader } = await import("../CaptureChrome");

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const mount = async (node: ReactNode) => {
  starts = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(node));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const text = () => container.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  );
const scope = () =>
  container.querySelector<HTMLElement>('[data-slot="capture-camera"]');

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  failure = null;
  torchSupported = false;
  localStorage.clear();
  if (root !== null) {
    const mounted = root;
    await act(async () => mounted.unmount());
    root = null;
  }
  document.body.innerHTML = "";
});

describe("no-feed pages (J-22)", () => {
  test("first ask: the board's nine words, Allow camera and Not now", async () => {
    setPermission("prompt");
    let skipped = 0;
    await mount(
      <CaptureCamera onCapture={() => {}} onNotNow={() => (skipped += 1)} />,
    );
    assert.match(text(), /Read labels with the camera/);
    assert.match(text(), /Only while you scan\./);
    assert.doesNotMatch(text(), /Turn on the camera|Choose a photo/);
    assert.equal(starts, 0);
    await act(async () => button("Not now")?.click());
    assert.equal(skipped, 1);
    await act(async () => button("Allow camera")?.click());
    assert.equal(starts, 1);
  });

  test("blocked: Use a photo leads, How to turn it on opens the steps", async () => {
    setPermission("granted");
    failure = { name: "NotAllowedError" };
    await mount(<CaptureCamera onCapture={() => {}} />);
    assert.match(text(), /Camera is off/);
    assert.match(text(), /Turn it on in Settings to scan\./);
    assert.ok(button("Use a photo"));
    assert.equal(button("Open Settings"), undefined);
    await act(async () => button("How to turn it on")?.click());
    const sheet = document.querySelector('[data-slot="camera-help-steps"]');
    assert.ok(sheet, "the steps sheet opened");
    assert.deepEqual(
      [...(sheet?.querySelectorAll("li") ?? [])].map((li) =>
        li.textContent?.replace(/^\d/, ""),
      ),
      ["Open Settings, then Apps", "Tap Safari, then Camera", "Choose Allow"],
    );
  });

  test("no camera, and a busy one: the board's words, retry is an outline", async () => {
    setPermission("granted");
    failure = { name: "NotFoundError" };
    await mount(<CaptureCamera onCapture={() => {}} />);
    assert.match(text(), /No camera here/);
    assert.match(text(), /Use a photo, or type it in\./);
    assert.equal(button("Try again"), undefined);
    await act(async () => root?.unmount());
    root = null;

    failure = { name: "NotReadableError" };
    await mount(<CaptureCamera onCapture={() => {}} />);
    assert.match(text(), /Camera is in use/);
    assert.match(text(), /Another app has it\./);
    assert.match(button("Try again")?.className ?? "", /border/);
    assert.doesNotMatch(button("Try again")?.className ?? "", /bg-primary/);
  });

  test("a page with no picture follows the theme; a picture stays dark", async () => {
    setPermission("granted");
    await mount(<CaptureCamera onCapture={() => {}} />);
    assert.match(scope()?.className ?? "", /keep-dark/);
    await act(async () => root?.unmount());
    root = null;

    failure = { name: "NotAllowedError" };
    await mount(<CaptureCamera onCapture={() => {}} />);
    assert.doesNotMatch(scope()?.className ?? "", /keep-dark/);
    assert.equal(scope()?.dataset.feed, "none");
  });

  test("reading not set up: its frame, no camera asked, shutter dimmed", async () => {
    setPermission("granted");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        library={false}
        unavailable={{
          glyph: null,
          title: "Menu reading isn’t set up",
          body: "Labels and places still work.",
          main: { word: "Add an item", look: "solid", onClick: () => {} },
        }}
      />,
    );
    assert.equal(starts, 0);
    assert.match(text(), /Menu reading isn’t set up/);
    assert.equal(button("Choose from your photos"), undefined);
    const shutter = container.querySelector('[data-slot="shutter"]');
    assert.equal(shutter?.getAttribute("aria-disabled"), "true");
    assert.equal(shutter?.hasAttribute("disabled"), false);
    assert.doesNotMatch(shutter?.className ?? "", /opacity/);
  });
});

describe("the dock (J-23)", () => {
  test("Photos is a slot with its word; Light sits in the header's right slot", async () => {
    setPermission("granted");
    torchSupported = true;
    await mount(
      <div>
        <CaptureHeader title="Add to Home Cellar" />
        <div>
          <CaptureCamera onCapture={() => {}} />
        </div>
      </div>,
    );
    const photos = button("Choose from your photos");
    assert.ok(photos);
    assert.match(photos?.textContent ?? "", /Photos/);
    const slot = container.querySelector('[data-slot="capture-light-slot"]');
    assert.match(slot?.textContent ?? "", /Light/, "Light is in the header");
    const viewfinder = container.querySelector('[data-slot="viewfinder"]');
    assert.doesNotMatch(viewfinder?.textContent ?? "", /Light/);
  });

  test("the shoot row has five fixed slots", async () => {
    setPermission("granted");
    await mount(<CaptureCamera onCapture={() => {}} />);
    const row = container.querySelector('[data-slot="shoot-row"]');
    assert.equal(row?.children.length, 5);
  });

  test("ADD-60: the AI-off pill over a live shutter", async () => {
    setPermission("granted");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        readingOff="Label reading isn’t set up"
      />,
    );
    await act(async () => {
      container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
    });
    const pill = container.querySelector('[data-slot="reading-off-pill"]');
    assert.equal(pill?.textContent, "Label reading isn’t set up");
    const shutter = container.querySelector('[data-slot="shutter"]');
    assert.equal(shutter?.hasAttribute("aria-disabled"), false);
  });
});
