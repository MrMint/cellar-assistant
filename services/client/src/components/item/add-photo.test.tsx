/**
 * The bottle page's "Set a new display image" dialog mounts the live camera
 * again, as `82450ad1:src/components/item/AddPhoto.tsx` did (parity gap #1),
 * with a file input kept beside it, and a capture reaches the upload as a
 * `File` decoded in the browser.
 *
 * A modal renders through a portal, which a static render never mounts, so the
 * open dialog is tested through `AddPhotoBody` (its title and body) and only
 * the closed one through `AddPhotoModal`; `CameraCapture` (react-webcam) is
 * stubbed to a marker that hands its `onCapture` back to the test.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";

let lastOnCapture: ((dataUrl: string) => void) | null = null;
mock.module("../common/CameraCapture", () => ({
  CameraCapture: ({ onCapture }: { onCapture: (dataUrl: string) => void }) => {
    lastOnCapture = onCapture;
    return <div data-testid="camera-capture" />;
  },
}));

const { AddPhotoBody, AddPhotoModal } = await import("./AddPhoto");

const render = (node: ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

describe("AddPhotoModal (restored, live camera)", () => {
  test("the old title over the live viewfinder, with a file input as fallback", () => {
    const html = render(<AddPhotoBody onCapture={async () => {}} />);
    assert.match(html, />Set a new display image</);
    assert.match(html, /data-testid="camera-capture"/);
    assert.match(html, />Choose a photo</);
    assert.match(html, /<input[^>]*type="file"[^>]*accept="image\/\*"/);
    // The viewfinder comes first, as it was the whole of the old dialog.
    assert.ok(
      html.indexOf("camera-capture") < html.indexOf("Choose a photo"),
      "the camera should sit above the file input",
    );
  });

  test("closed: nothing mounted, so the camera stream is not held open", () => {
    lastOnCapture = null;
    const html = render(
      <AddPhotoModal
        open={false}
        onClose={() => {}}
        onCapture={async () => {}}
      />,
    );
    assert.equal(html, "");
    assert.equal(lastOnCapture, null);
  });

  test("a capture is decoded to a JPEG File and handed to the upload", async () => {
    const uploads: File[] = [];
    render(
      <AddPhotoBody
        onCapture={async (file) => {
          uploads.push(file);
        }}
      />,
    );
    const onCapture = lastOnCapture;
    assert.ok(onCapture !== null, "CameraCapture was not given onCapture");
    // "hello" as a base64 JPEG data URL — the shape getScreenshot() returns.
    onCapture("data:image/jpeg;base64,aGVsbG8=");
    await Promise.resolve();
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0]?.type, "image/jpeg");
    assert.equal(await uploads[0]?.text(), "hello");
    assert.match(uploads[0]?.name ?? "", /^display-\d+\.jpg$/);
  });

  test("a capture that is not a data URL is not uploaded", async () => {
    const uploads: File[] = [];
    render(
      <AddPhotoBody
        onCapture={async (file) => {
          uploads.push(file);
        }}
      />,
    );
    lastOnCapture?.("not a data url");
    await Promise.resolve();
    assert.equal(uploads.length, 0);
  });
});

describe("re-buy photo (L02)", () => {
  test("the card: its line, Add photo and Not now", async () => {
    const { RebuyPhotoOffer } = await import("./AddPhoto");
    const calls: string[] = [];
    const html = renderToStaticMarkup(
      <RebuyPhotoOffer
        title="Another Barolo added"
        onAddPhoto={() => calls.push("add")}
        onDismiss={() => calls.push("dismiss")}
      />,
    );
    assert.match(html, /data-slot="rebuy-photo"/);
    assert.match(html, /Another Barolo added/);
    assert.match(html, /label or receipt/);
    // CR-8: it keeps a photo, and promises nothing it does not keep.
    assert.doesNotMatch(html, /price|date/);
    assert.match(html, />Add photo</);
    assert.match(html, />Not now</);
  });
});

describe("Share card facts (ITM-35)", () => {
  test("enum values read as words, never as raw keys", async () => {
    const { shareFacts } = await import("./ItemShare");
    const facts = shareFacts({ variety: "ZINFANDEL" }, "UNITED_STATES");
    assert.equal(facts, "Zinfandel · United States");
    assert.doesNotMatch(facts, /_|[A-Z]{3,}/);
    assert.equal(shareFacts({}, null), "");
    assert.equal(
      shareFacts({ roastLevel: "MEDIUM_DARK" }, null),
      "Medium Dark",
    );
  });
});

describe("Add to cellar sheet words (add-to-cellar.ts)", () => {
  test("the primary names the vintage, else the item's noun; busy reads Adding (ITM-15, ITM-18, D20)", async () => {
    const { addButtonLabel } = await import("./add-to-cellar");
    const label = (
      type: "WINE" | "BEER" | "TEA",
      count: number,
      vintage: string | null,
      busy = false,
    ) => addButtonLabel({ type, count, vintage, busy });
    assert.equal(label("WINE", 1, "2019"), "Add the 2019");
    assert.equal(label("WINE", 3, "2019"), "Add 3 of 2019");
    assert.equal(label("WINE", 1, null), "Add a bottle");
    assert.equal(label("BEER", 1, null), "Add a beer");
    assert.equal(label("BEER", 2, null), "Add 2 beers");
    assert.equal(label("TEA", 1, null), "Add a bag");
    assert.equal(label("WINE", 1, "2019", true), "Adding");
  });

  test("the stepper says the type's noun", async () => {
    const { stepperLabel } = await import("./add-to-cellar");
    assert.equal(stepperLabel("BEER"), "Beers");
    assert.equal(stepperLabel("WINE"), "Bottles");
  });

  test("a vintage is a year or nothing", async () => {
    const { vintageYear } = await import("./add-to-cellar");
    assert.equal(vintageYear("2019-01-01"), "2019");
    assert.equal(vintageYear(2021), "2021");
    assert.equal(vintageYear(null), null);
    assert.equal(vintageYear("NV"), null);
  });

  test("the page's cellar first, then the remembered one, then the first (ITM-14, ITM-19)", async () => {
    const { initialCellarId } = await import("./add-to-cellar");
    const cellars = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.equal(initialCellarId("c", { cellarId: "b" }, cellars), "c");
    assert.equal(initialCellarId(null, { cellarId: "b" }, cellars), "b");
    // A page cellar you cannot add to is not the answer.
    assert.equal(initialCellarId("zzz", { cellarId: "b" }, cellars), "b");
    assert.equal(initialCellarId(undefined, {}, cellars), "a");
    assert.equal(initialCellarId("a", {}, []), null);
  });

  test("the toast counts in the item's noun", async () => {
    const { addedMessage } = await import("./add-to-cellar");
    assert.equal(addedMessage(1, "Home"), "Added to Home");
    assert.equal(addedMessage(2, "Home", "BEER"), "Added 2 beers to Home");
  });
});
