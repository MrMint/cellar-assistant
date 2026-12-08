/**
 * W2-4 (F-100): the item page's hero hands `fallback={null}`, so a photo
 * that failed to load left a blank 240 px button that opened the camera on
 * a tap. A failed load now draws the no-photo plate, the type's glyph over
 * "Add photo", the same as a bottle with none.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("urql", () => ({
  useClient: () => ({}),
  useMutation: () => [{ fetching: false }, async () => ({ data: undefined })],
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
mock.module("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
  }: {
    src: string;
    alt: string;
    onError?: () => void;
  }) => (
    // biome-ignore lint/performance/noImgElement: a stand-in for next/image.
    <img src={src} alt={alt} onError={onError} data-testid="photo" />
  ),
}));
mock.module("./AddPhoto", () => ({ AddPhotoModal: () => null }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemImageWithCaptureClient } = await import(
  "./ItemImageWithCaptureClient"
);

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const hero = (
  <ItemImageWithCaptureClient
    url="https://files.test/i.jpg"
    fallback={null}
    itemId="i1"
    itemType="WINE"
    cellarId="c1"
    cellarItemId="b1"
  />
);

describe("a failed hero photo (W2-4)", () => {
  test("loaded: the photo and its Update photo chip, no plate", async () => {
    await act(async () => root.render(hero));
    assert.ok(host.querySelector('[data-testid="photo"]') !== null);
    assert.ok(host.querySelector('[data-slot="update-photo"]') !== null);
    assert.equal(host.querySelector('[data-slot="add-photo-plate"]'), null);
  });

  test("failed: the no-photo plate with Add photo, never a blank tile", async () => {
    await act(async () => root.render(hero));
    const photo = host.querySelector('[data-testid="photo"]');
    assert.ok(photo !== null);
    await act(async () => {
      photo.dispatchEvent(new Event("error"));
    });
    assert.equal(host.querySelector('[data-testid="photo"]'), null);
    const plate = host.querySelector('[data-slot="add-photo-plate"]');
    assert.ok(plate !== null, "a failed photo left the tile blank");
    assert.equal(plate.textContent, "Add photo");
    assert.ok(plate.querySelector("svg") !== null, "the type's glyph");
    // The tap the words promise: the plate is the Add a photo button.
    assert.ok(plate.closest('button[aria-label="Add a photo"]') !== null);
  });

  test("a caller's own fallback still wins", async () => {
    await act(async () =>
      root.render(
        <ItemImageWithCaptureClient
          url={null}
          fallback={<span data-testid="own" />}
          itemId="i1"
          itemType="BEER"
          cellarId="c1"
          cellarItemId="b1"
        />,
      ),
    );
    assert.ok(host.querySelector('[data-testid="own"]') !== null);
    assert.equal(host.querySelector('[data-slot="add-photo-plate"]'), null);
  });
});
