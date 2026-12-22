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
let readerFailed = false;
const PHOTO = "data:image/jpeg;base64,AAAA";
mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => readerFailed,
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
      captureFrame: () => PHOTO,
      sampleFrame: () => null,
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
  onCapture?: (image: string) => void;
  overlay?: string;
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
  readerFailed = false;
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

describe("a barcode reader that could not be loaded (H-83)", () => {
  const live = async () => {
    await act(async () => {
      container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
    });
  };
  const said = () =>
    container.querySelector('[data-slot="no-reader"]')?.textContent;

  test("says so, and the label can still be photographed", async () => {
    readerFailed = true;
    const taken: string[] = [];
    await mount({ onBarcode: () => {}, onCapture: (i) => taken.push(i) });
    await live();
    assert.match(said() ?? "", /Barcode scanning isn’t working right now/);
    await act(async () => {
      container.querySelector<HTMLElement>('[data-slot="shutter"]')?.click();
    });
    assert.deepEqual(taken, [PHOTO]);
  });

  test("a working reader says nothing", async () => {
    await mount({ onBarcode: () => {} });
    await live();
    assert.equal(said(), undefined);
  });

  test("nothing is said where no barcode is looked for, or one is in hand", async () => {
    readerFailed = true;
    await mount({});
    await live();
    assert.equal(said(), undefined);
    await act(async () =>
      root?.render(
        <CaptureCamera
          onCapture={() => {}}
          onBarcode={() => {}}
          barcode={first}
        />,
      ),
    );
    assert.equal(said(), undefined);
  });

  test("a caller with its own words (Search) is not said twice", async () => {
    readerFailed = true;
    await mount({ onBarcode: () => {}, overlay: "Type the number instead." });
    await live();
    assert.equal(said(), undefined);
  });
});
