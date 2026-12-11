/**
 * F-2 (WALK-A-1): Search's camera sheet is `fixed inset-0 z-50`, but Search
 * renders it inside its sticky `z-20` header, a stacking context, so on a
 * phone the tab bar painted over the shutter and a shutter tap opened /add.
 * The sheet now portals to `<body>`, out of any host's stacking context.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// The live camera is not what this checks: a stub keeps getUserMedia out.
mock.module("@/components/capture/CaptureCamera", () => ({
  CaptureCamera: ({ shutterLabel }: { shutterLabel: string }) => (
    <button type="button" aria-label={shutterLabel} />
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { BarcodeScanner } = await import("./BarcodeScanner");

let host: HTMLElement | undefined;
let root: ReturnType<typeof createRoot> | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
});

describe("BarcodeScanner (F-2)", () => {
  test("the sheet renders on <body>, outside the sticky header that hosts it", () => {
    host = document.createElement("div");
    host.className = "sticky top-0 z-20";
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root?.render(
        <BarcodeScanner
          mode="barcode"
          onModeChange={() => {}}
          photoOffered
          onBarcode={() => {}}
          onPhoto={() => {}}
          onClose={() => {}}
        />,
      ),
    );
    const sheet = document.querySelector("[data-search-scan]");
    assert.ok(sheet, "the sheet rendered");
    assert.equal(sheet.parentElement, document.body);
    assert.equal(host.contains(sheet), false);
    assert.ok(
      document.querySelector('[aria-label="Read the barcode"]'),
      "the shutter is inside the portalled sheet",
    );
  });
});
