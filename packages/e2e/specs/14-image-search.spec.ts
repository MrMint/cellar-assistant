import { aiCapabilities } from "../fixtures/data.ts";
import { discardOnboarding, expect, test, watch } from "../fixtures/test.ts";

/**
 * Image search (G32), through the real camera path: `/search`'s Photo button
 * and the add flow's front-label photo (D12: the same photo is the read, the
 * display photo and the match).
 *
 * Chromium's fake camera (as in 04b and 13) supplies a test pattern, so this
 * drives capture → data URL decoded in the browser → presigned `image-search`
 * PUT → `verifyUpload` → `itemSearch(imageFileId:)`.
 *
 * **What it can assert depends on the stack's embedding model**, and it asks
 * rather than assumes: `me.aiCapabilities.imageSearch` (N07/D25). Image
 * search needs an image-capable embedding model (`gemini-embedding-2` on
 * Vertex or the Gemini API); a lane running `AI_PROVIDER=ollama` with a
 * text-only embedder reports `imageSearch: false`.
 *
 * - Where it is offered, the Photo button photographs, uploads and searches,
 *   and the page shows the old results block (a test pattern matches nothing,
 *   so the old empty state, or a grid if something is that close).
 * - Where it is not, N07/D25 never offers the search and lets it refuse: the
 *   onboarding wizard never asks for a photo match — it keeps the photo and
 *   moves on. `/search`'s Photo button stays only where a label can still be
 *   read (`labelRead`), and goes straight to its X06 fallback: the photo is
 *   read as a label in Add, with the same bytes.
 * - X06: the search's results end in that fallback ("Read the label
 *   instead"), and the add flow uploads the front label once — the photo
 *   match reads the label's own file, never a second `image-search` copy.
 */
test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the API says about a photo search, for the file the page uploaded. */
const imageSearchAnswer = async (
  api: { raw: (q: string, v?: Record<string, unknown>) => Promise<any> },
  imageFileId: string,
) => {
  const data = await api.raw(
    `query S($id: ID!) { itemSearch(imageFileId: $id, first: 10) {
       __typename
       ... on ItemSearchConnection { edges { node { id } } }
       ... on ActorError { code reason message }
     } }`,
    { id: imageFileId },
  );
  return data.data?.itemSearch as
    { __typename: string; reason?: string | null; code?: string } | undefined;
};

