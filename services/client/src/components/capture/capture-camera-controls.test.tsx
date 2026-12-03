/**
 * The capture camera's zoom and tap to focus, through the real scanner hook
 * with a stubbed camera: `getUserMedia` answers a fake stream whose track
 * reports capabilities, and what is asserted is what the camera shows and
 * what it asks of the track (`applyConstraints`).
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
// No native reader: the hook takes the WASM path, which loads nothing until
// the first detect, and nothing is detected here.
(window as { BarcodeDetector?: unknown }).BarcodeDetector = undefined;

// …and the WASM reader is stood in, so nothing is fetched.
mock.module("barcode-detector/ponyfill", () => ({
  prepareZXingModule: () => {},
  BarcodeDetector: class {
    async detect() {
      return [];
    }
  },
}));

let applied: unknown[] = [];
let capabilities: unknown = {};
let devices: Array<{ deviceId: string; kind: string; label: string }> = [];
let asked: MediaStreamConstraints[] = [];
let streamDevice = "w";
const fakeTrack = {
  getCapabilities: () => capabilities,
  getSettings: () => ({ deviceId: streamDevice }),
  applyConstraints: async (constraints: unknown) => {
    applied.push(constraints);
  },
  stop: () => {},
};
const fakeStream = {
  getVideoTracks: () => [fakeTrack],
  getTracks: () => [fakeTrack],
};
Object.defineProperty(navigator, "mediaDevices", {
  configurable: true,
  value: {
    getUserMedia: async (constraints: MediaStreamConstraints) => {
      asked.push(constraints);
      const video = constraints.video as { deviceId?: { exact: string } };
      streamDevice = video.deviceId?.exact ?? "w";
      return fakeStream;
    },
    enumerateDevices: async () => devices,
  },
});

// happy-dom's `srcObject` takes only a real MediaStream; the fake one is
// held as given, and the video plays on request.
Object.defineProperty(HTMLMediaElement.prototype, "srcObject", {
  configurable: true,
  get() {
    return (this as { _src?: unknown })._src ?? null;
  },
  set(value: unknown) {
    (this as { _src?: unknown })._src = value;
  },
});
HTMLMediaElement.prototype.play = () => Promise.resolve();

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureCamera } = await import("./CaptureCamera");

let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Mounts the camera and walks the video through metadata and first frame. */
const mount = async (
  caps: unknown,
  listed: Array<{ deviceId: string; kind: string; label: string }> = [],
) => {
  applied = [];
  asked = [];
  devices = listed;
  capabilities = caps;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<CaptureCamera onCapture={() => {}} />);
  });
  const video = container.querySelector("video");
  assert.ok(video);
  // The hook waits for metadata before it reads the track.
  for (let i = 0; i < 20 && video.onloadedmetadata === null; i++) {
    await act(tick);
  }
  await act(async () => {
    video.onloadedmetadata?.(new Event("loadedmetadata"));
    await tick();
  });
  await act(async () => {
    video.dispatchEvent(new Event("loadeddata"));
    await tick();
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

const zoomChips = () => [
  ...container.querySelectorAll<HTMLButtonElement>(
    "[data-slot=zoom-chips] button",
  ),
];

describe("capture camera zoom and focus", () => {
  test("a camera with zoom starts at 2× and offers 1× / 2×", async () => {
    await mount({ zoom: { min: 1, max: 10, step: 0.1 } });
    assert.deepEqual(applied, [{ advanced: [{ zoom: 2 }] }]);
    const chips = zoomChips();
    assert.deepEqual(
      chips.map((chip) => chip.getAttribute("aria-label")),
      ["Zoom 1×", "Zoom 2×"],
    );
    assert.equal(chips[1]?.getAttribute("aria-pressed"), "true");

    await act(async () => {
      chips[0]?.click();
      await tick();
    });
    assert.deepEqual(applied.at(-1), { advanced: [{ zoom: 1 }] });
    assert.equal(zoomChips()[0]?.getAttribute("aria-pressed"), "true");
  });

  test("a camera without zoom shows no chips and no gesture layer", async () => {
    await mount({ torch: true });
    assert.equal(zoomChips().length, 0);
    assert.equal(
      container.querySelector("[data-slot=viewfinder-gestures]"),
      null,
    );
    assert.deepEqual(applied, []);
  });

  test("iOS WebKit (zoom, no focus control): a tap focuses nothing", async () => {
    await mount({ zoom: { min: 1, max: 10, step: 0.1 } });
    applied = [];
    const layer = container.querySelector("[data-slot=viewfinder-gestures]");
    assert.ok(layer);
    await act(async () => {
      layer.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          clientX: 50,
          clientY: 50,
          bubbles: true,
        }),
      );
      layer.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: 50,
          clientY: 50,
          bubbles: true,
        }),
      );
      await tick();
    });
    assert.deepEqual(applied, []);
    assert.equal(container.querySelector("[data-slot=focus-ring]"), null);
  });

  test("Chrome on Android (single-shot + points): a tap focuses there", async () => {
    await mount({
      focusMode: ["single-shot", "continuous"],
      pointsOfInterest: true,
    });
    const layer = container.querySelector("[data-slot=viewfinder-gestures]");
    assert.ok(layer);
    await act(async () => {
      layer.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          clientX: 0,
          clientY: 0,
          bubbles: true,
        }),
      );
      layer.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: 0,
          clientY: 0,
          bubbles: true,
        }),
      );
      await tick();
    });
    const focus = applied.at(-1) as {
      advanced: Array<{ focusMode: string; pointsOfInterest: unknown[] }>;
    };
    assert.equal(focus.advanced[0]?.focusMode, "single-shot");
    assert.equal(focus.advanced[0]?.pointsOfInterest.length, 1);
    assert.ok(container.querySelector("[data-slot=focus-ring]"));
  });

  test("iPhone: the back lenses are offered, and a pick restarts on it", async () => {
    await mount({ zoom: { min: 1, max: 10, step: 0.1 } }, [
      { deviceId: "u", kind: "videoinput", label: "Back Ultra Wide Camera" },
      { deviceId: "w", kind: "videoinput", label: "Back Camera" },
      { deviceId: "t", kind: "videoinput", label: "Back Telephoto Camera" },
    ]);
    const lensChips = () => [
      ...container.querySelectorAll<HTMLButtonElement>(
        "[data-slot=lens-chips] button",
      ),
    ];
    assert.deepEqual(
      lensChips().map((chip) => chip.getAttribute("aria-label")),
      ["Ultra wide lens", "Wide lens", "Telephoto lens"],
    );
    assert.equal(lensChips()[1]?.getAttribute("aria-pressed"), "true");

    applied = [];
    await act(async () => {
      lensChips()[2]?.click();
      await tick();
    });
    const video = container.querySelector("video");
    assert.ok(video);
    await act(async () => {
      video.onloadedmetadata?.(new Event("loadedmetadata"));
      await tick();
    });
    const last = asked.at(-1)?.video as { deviceId?: unknown };
    assert.deepEqual(last.deviceId, { exact: "t" });
    // A chosen lens starts where it is, not at 2×.
    assert.deepEqual(applied, []);
    assert.equal(lensChips()[2]?.getAttribute("aria-pressed"), "true");
  });
});
