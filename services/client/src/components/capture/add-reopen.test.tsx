/**
 * Add, closed and opened again. Next keeps a route it leaves mounted in a
 * hidden `<Activity>` (Cache Components), so without care the next visit to
 * `/add` comes back to the old camera step, barcode and all. A fresh open
 * starts clean; a draft resumed through `?draft=` keeps what it had. The
 * scanner hook is stood in so the test can hand it a code; `<Activity>` stands
 * in for leaving the page and coming back.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Barcode } from "@/constants";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));

window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

/** The reader the visible camera was last given. */
let onDetect: ((barcode: Barcode) => void) | null = null;
mock.module("@/hooks/useBarcodeScanner", () => ({
  useReaderFailed: () => false,
  useBarcodeScanner: (options: { onDetect: (barcode: Barcode) => void }) => {
    onDetect = options.onDetect;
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

// Every operation answers empty: the barcode lookup finds nothing, so the
// code rides along on the camera step.
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ data: {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as typeof fetch;

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { CaptureSurface } = await import("./CaptureSurface");

const code = { text: "5010677850100", type: "EAN_13" } as Barcode;

let client: InstanceType<typeof Client>;
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};

const render = async (
  mode: "visible" | "hidden",
  resumeId: string | undefined = undefined,
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Activity mode={mode}>
          <CaptureSurface type="WINE" resumeId={resumeId} />
        </Activity>
      </Provider>,
    ),
  );
  await flush();
};

/** The picture arrives: the camera shows its chips once the video plays. */
const videoPlays = async () => {
  await act(async () => {
    for (const video of container.querySelectorAll("video")) {
      video.dispatchEvent(new Event("loadeddata"));
    }
  });
};

const chip = () =>
  [...container.querySelectorAll("p, span")]
    .map((el) => el.textContent ?? "")
    .some((text) => text.includes(`Barcode ${code.text}`));

beforeEach(() => {
  client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  onDetect = null;
  window.localStorage.clear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("Add, closed and opened again", () => {
  test("a fresh open does not carry the last visit's barcode", async () => {
    await render("visible");
    await videoPlays();
    assert.ok(onDetect, "the camera is reading");
    await act(async () => onDetect?.(code));
    await flush();
    assert.ok(chip(), "the code read is shown");

    await render("hidden");
    await render("visible");
    await videoPlays();
    assert.equal(chip(), false);
  });
});