test("the Photo button photographs, uploads and searches — and says so honestly", async ({
  primary,
  api,
}) => {
  test.setTimeout(120_000);
  const { imageSearch, labelRead } = await aiCapabilities(api);
  const noise = watch(primary);
  await primary.goto("/search");
  const photo = primary.getByRole("button", { name: "Photo" });
  if (!imageSearch && !labelRead) {
    // Hidden, not refused. `toHaveCount(0)` retries, so it also waits out the
    // first paint, which offers every feature until the answer lands.
    await expect(primary.getByRole("button", { name: "Scan" })).toBeVisible();
    await expect(photo).toHaveCount(0);
    expect(noise.pageErrors, "the search page threw").toEqual([]);
    return;
  }
  if (!imageSearch) {
    // X06: no photo search here, so the Photo button is its fallback — the
    // photo is read as a label in Add, with no search upload at all.
    const uploads: string[] = [];
    primary.on("request", (request) => {
      const body = request.postData() ?? "";
      if (body.includes("CreateUploadTarget")) uploads.push(body);
    });
    await photo.click();
    // F-64: the sheet names Add before the photo goes there.
    const sheet = primary.getByRole("dialog", { name: "Add by photo" });
    await expect(sheet).toBeVisible();
    // The camera's first ask (PermissionRequest) on a fresh browser profile.
    const allow = sheet.getByRole("button", { name: "Allow camera" });
    if (await allow.isVisible()) await allow.click();
    await primary.waitForFunction(
      () => (document.querySelector("video")?.readyState ?? 0) >= 2,
    );
    await expect(
      sheet.getByText("Opens in Add to read the label"),
    ).toBeVisible();
    await primary
      .getByRole("button", { name: "Read the label in Add" })
      .click();
    // The pattern moves, so the shutter check may hold the shot.
    const sendAnyway = sheet.getByRole("button", { name: "Send anyway" });
    await Promise.race([
      primary.waitForURL(/\/add\?mode=bottle&photo=/, { timeout: 30_000 }),
      sendAnyway.click({ timeout: 30_000 }),
    ]).catch(() => {});
    await primary.waitForURL(/\/add\?mode=bottle&photo=/, { timeout: 30_000 });
    await expect(
      primary.locator('[data-slot="capture-preview"] img'),
    ).toBeVisible();
    await expect(
      primary.getByRole("button", { name: "Read this label" }),
    ).toBeVisible();
    expect(uploads, "nothing is uploaded before the person reads it").toEqual(
      [],
    );
    expect(noise.pageErrors, "the page threw").toEqual([]);
    return;
  }
  await photo.click();

  // The camera sheet (Recipes-Search 31), in Photo mode.
  await expect(
    primary.getByRole("dialog", { name: "Search by photo" }),
  ).toBeVisible();
  await expect(primary.locator("video")).toBeVisible();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  await primary.getByRole("button", { name: "Search by this photo" }).click();

  await primary.waitForURL(/\/search\?image=/, { timeout: 60_000 });
  const imageFileId =
    new URL(primary.url()).searchParams.get("image") ?? "missing";
  expect(imageFileId, "the URL carries the uploaded file's id").toMatch(UUID);
  await expect(
    primary
      .getByText("No drink matches this photo")
      .or(primary.getByRole("heading", { name: /^Matches/ })),
  ).toBeVisible();

  // The capability said yes, so the API must agree: a refusal here is the
  // capability lying, which is exactly what N07 exists to prevent.
  const answer = await imageSearchAnswer(api, imageFileId);
  expect(answer?.__typename, JSON.stringify(answer)).toBe(
    "ItemSearchConnection",
  );
  await expect(
    primary
      .getByText("No drink matches this photo")
      .or(primary.locator("a[href*='/wines/'], a[href*='/beers/']").first()),
  ).toBeVisible();

  // The photo has done its one job and is discarded, row and object.
  const file = await api.raw(
    `query F($id: ID!) { file(id: $id) { __typename } }`,
    { id: imageFileId },
  );
  expect(file.data?.file?.__typename, JSON.stringify(file)).toBe(
    "NotFoundError",
  );

  // X06: the fallback carries the same photo into Add, read as a label.
  await primary.getByRole("link", { name: /^(Read|Snap) the label$/ }).click();
  await primary.waitForURL(/\/add\?mode=bottle&photo=/);
  await expect(
    primary.getByRole("button", { name: "Read this label" }),
  ).toBeVisible();
  expect(noise.pageErrors, "the search page threw").toEqual([]);
});

test("Scan a barcode with no code in view says No barcode found, and stays on search (F-64)", async ({
  primary,
}) => {
  test.setTimeout(60_000);
  const noise = watch(primary);
  await primary.goto("/search");
  await primary.getByRole("button", { name: "Scan" }).click();
  const sheet = primary.getByRole("dialog", { name: "Scan a barcode" });
  await expect(sheet).toBeVisible();
  // The camera's first ask (PermissionRequest) on a fresh browser profile.
  const allow = sheet.getByRole("button", { name: "Allow camera" });
  if (await allow.isVisible()) await allow.click();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  // The fake camera's test pattern holds no barcode.
  await sheet.getByRole("button", { name: "Read the barcode" }).click();
  // The pattern moves, so the shutter check may hold the shot ("Hold
  // steady"): send it on, as a person would.
  const missed = sheet.getByText("No barcode found");
  const sendAnyway = sheet.getByRole("button", { name: "Send anyway" });
  await expect(missed.or(sendAnyway)).toBeVisible();
  if (await sendAnyway.isVisible()) await sendAnyway.click();
  await expect(sheet.getByRole("alert")).toContainText("No barcode found");
  expect(new URL(primary.url()).pathname).toBe("/search");
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await expect(
    sheet.getByRole("button", { name: "Read the barcode" }),
  ).toBeVisible();
  expect(noise.pageErrors, "the page threw").toEqual([]);
});

