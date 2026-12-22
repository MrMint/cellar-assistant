/**
 * Auto-shutter, off by default: with the setting on and a barcode in hand,
 * a steady, sharp picture is photographed by itself, once per code. The
 * scanner is stood in; its samples are a still, synthetic label. Real
 * timers: the shot needs four samples at 200 ms.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Barcode } from "@/constants";
import type { FramePixels } from "@/lib/camera/frame-quality";
import { CAPTURE_PREFS_KEY } from "@/lib/capture/capture-prefs";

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

const still: FramePixels = (() => {
  const width = 64;
  const height = 48;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < data.length; p += 4) {
    const x = (p / 4) % width;
    const v = x % 6 < 2 ? 40 : 170;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  return { data, width, height };
})();

mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => false,
  useBarcodeScanner: () => ({
    videoRef: { current: null },
    isSupported: false,
    failure: null,
    startScanning: async () => {},
    stopScanning: () => {},
    toggleTorch: () => {},
    torchSupported: false,
    torchEnabled: false,
    captureFrame: () => "data:image/jpeg;base64,AAAA",
    sampleFrame: () => still,
  }),
}));
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

const code = { text: "0123456789012", type: "EAN_13" } as Barcode;
let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;
let sent = 0;

const mount = async (barcode?: Barcode) => {
  sent = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <CaptureCamera
        onCapture={() => {
          sent += 1;
        }}
        onBarcode={() => {}}
        barcode={barcode}
      />,
    );
  });
  await act(async () => {
    container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
  });
};
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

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

describe("auto-shutter", () => {
  test("off by default: a barcode and a still picture take nothing", async () => {
    await mount(code);
    await wait(1200);
    assert.equal(sent, 0);
  });

  test("on, with a code in hand: one photo, once", async () => {
    localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ autoShutter: true }),
    );
    await mount(code);
    await wait(1200);
    assert.equal(sent, 1);
  });

  test("on, with no code yet: nothing", async () => {
    localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ autoShutter: true }),
    );
    await mount();
    await wait(1200);
    assert.equal(sent, 0);
  });
});
