import { createCellar, unique } from "../fixtures/data.ts";
import { deleteCellarWithContents } from "../fixtures/db.ts";
import { expect, test, watch } from "../fixtures/test.ts";

/**
 * The bottle page's "Add a photo" opens the live camera again (UI parity
 * gap #1): `82450ad1:src/components/item/AddPhoto.tsx` mounted
 * `CameraCapture`, and the restore had swapped it for a bare file picker.
 *
 * Chromium's fake camera (as in 04b) supplies a test pattern, so this drives
 * the real capture → data URL decoded in the browser → presigned PUT →
 * `attachItemImage` → `updateCellarItem(displayImageId)` path, and checks the
 * bottle then carries the capture as its display image.
 *
 * A tea, as in 11 (`createItem` writes one without the onboarding flow).
 * Items have no delete, so the tea outlives the run; the cellar does not.
 */
test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
test.describe.configure({ mode: "serial" });

let cellarId: string;
let bottleId: string;

test.afterAll(() => {
  if (cellarId !== undefined) deleteCellarWithContents(cellarId);
});

test("fixtures: a cellar with a bottle of tea", async ({ api }) => {
  cellarId = await createCellar(api, unique("E2 Camera"), "PRIVATE");
  const ref = await api.query(
    `query { referenceData(kind: TEA_CATEGORY, first: 1) {
       __typename ... on ReferenceRowConnection { edges { node { value } } }
     } }`,
  );
  const category = ref.referenceData.edges[0]?.node.value;
  expect(category, "no tea categories seeded").toBeTruthy();
  const created = await api.query(
    `mutation C($input: CreateItemInput!, $id: ID) {
       createItem(type: TEA, itemId: $id, input: $input) {
         __typename
         ... on MutationCreateItemSuccess { data { id } }
         ... on Error { message }
       }
     }`,
    {
      id: crypto.randomUUID(),
      input: { name: unique("E2 Camera Tea"), tea: { category } },
    },
  );
  expect(
    created.createItem.__typename,
    JSON.stringify(created.createItem),
  ).toBe("MutationCreateItemSuccess");
  const added = await api.query(
    `mutation A($cellarId: ID!, $input: AddCellarItemInput!) {
       addItemToCellar(cellarId: $cellarId, input: $input) {
         __typename ... on CellarItem { id } ... on Error { message }
       }
     }`,
    {
      cellarId,
      input: {
        cellarItemId: crypto.randomUUID(),
        item: { id: created.createItem.data.id, type: "TEA" },
      },
    },
  );
  expect(added.addItemToCellar.__typename).toBe("CellarItem");
  bottleId = added.addItemToCellar.id;
});

test("Add a photo opens the live camera, and a capture becomes the bottle's photo", async ({
  primary,
  api,
}) => {
  test.setTimeout(120_000);
  const noise = watch(primary);
  await primary.goto(`/cellars/${cellarId}/teas/${bottleId}`);
  // The no-photo plate's own button (itempage #882): "Add photo", named
  // "Add a photo".
  await primary
    .getByRole("main")
    .getByRole("button", { name: "Add a photo" })
    .first()
    .click();

  // F-99/F-100 (fix-itemphoto #894): a full-screen camera dialog named for
  // the photo, with the library in its title bar beside Close.
  const dialog = primary.getByRole("dialog", { name: "Display photo" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Choose from your photos" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Close the camera" }),
  ).toBeVisible();

  // The first camera on a device is asked for in the app's own words before
  // the browser asks (`useCameraConsent`); no stream starts until then.
  await dialog.getByRole("button", { name: "Allow camera" }).click();

  // Wait for the stream so `getScreenshot` has a frame (as 04b does).
  await expect(dialog.locator("video")).toBeVisible();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  const saved = primary.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      (response.request().postData() ?? "").includes(
        "SetCellarItemDisplayImage",
      ),
    { timeout: 60_000 },
  );
  await dialog.getByRole("button", { name: "Take the photo" }).click();
  // The fake camera's flat pattern reads as blurred, so the shot is held.
  await dialog.getByRole("button", { name: "Send anyway" }).click();
  // CAPTURE-23: the shot is shown first; nothing is sent until Use photo.
  await dialog.getByRole("button", { name: "Use photo" }).click();
  const body = await (await saved).json();
  expect(body.data?.updateCellarItem?.__typename, JSON.stringify(body)).toBe(
    "CellarItem",
  );

  // The dialog closes, and the bottle now carries the capture as its photo.
  // Asserted on the API rather than on the "Update photo" chip: whether the
  // picture then *loads* is the image optimizer's business (12), and a load
  // failure flips the chip back to "Add a photo" by design.
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const read = await api.query(
    `query B($cellarId: ID!, $bottleId: ID!) {
       cellar(id: $cellarId) {
         __typename
         ... on Cellar { item(id: $bottleId) { displayImageId } }
       }
     }`,
    { cellarId, bottleId },
  );
  expect(read.cellar.item?.displayImageId).toMatch(/^[0-9a-f-]{36}$/);
  expect(noise.pageErrors).toEqual([]);
});
