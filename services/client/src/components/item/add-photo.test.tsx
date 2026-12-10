/**
 * Add photo is the full-screen camera (Cellars-Bottles `photo`, FI2-1), made
 * of the capture camera's parts: a title bar of Close, the title and the
 * library, then `CaptureCamera` with the audience pill over the picture.
 * There is one library control (ITM-22), and the re-buy card is gone
 * (H5-43: nothing rendered it).
 *
 * `CaptureCamera` is stubbed to a marker that hands its props back to the
 * test; the open camera is reached through `AddPhotoCamera`, since the
 * dialog renders through a portal a static render never mounts.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";

type CameraProps = {
  onCapture: (dataUrl: string) => void;
  library?: boolean;
  overlay?: ReactNode;
  footer?: ReactNode;
};
let lastCamera: CameraProps | null = null;
mock.module("@/components/capture/CaptureCamera", () => ({
  CaptureCamera: (props: CameraProps) => {
    lastCamera = props;
    return (
      <div data-testid="capture-camera">
        {props.overlay}
        {props.footer}
      </div>
    );
  },
}));

const AddPhoto = await import("./AddPhoto");
const { AddPhotoCamera, AddPhotoModal } = AddPhoto;

const render = (node: ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

describe("Add photo (FI2-1: the full-screen camera)", () => {
  test("Close, the title and the library over the capture camera", () => {
    const html = render(
      <AddPhotoCamera
        title="Photo of this bottle"
        audience="you"
        onClose={() => {}}
        onCapture={async () => {}}
      />,
    );
    assert.match(html, /data-slot="add-photo-camera"/);
    assert.match(html, /aria-label="Close the camera"/);
    assert.match(html, />Photo of this bottle</);
    assert.match(html, /aria-label="Choose from your photos"/);
    assert.match(html, /<input[^>]*type="file"[^>]*accept="image\/\*"/);
    assert.match(html, /data-testid="capture-camera"/);
    // The capture camera's own Photos slot is off: one library control.
    assert.equal(lastCamera?.library, false);
    // ITM-22: no second "Choose a photo" under the picture.
    assert.doesNotMatch(html, /Choose a photo/);
    assert.match(html, />Only you see it</);
  });

  test("the display photo says everyone sees it", () => {
    const html = render(
      <AddPhotoCamera
        title="Display photo"
        audience="everyone"
        onClose={() => {}}
        onCapture={async () => {}}
      />,
    );
    assert.match(html, />Everyone sees it</);
    assert.doesNotMatch(html, /Only you see it/);
  });

  test("closed: nothing mounted, so the camera stream is not held open", () => {
    lastCamera = null;
    const html = render(
      <AddPhotoModal
        open={false}
        onClose={() => {}}
        onCapture={async () => {}}
      />,
    );
    assert.equal(html, "");
    assert.equal(lastCamera, null);
  });

  test("a shot is decoded to a JPEG File and handed to the save", async () => {
    const uploads: File[] = [];
    render(
      <AddPhotoCamera
        title="Photo"
        audience="you"
        onClose={() => {}}
        onCapture={async (file) => {
          uploads.push(file);
        }}
      />,
    );
    const camera = lastCamera;
    assert.ok(camera !== null, "CaptureCamera was not rendered");
    camera.onCapture("data:image/jpeg;base64,aGVsbG8=");
    await Promise.resolve();
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0]?.type, "image/jpeg");
    assert.equal(await uploads[0]?.text(), "hello");
    assert.match(uploads[0]?.name ?? "", /^photo-\d+\.jpg$/);
  });

  test("a shot that is not a data URL is not saved", async () => {
    const uploads: File[] = [];
    render(
      <AddPhotoCamera
        title="Photo"
        audience="you"
        onClose={() => {}}
        onCapture={async (file) => {
          uploads.push(file);
        }}
      />,
    );
    lastCamera?.onCapture("not a data url");
    await Promise.resolve();
    assert.equal(uploads.length, 0);
  });

  test("the dead re-buy card is gone (H5-43)", () => {
    assert.equal("RebuyPhotoOffer" in AddPhoto, false);
    assert.equal("REBUY_PHOTO_BODY" in AddPhoto, false);
    assert.equal("AddPhotoBody" in AddPhoto, false);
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

  test("the page's cellar first, then your home cellar, then the first (ITM-14, FR-27, F-205)", async () => {
    const { initialCellarId } = await import("./add-to-cellar");
    const cellars = [{ id: "a" }, { id: "b", home: true }, { id: "c" }];
    assert.equal(initialCellarId("c", cellars), "c");
    // Never the cellar used last: home, as Home's where block names it.
    assert.equal(initialCellarId(null, cellars), "b");
    // A page cellar you cannot add to is not the answer.
    assert.equal(initialCellarId("zzz", cellars), "b");
    assert.equal(initialCellarId(undefined, [{ id: "a" }, { id: "c" }]), "a");
    assert.equal(initialCellarId("a", []), null);
  });

  test("the toast counts in the item's noun", async () => {
    const { addedMessage } = await import("./add-to-cellar");
    assert.equal(addedMessage(1, "Home"), "Added to Home");
    assert.equal(addedMessage(2, "Home", "BEER"), "Added 2 beers to Home");
  });
});
