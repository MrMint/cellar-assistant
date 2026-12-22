import { discardOnboarding, expect, test } from "../fixtures/test.ts";

/**
 * A photographed label is uploaded and handed to the extraction — at the
 * shutter (X05: the read starts there; there is no step after it).
 *
 * Chromium's fake camera (`--use-fake-device-for-media-stream`, permission
 * granted by `--use-fake-ui-for-media-stream`) supplies a test pattern, so this
 * drives the real capture → presigned PUT → `startItemOnboarding` path with a
 * picture that is not a label. The app must say so rather than invent a wine
 * off a colour chart, which is E2c/E2g again. Since phase 5B (#932) a photo
 * that read nothing opens no form: the camera stays up and its strip says what
 * happened and what to do (`settle.ts`, `strip.ts`). The request itself is
 * checked to carry the uploaded file id, since a capture that never reached
 * the session would say the same.
 */
test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

test("a photographed label is uploaded and read honestly", async ({
  primary,
  api,
}) => {
  test.setTimeout(150_000);
  // X05: one camera, at once — the shutter is the front label.
  await primary.goto("/add/beers");
  // The first camera on a device is asked for in the app's own words before
  // the browser asks (`useCameraConsent`); no stream starts until then.
  await primary.getByRole("button", { name: "Allow camera" }).click();

  // Wait for the stream so the shutter has a frame.
  await expect(primary.locator("video")).toBeVisible();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  const started = primary.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      (request.postData() ?? "").includes("StartItemOnboarding"),
    { timeout: 60_000 },
  );
  await primary.getByRole("button", { name: "Take photo" }).click();
  // The fake camera's flat pattern reads as blurred, so the shot is held.
  await primary.getByRole("button", { name: "Send anyway" }).click();

  // N21: the particle bottle is up at once, with the photo beside it.
  await expect(primary.getByRole("img", { name: /^Reading:/ })).toBeVisible();
  await expect(
    primary.getByRole("img", { name: "Your label, as snapped" }),
  ).toBeVisible();

  const body = JSON.parse((await started).postData() ?? "{}");
  expect(
    body.variables?.input?.frontLabelImageId,
    "the captured label never reached startItemOnboarding",
  ).toMatch(/^[0-9a-f-]{36}$/);

  // No AI provider answers on this stack (lead ruling): the strip says the
  // label wasn't read, and the camera stays up to shoot it again.
  const strip = primary.locator('[data-slot="capture-strip"]');
  await expect(strip).toHaveAttribute("data-status", "failed", {
    timeout: 120_000,
  });
  await expect(
    strip.locator('[data-slot="strip-name"]'),
    "a test pattern was read as a label",
  ).toHaveText("Couldn't read the label");
  await expect(strip).toContainText("Shoot it again");
  await expect(
    primary.getByRole("button", { name: "Take photo" }),
  ).toBeEnabled();
  await expect(primary.locator('[data-slot="draft-card"]')).toHaveCount(0);

  // The failed read is kept as a draft with its photo; take it off To finish.
  await discardOnboarding(api, body.variables?.onboardingId);
});
