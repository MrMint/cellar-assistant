import type { Page } from "@playwright/test";
import {
  type CameraMode,
  cameraCalls,
  expect,
  stubCamera,
  test,
} from "../../fixtures/mobile.ts";

/**
 * N20 · N04 — the camera never dead-ends (observation 25, items-6).
 *
 * Adding a first bottle starts at the camera, and today three ordinary phone
 * situations leave a spinner on screen forever with a shutter that does
 * nothing: a camera that cannot meet `CameraCapture`'s `min: 1080`, a refused
 * permission, and iOS standalone's `getUserMedia` that never settles. N04's
 * fix is `ideal`-only constraints, an error state, a 5 s timeout state, and a
 * Library button beside the shutter.
 *
 * `getUserMedia` is replaced per test (`stubCamera`), so each situation is
 * exact and repeatable; nothing here uploads, so nothing is created.
 *
 * The Library control is found by its accessible name (/library/i, the
 * roadmap's word) and proved by what it does — opening a file chooser — not by
 * how it is built.
 */

/**
 * Open the add flow's camera, and prove it asked for the camera itself.
 *
 * Since X05 there is one camera and no step before it: `/add/wines` opens on
 * the live viewfinder that reads a barcode while it frames the label. The
 * app asks in its own words first (`useCameraConsent`), and the request that
 * follows "Allow camera" *is* the label camera asking.
 */
async function openLabelCamera(page: Page): Promise<void> {
  await page.goto("/add/wines");
  await expect(
    page.getByRole("button", { name: "Type it" }),
    "the add flow did not open on its camera",
  ).toBeVisible();
  // The first camera on a device is asked for in the app's own words before
  // the browser asks (`useCameraConsent`); no stream starts until then.
  await page.getByRole("button", { name: "Allow camera" }).tap();
  await expect
    .poll(() => cameraCalls(page), {
      message: "the label camera never asked for the camera",
    })
    .toBeGreaterThan(0);
}

/** As soon as a quick person taps what has just appeared. */
const QUICK_TAP_MS = 350;

const library = (page: Page) =>
  page
    .getByRole("button", {
      name: /choose a photo|use a photo|choose from your photos|library/i,
    })
    .first();

async function expectLibraryFallback(page: Page, timeout: number) {
  await expect(
    library(page),
    "no Library button: with no camera the user has no way to add a photo",
  ).toBeVisible({ timeout });
  await expect(
    page.getByRole("progressbar"),
    "the camera spinner is still up next to the fallback",
  ).toHaveCount(0);
  // "Use a photo" may stand where "Allow camera" was tapped a moment ago, and
  // the second half of a double tap there opens nothing. A person reads the
  // word first: this is the quick end of that, not a wait for the app (R-561).
  await page.waitForTimeout(QUICK_TAP_MS);
  const chooser = page.waitForEvent("filechooser", { timeout: 5_000 });
  await library(page).tap();
  const picked = await chooser;
  expect(picked.isMultiple(), "Library should pick one photo").toBe(false);
}

const modes: Array<{ mode: CameraMode; title: string; within: number }> = [
  {
    mode: "denied",
    title: "a refused camera permission offers the Library instead",
    within: 5_000,
  },
  {
    // N04's timeout is 5 s; the budget allows for it plus a render.
    mode: "hangs",
    title:
      "a camera that never answers falls back to the Library after its timeout",
    within: 10_000,
  },
];

for (const { mode, title, within } of modes) {
  test(title, async ({ page, context, noise }) => {
    await stubCamera(context, mode);
    await openLabelCamera(page);
    await expectLibraryFallback(page, within);
    expect(noise.pageErrors).toEqual([]);
  });
}

test("a 640x480 camera still gives a live viewfinder (observation 25)", async ({
  page,
  context,
  noise,
}) => {
  await stubCamera(context, "vga");
  await openLabelCamera(page);

  const video = page.locator("video").first();
  await expect(
    video,
    "no viewfinder: the camera request was probably over-constrained " +
      "(min/exact sizes a 640x480 camera cannot meet) — N04: ideal-only",
  ).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), {
      message:
        "the viewfinder never received a frame: a 640x480 camera was refused " +
        "by the size constraints — N04: ideal-only",
      timeout: 10_000,
    })
    .toBeGreaterThanOrEqual(2);
  await expect(page.getByRole("button", { name: "Take photo" })).toBeEnabled();
  await expect(
    page.getByRole("progressbar"),
    "the spinner is still over a working viewfinder",
  ).toHaveCount(0);
  expect(noise.pageErrors).toEqual([]);
});
