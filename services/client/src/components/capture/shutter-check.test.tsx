/**
 * The quality look at the shutter: a fine shot goes straight to the read; a
 * dark, glaring or blurred one is held with a hint, and the person retakes
 * or sends it anyway — never blocked. The scanner hook is stood in (it needs
 * a camera); the frame it samples is synthetic.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { FramePixels } from "@/lib/camera/frame-quality";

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

/** A 64×48 grey frame drawn by `lumaAt`. */
const frame = (lumaAt: (x: number, y: number) => number): FramePixels => {
  const width = 64;
  const height = 48;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      const v = lumaAt(x, y);
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  return { data, width, height };
};
const SHARP = frame((x) => (x % 6 < 2 ? 40 : 170));
const DARK = frame((x) => (x % 6 < 2 ? 5 : 30));
const FLAT = frame(() => 128);

let sample: FramePixels | null = SHARP;
let torch = false;
mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => false,
  useBarcodeScanner: () => ({
    videoRef: { current: null },
    isSupported: false,
    failure: null,
    startScanning: async () => {},
    stopScanning: () => {},
    toggleTorch: () => {},
    torchSupported: torch,
    torchEnabled: false,
    captureFrame: () => "data:image/jpeg;base64,AAAA",
    sampleFrame: () => sample,
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;
let sent: string[] = [];

const mount = async (props: { subject?: "bottle" | "page" } = {}) => {
  sent = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <CaptureCamera onCapture={(image) => sent.push(image)} {...props} />,
    );
  });
  // The picture has arrived: the shutter is live.
  await act(async () => {
    container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
  });
};

const click = async (element: Element | null | undefined) => {
  assert.ok(element, "element to click");
  await act(async () => {
    (element as HTMLElement).click();
  });
};
const shutter = () => container.querySelector('[data-slot="shutter"]');
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
const hint = () =>
  container.querySelector('[data-slot="shutter-check"] [role="alert"] p')
    ?.textContent;

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  sample = SHARP;
  torch = false;
  if (root === null) return;
  const mounted = root;
  await act(async () => mounted.unmount());
  root = null;
  container.remove();
});

describe("shutter quality check", () => {
  test("a sharp, lit shot goes straight to the read", async () => {
    await mount();
    await click(shutter());
    assert.equal(sent.length, 1);
    assert.equal(hint(), undefined);
  });

  test("a dark shot is held with a hint; Send anyway sends it", async () => {
    sample = DARK;
    await mount();
    await click(shutter());
    assert.equal(sent.length, 0);
    assert.equal(hint(), "Too dark — find more light");
    await click(button("Send anyway"));
    assert.equal(sent.length, 1);
    assert.equal(hint(), undefined);
  });

  test("a dark shot with a torch says to try the light", async () => {
    sample = DARK;
    torch = true;
    await mount();
    await click(shutter());
    assert.equal(hint(), "Too dark — try the light");
  });

  test("a blurred shot says hold steady; Retake drops it", async () => {
    sample = FLAT;
    await mount();
    await click(shutter());
    assert.equal(hint(), "Hold steady");
    await click(button("Retake"));
    assert.equal(sent.length, 0);
    assert.equal(hint(), undefined);
  });

  test("glare on a page names the page", async () => {
    sample = frame((x) => (x < 32 ? 255 : x % 6 < 2 ? 40 : 170));
    await mount({ subject: "page" });
    await click(shutter());
    assert.equal(hint(), "Glare — tilt the page");
  });

  test("no sample (no frame yet) sends rather than holding", async () => {
    sample = null;
    await mount();
    await click(shutter());
    assert.equal(sent.length, 1);
  });
});
