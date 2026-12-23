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
  useReaderFailed: () => false,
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
const { CaptureStrip } = await import("../which-one/CaptureStrip");
const { PhotosSheet } = await import("../which-one/PhotosSheet");
const { NoCameraProvider } = await import("./no-camera");
const { DoneButton } = await import("./DoneButton");
const { CameraHelpSteps } =
  await import("@/components/app/overlays/PermissionRequest");
type StripEntry = import("../which-one/strip").StripEntry;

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

  test("H5-114: Add photo's blocked frame reads From photos in its own words", async () => {
    setPermission("granted");
    failure = { name: "NotAllowedError" };
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        library={false}
        libraryWords={{
          word: "From photos",
          body: "Choose one from your photos.",
        }}
      />,
    );
    assert.match(text(), /Camera is off/);
    assert.match(text(), /Choose one from your photos\./);
    assert.ok(button("From photos"));
    assert.equal(button("Use a photo"), undefined);
    assert.ok(button("How to turn it on"));
  });

  test("F-202: Add photo's denied frame has no shutter and Bottles' steps", async () => {
    setPermission("granted");
    failure = { name: "NotAllowedError" };
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        library={false}
        libraryWords={{
          word: "From photos",
          body: "Choose one from your photos.",
        }}
      />,
    );
    assert.equal(document.querySelector('[data-slot="shutter"]'), null);
    await act(async () => button("How to turn it on")?.click());
    const sheet = document.querySelector('[data-slot="camera-help-steps"]');
    assert.deepEqual(
      [...(sheet?.querySelectorAll("li") ?? [])].map((li) =>
        li.textContent?.replace(/^\d/, ""),
      ),
      ["Open Settings on this phone", "Apps › Safari › Camera", "Choose Allow"],
    );
  });

  test("a scan camera's blocked frame keeps the dimmed shutter", async () => {
    setPermission("granted");
    failure = { name: "NotAllowedError" };
    await mount(<CaptureCamera onCapture={() => {}} />);
    const shutter = document.querySelector('[data-slot="shutter"]');
    assert.ok(shutter);
    assert.equal(shutter?.getAttribute("aria-disabled"), "true");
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

  test("VG-11: Add photo asks to take a photo of the drink, not to read labels", async () => {
    setPermission("prompt");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        libraryWords={{ label: "Choose a photo" }}
      />,
    );
    assert.match(text(), /Take a photo of the drink/);
    assert.doesNotMatch(text(), /Read labels|scan/);
  });

  test("VF-10: once no camera was found, the next camera says so too, and no words offer to shoot", async () => {
    setPermission("prompt");
    failure = { name: "NotFoundError" };
    const failed: StripEntry = { id: "f", status: "failed" };
    let retaken = 0;
    const page = (key: string, entry?: StripEntry) => (
      <NoCameraProvider>
        <CaptureCamera key={key} onCapture={() => {}} />
        {entry !== undefined && (
          <>
            <CaptureStrip
              entries={[entry]}
              onOpenPhotos={() => {}}
              onAct={() => {}}
            />
            <PhotosSheet
              open
              onOpenChange={() => {}}
              entries={[entry]}
              onFinish={() => {}}
              onRetake={() => (retaken += 1)}
              onUndo={() => {}}
              onDone={() => {}}
            />
          </>
        )}
      </NoCameraProvider>
    );
    await mount(page("first"));
    await act(async () => button("Allow camera")?.click());
    assert.match(text(), /No camera here/);
    failure = null;
    await act(async () => root?.render(page("second", failed)));
    assert.match(text(), /No camera here/);
    assert.equal(button("Allow camera"), undefined);
    assert.match(text(), /Choose another photo or type it/);
    assert.doesNotMatch(document.body.textContent ?? "", /Shoot it again/);
    let picked = 0;
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(input);
    input.click = () => {
      picked += 1;
    };
    const again = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Choose another photo",
    );
    await act(async () => again?.click());
    assert.deepEqual([picked, retaken], [1, 1]);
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

describe("a footer under a frame with no picture (F-14)", () => {
  test("the frame gives up height so the shoot row stays on screen", async () => {
    setPermission("prompt");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        onNotNow={() => {}}
        footer={<p>One photo on the strip</p>}
      />,
    );
    const frame = container.querySelector<HTMLElement>(
      '[data-slot="viewfinder"]',
    );
    assert.ok(frame?.className.includes("max-h-[52dvh]"));
    assert.ok(!frame?.className.includes("max-h-[64dvh]"));
    assert.match(text(), /One photo on the strip/);
  });

  test("with no footer the frame keeps its full height", async () => {
    setPermission("prompt");
    await mount(<CaptureCamera onCapture={() => {}} onNotNow={() => {}} />);
    const frame = container.querySelector<HTMLElement>(
      '[data-slot="viewfinder"]',
    );
    assert.ok(frame?.className.includes("max-h-[64dvh]"));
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

  test("H-190: at large text the shoot row is two rows, so Done is not cut", async () => {
    setPermission("granted");
    await mount(<CaptureCamera onCapture={() => {}} />);
    const row = container.querySelector('[data-slot="shoot-row"]');
    assert.match(row?.className ?? "", /@max-\[20rem\]\/shoot:grid-cols-3/);
    assert.match(row?.parentElement?.className ?? "", /@container\/shoot/);
    const [, , shutter, empty] = [...(row?.children ?? [])];
    assert.match(shutter?.className ?? "", /@max-\[20rem\]\/shoot:col-start-2/);
    assert.match(empty?.className ?? "", /@max-\[20rem\]\/shoot:hidden/);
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

describe("camera chrome per the board (FI1-3, W1-16, FI1-20)", () => {
  const live = async () => {
    await act(async () => {
      container.querySelector("video")?.dispatchEvent(new Event("loadeddata"));
    });
  };

  test("the reader looks without a pill; no background pill over the camera", async () => {
    setPermission("granted");
    await mount(<CaptureCamera onCapture={() => {}} onBarcode={() => {}} />);
    await live();
    assert.doesNotMatch(text(), /Looking for a barcode/);
    assert.doesNotMatch(text(), /ready|reading/);
  });

  test("a code read still says so", async () => {
    setPermission("granted");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        onBarcode={() => {}}
        barcode={{ text: "0123", format: "EAN_13" } as never}
      />,
    );
    await live();
    assert.match(text(), /Barcode 0123/);
  });

  test("Label reading isn't set up wears the struck sparkle", async () => {
    setPermission("granted");
    await mount(
      <CaptureCamera
        onCapture={() => {}}
        readingOff="Label reading isn’t set up"
      />,
    );
    await live();
    const pill = container.querySelector('[data-slot="reading-off-pill"]');
    assert.ok(pill?.querySelector("svg.lucide-reading-off"));
  });
});

describe("the strip's foot and marks (FI1-4)", () => {
  const entry = (id: string, status: StripEntry["status"]): StripEntry =>
    ({ id, status, photo: "data:image/jpeg;base64,AA==" }) as StripEntry;
  const strip = (entries: StripEntry[], onOpenPhotos = () => {}) => (
    <CaptureStrip
      entries={entries}
      onOpenPhotos={onOpenPhotos}
      onFinish={() => {}}
      onAddNew={() => {}}
      onUndo={() => {}}
    />
  );
  const rail = () => container.querySelector('[data-slot="strip-rail"]');

  test("one photo: no rail and no sum; its line opens the photos", async () => {
    let opened = 0;
    await mount(strip([entry("a", "added")], () => (opened += 1)));
    assert.equal(container.querySelector('[data-slot="strip-sum"]'), null);
    assert.equal(rail(), null);
    const line = container.querySelector<HTMLElement>('[role="status"] button');
    await act(async () => line?.click());
    assert.equal(opened, 1);
  });

  test("more photos: the sum and the chevron", async () => {
    await mount(strip([entry("a", "added"), entry("b", "which")]));
    assert.match(rail()?.textContent ?? "", /1 to finish/);
    assert.ok(rail()?.querySelector("svg.lucide-chevron-up"));
  });

  test("add-new leads with +; each thumb is marked by its state", async () => {
    await mount(
      strip([
        entry("f", "failed"),
        entry("r", "reading"),
        entry("w", "which"),
        entry("n", "new"),
      ]),
    );
    const lead = container.querySelector('[role="status"] button svg');
    assert.ok(lead?.classList.contains("lucide-plus"), "add-new's lead is +");
    const mark = (status: string) =>
      container
        .querySelector(`[data-slot="strip-thumb"][data-status="${status}"] svg`)
        ?.getAttribute("class") ?? "";
    assert.match(mark("new"), /lucide-plus/);
    assert.match(
      mark("which"),
      /lucide-circle-question-mark|lucide-circle-help/,
    );
    assert.match(mark("failed"), /lucide-bang/);
    assert.match(mark("reading"), /lucide-sparkles/);
  });
});

describe("one photo-denied steps list (H5-17, H5-191)", () => {
  test("the photo request's steps are Add photo's, in the Bottles board's words", async () => {
    await mount(<CameraHelpSteps onDone={() => {}} />);
    const steps = [
      ...container.querySelectorAll('[data-slot="camera-help-steps"] li'),
    ].map((li) => li.textContent?.replace(/^\d/, "").trim());
    assert.deepEqual(steps, [
      "Open Settings on this phone",
      "Apps › Safari › Camera",
      "Choose Allow",
    ]);
  });
});

describe("Done is the board's text button (FI1-4)", () => {
  test("a plain word with an outline, no glyph", async () => {
    let done = 0;
    await mount(<DoneButton onClick={() => (done += 1)} />);
    const el = container.querySelector<HTMLButtonElement>(
      '[data-slot="capture-done"]',
    );
    assert.equal(el?.textContent, "Done");
    assert.equal(el?.querySelector("svg"), null);
    assert.match(el?.className ?? "", /border-edge-2/);
    await act(async () => el?.click());
    assert.equal(done, 1);
  });
});

describe("the viewfinder fills the screen (FI1-3 d)", () => {
  test("on a page, the picture runs to the modes; in a sheet it keeps 3:4", async () => {
    setPermission("granted");
    await mount(
      <div>
        <CaptureHeader title="Add to Home Cellar" />
        <div>
          <CaptureCamera onCapture={() => {}} />
        </div>
      </div>,
    );
    const page = container.querySelector<HTMLElement>(
      '[data-slot="viewfinder"]',
    );
    assert.ok(page?.hasAttribute("data-fill"));
    assert.doesNotMatch(page?.className ?? "", /aspect-\[3\/4\]/);
    await act(async () => root?.unmount());
    root = null;
    await mount(<CaptureCamera onCapture={() => {}} />);
    const sheet = container.querySelector<HTMLElement>(
      '[data-slot="viewfinder"]',
    );
    assert.equal(sheet?.hasAttribute("data-fill"), false);
    assert.match(sheet?.className ?? "", /aspect-\[3\/4\]/);
  });
});