test("another person's search photo is not searchable by you", async ({
  primary,
  api,
  api2,
}) => {
  test.setTimeout(120_000);
  const { imageSearch } = await aiCapabilities(api);
  // The page offers no way to take a search photo here, and the API's
  // capability check refuses every `imageFileId` before any file is read.
  test.skip(
    !imageSearch,
    "image search is not offered on this stack (me.aiCapabilities.imageSearch is false). To run this, use an AI_PROVIDER whose embedding model takes photos; Ollama's nomic-embed-text takes text only.",
  );
  await primary.goto("/search");
  await primary.getByRole("button", { name: "Photo" }).click();
  await expect(primary.locator("video")).toBeVisible();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  await primary.getByRole("button", { name: "Search by this photo" }).click();
  await primary.waitForURL(/\/search\?image=/, { timeout: 60_000 });
  const imageFileId = new URL(primary.url()).searchParams.get("image") ?? "";

  const answer = await imageSearchAnswer(api2, imageFileId);
  // Where the stack cannot embed a photo the capability check answers first
  // and nothing is read; where it can, FileActor refuses the second account.
  // Either way, never a result list built from somebody else's photo.
  expect(answer?.__typename, JSON.stringify(answer)).not.toBe(
    "ItemSearchConnection",
  );
});

test("onboarding: the front-label photo is matched against the catalogue beside the read", async ({
  primary,
  api,
}) => {
  test.setTimeout(150_000);
  const { imageSearch } = await aiCapabilities(api);
  // X05/D12: one camera; the front photo is the photo-search query too.
  await primary.goto("/add/beers");
  // The first camera on a device is asked for in the app's own words before
  // the browser asks (`useCameraConsent`); no stream starts until then.
  await primary.getByRole("button", { name: "Allow camera" }).click();
  await expect(primary.locator("video")).toBeVisible();
  await primary.waitForFunction(
    () => (document.querySelector("video")?.readyState ?? 0) >= 2,
  );
  // Every match request the wizard sends, so the unavailable branch can
  // assert there was none (`searchByImage.ts` asks the capability first).
  const matchRequests: string[] = [];
  const uploadKinds: string[] = [];
  const labelFileIds: string[] = [];
  const onboardingIds: string[] = [];
  primary.on("request", (request) => {
    const body = request.postData() ?? "";
    if (request.method() === "POST" && body.includes("StartItemOnboarding"))
      onboardingIds.push(JSON.parse(body).variables?.onboardingId);
    if (request.method() === "POST" && body.includes("OnboardingImageMatches"))
      matchRequests.push(body);
    if (request.method() === "POST" && body.includes("CreateUploadTarget")) {
      uploadKinds.push(JSON.parse(body).variables?.input?.kind ?? "?");
    }
  });
  primary.on("response", async (response) => {
    const body = response.request().postData() ?? "";
    if (!body.includes("CreateUploadTarget")) return;
    const json = await response.json().catch(() => null);
    const target = json?.data?.createUploadTarget;
    if (target?.key?.startsWith("label-front/")) {
      labelFileIds.push(target.fileId);
    }
  });
  const matched = imageSearch
    ? primary.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          (request.postData() ?? "").includes("OnboardingImageMatches"),
        { timeout: 60_000 },
      )
    : null;
  await primary.getByRole("button", { name: "Take photo" }).click();
  // The fake camera's flat pattern reads as blurred, so the shot is held.
  await primary.getByRole("button", { name: "Send anyway" }).click();

  if (matched !== null) {
    const body = JSON.parse((await matched).postData() ?? "{}");
    expect(body.variables?.imageFileId).toMatch(UUID);
    // X06: one upload — the match reads the front label's own file.
    expect(labelFileIds).toContain(body.variables?.imageFileId);
    // Narrowed to the type being added.
    expect(body.variables?.itemTypes).toEqual(["BEER"]);
  }

  // No match (a test pattern), or photo search not offered: the search runs
  // beside the read and never holds it: the strip says how the read went
  // either way (#932: a photo that read nothing opens no draft card).
  await expect(primary.locator('[data-slot="capture-strip"]')).toHaveAttribute(
    "data-status",
    "failed",
    { timeout: 120_000 },
  );
  if (!imageSearch) {
    expect(
      matchRequests,
      "a photo match was requested on a stack that cannot search by image",
    ).toEqual([]);
  }
  // X06: the shutter's bytes went up once, as the front label.
  expect(uploadKinds).toEqual(["label-front"]);

  // The failed read is kept as a draft with its photo; take it off To finish.
  expect(onboardingIds).toHaveLength(1);
  for (const id of onboardingIds) await discardOnboarding(api, id);
});
