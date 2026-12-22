/**
 * The torch hint: on a camera with a light, a dark picture pulses the Light
 * control and says "Too dark — try the light"; the meter is asked to run
 * only while the light could help. The light meter and scanner are stood
 * in (`useLightMeter.test.tsx` covers the meter itself).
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

let torchSupported = true;
let torchEnabled = false;
let dark = true;
let meterActive: boolean[] = [];
mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => false,
  useBarcodeScanner: () => ({
    videoRef: { current: null },
    isSupported: false,
    failure: null,
    startScanning: async () => {},
    stopScanning: () => {},
    toggleTorch: () => {},
    torchSupported,
    torchEnabled,
    captureFrame: () => null,
    sampleFrame: () => null,
  }),
}));
mock.module("@/hooks/useLightMeter", () => ({
  useLightMeter: ({ active }: { active: boolean }) => {
    meterActive.push(active);
    return active && dark;
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const mount = async () => {
  meterActive = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<CaptureCamera onCapture={() => {}} />);
  });
  await act(async () => {
    container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
  });
};
const light = () =>
  [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Light"),
  );
const hint = () =>
  [...container.querySelectorAll('[role="status"]')].find((node) =>
    node.textContent?.includes("Too dark"),
  );

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  torchSupported = true;
  torchEnabled = false;
  dark = true;
  if (root === null) return;
  const mounted = root;
  await act(async () => mounted.unmount());
  root = null;
  container.remove();
});

describe("torch hint", () => {
  test("a dark picture pulses the light and says so", async () => {
    await mount();
    assert.equal(meterActive.at(-1), true);
    assert.ok(hint());
    assert.match(light()?.className ?? "", /animate-pulse/);
  });

  test("a lit picture shows nothing", async () => {
    dark = false;
    await mount();
    assert.equal(hint(), undefined);
    assert.doesNotMatch(light()?.className ?? "", /animate-pulse/);
  });

  test("no torch: the meter does not run and nothing is said", async () => {
    torchSupported = false;
    await mount();
    assert.ok(meterActive.every((active) => !active));
    assert.equal(hint(), undefined);
  });

  test("the light already on: the meter rests", async () => {
    torchEnabled = true;
    await mount();
    assert.ok(meterActive.every((active) => !active));
    assert.equal(hint(), undefined);
  });
});
