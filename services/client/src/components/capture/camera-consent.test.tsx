/**
 * The camera's first ask (`lib/camera/camera-permission.ts`): never granted
 * here, the app explains and waits for a tap before `getUserMedia`; already
 * granted, or seen working before, it starts straight away. The scanner is
 * stood in; `navigator.permissions` is faked per test.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { CAMERA_SEEN_KEY } from "@/lib/camera/camera-permission";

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

let starts = 0;
mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => false,
  useBarcodeScanner: () => ({
    videoRef: { current: null },
    isSupported: true,
    failure: null,
    startScanning: async () => {
      starts += 1;
    },
    stopScanning: () => {},
    toggleTorch: () => {},
    torchSupported: false,
    torchEnabled: false,
    captureFrame: () => null,
    sampleFrame: () => null,
  }),
}));

const setPermission = (state: string | null) => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: state === null ? undefined : { query: async () => ({ state }) },
  });
};

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const mount = async () => {
  starts = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<CaptureCamera onCapture={() => {}} />);
  });
  // The permission query settles.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const explain = () => container.querySelector('[data-slot="camera-explain"]');
const turnOn = () =>
  [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Allow camera",
  );

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  localStorage.clear();
  if (root === null) return;
  const mounted = root;
  await act(async () => mounted.unmount());
  root = null;
  container.remove();
});

describe("camera consent", () => {
  test("first time (prompt): explain, and ask only after the tap", async () => {
    setPermission("prompt");
    await mount();
    assert.ok(explain());
    assert.equal(starts, 0);
    await act(async () => turnOn()?.click());
    assert.equal(explain(), null);
    assert.equal(starts, 1);
  });

  test("no Permissions API and never seen: explain", async () => {
    setPermission(null);
    await mount();
    assert.ok(explain());
    assert.equal(starts, 0);
  });

  test("granted: straight to the camera", async () => {
    setPermission("granted");
    await mount();
    assert.equal(explain(), null);
    assert.equal(starts, 1);
  });

  test("seen working here before: straight to the camera even on prompt", async () => {
    setPermission("prompt");
    localStorage.setItem(CAMERA_SEEN_KEY, "1");
    await mount();
    assert.equal(explain(), null);
    assert.equal(starts, 1);
  });

  test("a picture arriving remembers the camera", async () => {
    setPermission("granted");
    await mount();
    await act(async () => {
      container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
    });
    assert.equal(localStorage.getItem(CAMERA_SEEN_KEY), "1");
  });
});
