/**
 * The capture camera's barcode reader (X05): it keeps reading after a code
 * is in hand, so a different code can replace it, and it passes over the
 * code it already has rather than reporting it again every frame. The
 * scanner hook is stood in (it needs a camera); what is asserted is what the
 * camera asks of it, and what reaches `onBarcode`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Barcode } from "@/constants";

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

type ScannerOptions = {
  onDetect: (barcode: Barcode) => void;
  detect?: boolean;
  ignore?: string;
};
let options: ScannerOptions | null = null;
mock.module("@/hooks/useBarcodeScanner", () => ({
  useBarcodeScanner: (given: ScannerOptions) => {
    options = given;
    return {
      videoRef: { current: null },
      isSupported: false,
      failure: null,
      startScanning: async () => {},
      stopScanning: () => {},
      toggleTorch: () => {},
      torchSupported: false,
      torchEnabled: false,
      captureFrame: () => null,
    };
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

const first = { text: "0123456789012", type: "EAN_13" } as Barcode;
const second = { text: "0987654321098", type: "EAN_13" } as Barcode;

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const mount = async (props: {
  barcode?: Barcode;
  onBarcode?: (barcode: Barcode) => void;
}) => {
  options = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<CaptureCamera onCapture={() => {}} {...props} />);
  });
};

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  if (root === null) return;
  const mounted = root;
  await act(async () => mounted.unmount());
  root = null;
  container.remove();
});

describe("capture camera barcode reader (X05)", () => {
  test("with no code in hand it reads, and reports what it reads", async () => {
    const read: string[] = [];
    await mount({ onBarcode: (code) => read.push(code.text) });
    assert.equal(options?.detect, true);
    assert.equal(options?.ignore, undefined);
    options?.onDetect(first);
    assert.deepEqual(read, [first.text]);
  });

  test("with a code in hand it keeps reading, past that code", async () => {
    const read: string[] = [];
    await mount({ barcode: first, onBarcode: (code) => read.push(code.text) });
    assert.equal(options?.detect, true);
    assert.equal(options?.ignore, first.text);
    options?.onDetect({ ...first });
    options?.onDetect(second);
    assert.deepEqual(read, [second.text]);
  });

  test("without onBarcode (the back-label retake) nothing is read", async () => {
    await mount({ barcode: first });
    assert.equal(options?.detect, false);
  });
});
