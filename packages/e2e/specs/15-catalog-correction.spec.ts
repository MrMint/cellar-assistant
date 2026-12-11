import { firstReferenceValue, onboardItem } from "../fixtures/catalog.ts";
import { aiCapabilities, unique } from "../fixtures/data.ts";
import {
  bodyText,
  expect,
  test,
  visibleOnly,
  watch,
} from "../fixtures/test.ts";

/**
 * X19 — the catalog correction loop, and D8's one-tap brand change.
 *
 * - A non-vintage wine can exist (`wines.vintage` NULL), reads "NV" wherever a
 *   year would be, and its edit form shows the NV chip pressed; a year and NV
 *   round-trip through Save in both directions.
 * - A coffee needs no description.
 * - The creator corrects the brand from the item page in one tap — "Wrong
 *   maker? Change it" (or "Add the maker") — and the toast's Undo puts the
 *   previous brand back.
 * - The edit form carries the brand, and offers the AI helpers only where
 *   they can work; a suggestion never fills a field by itself.
 *
 * Items are made through the API (`onboardItem`): a wine cannot be created
 * outside an onboarding. Items have no delete, so they outlive the run. No
 * places are created.
 */
test.describe.configure({ mode: "serial" });

let wineId: string;
let wineName: string;
const firstBrand = unique("E2 Wrong Brand");
const secondBrand = unique("E2 Right Brand");

test("fixtures: a non-vintage wine with no brand", async ({ api }) => {
  wineName = unique("E2 NV Cuvée");
  wineId = await onboardItem(api, {
    type: "WINE",
    name: wineName,
    // An explicit `null` is the answer "NV" (stored NULL). Leaving the key
    // out is refused: nobody said it was non-vintage.
    attributes: {
      vintage: null,
      style: await firstReferenceValue(api, "WINE_STYLE"),
    },
  });
  const read = await api.query(
    `query I($id: ID!) { item(id: $id, type: WINE) {
       __typename ... on QueryItemSuccess { data { ... on Wine { vintage } } }
     } }`,
    { id: wineId },
  );
  expect(read.item.data.vintage).toBeNull();
});

test("a coffee can be added without a description", async ({ api }) => {
  const coffeeId = await onboardItem(api, {
    type: "COFFEE",
    name: unique("E2 Coffee No Description"),
    attributes: {},
  });
  const read = await api.query(
    `query I($id: ID!) { item(id: $id, type: COFFEE) {
       __typename ... on QueryItemSuccess { data { description } }
     } }`,
    { id: coffeeId },
  );
  expect(read.item.data.description).toBeNull();
});

/**
 * The maker is changed where the board draws it (FR-12, FI2-17, fix-itemedit
 * #907): Edit details' Maker row opens the Maker sheet, a pick only fills the
 * row, and Save writes it with the rest. The item page has no "Wrong maker?"
 * row any more (fix-cleanup #913 deleted ChangeBrand).
 */
const pickMaker = async (
  page: import("@playwright/test").Page,
  current: string,
  next: string,
) => {
  await page.goto(`/wines/${wineId}/edit`);
  const row = visibleOnly(page.locator('[data-slot="maker-field"]')).first();
  await expect(row).toHaveText(current);
  await row.click();
  const sheet = page.getByRole("dialog", { name: "Maker" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("option", { name: current, selected: true }),
  ).toBeVisible();
  await sheet
    .getByRole("searchbox", { name: "Search or add a maker" })
    .fill(next);
  await sheet.getByRole("button", { name: `Add “${next}”` }).click();
  await expect(sheet).toBeHidden();
  // A pick fills the row only; nothing is written until Save.
  await expect(row).toHaveText(next);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/wines/${wineId}$`), {
    timeout: 15_000,
  });
};

/**
 * The maker an item page shows, on a desktop (beb28eeb, H5C-item-3): About's
 * first fact names it, and the link under the title opens its page. The
 * phone's "<name>, maker" row is not drawn from md.
 */
const expectMakerShown = async (
  page: import("@playwright/test").Page,
  brand: string,
) => {
  await expect(
    page
      .getByRole("region", { name: "About" })
      .locator('[data-slot="fact-maker"]'),
  ).toContainText(brand, { timeout: 15_000 });
  await expect(
    visibleOnly(page.getByRole("link", { name: brand, exact: true })).first(),
  ).toHaveAttribute("href", /^\/makers\/[0-9a-f-]{36}$/);
};

// X09: the producer is named twice on the item page — a link in the hero and
// the producer section's row — so a brand that must be *shown* is asserted in
// the About card, and one that must be *gone* is counted page-wide.
test("the item page says NV, and the creator adds the maker from Edit details", async ({
  primary,
}) => {
  const noise = watch(primary);
  await primary.goto(`/wines/${wineId}`);
  // The desktop header bar titles the page too (phase 5C), so the item's
  // own title is the one in main.
  await expect(
    primary.getByRole("main").getByRole("heading", { name: wineName }),
  ).toBeVisible();
  expect(await bodyText(primary)).toMatch(/\bNV\b/);
  // F-106: no one-tap maker row on the item page.
  await expect(
    primary.getByRole("button", { name: /^Add the maker$|^Wrong maker\?/ }),
  ).toHaveCount(0);

  await pickMaker(primary, "No maker", firstBrand);
  await expectMakerShown(primary, firstBrand);
  expect(noise.pageErrors).toEqual([]);
});

test("a wrong maker is replaced from the Maker row, not added beside it", async ({
  primary,
}) => {
  await pickMaker(primary, firstBrand, secondBrand);
  await expectMakerShown(primary, secondBrand);
  // One brand, not two: the wrong one is gone, not demoted — no link names
  // it and About does not mention it.
  await expect(primary.getByRole("link", { name: firstBrand })).toHaveCount(0);
  await expect(
    primary.getByRole("region", { name: "About" }),
  ).not.toContainText(firstBrand);
});

test("the edit form: NV pressed, the maker in place, and a year round-trips", async ({
  primary,
}) => {
  await primary.goto(`/wines/${wineId}/edit`);
  const nv = primary.getByRole("button", { name: "NV", exact: true });
  await expect(nv).toHaveAttribute("aria-pressed", "true");
  // F-104: the field is "Maker", a row that opens the Maker sheet.
  await expect(
    visibleOnly(primary.locator('[data-slot="maker-field"]')).first(),
  ).toHaveText(secondBrand);

  await nv.click();
  await expect(nv).toHaveAttribute("aria-pressed", "false");
  // F-24: a streamed segment's hidden twin can match too, for a moment.
  await visibleOnly(primary.getByLabel("Vintage")).first().fill("2018");
  await primary.getByRole("button", { name: "Save", exact: true }).click();
  await expect(primary).toHaveURL(new RegExp(`/wines/${wineId}$`), {
    timeout: 15_000,
  });
  await expect(primary.getByText(/\b2018\b/).first()).toBeVisible();

  // And back to NV.
  await primary.goto(`/wines/${wineId}/edit`);
  await primary.getByRole("button", { name: "NV", exact: true }).click();
  await primary.getByRole("button", { name: "Save", exact: true }).click();
  await expect(primary).toHaveURL(new RegExp(`/wines/${wineId}$`), {
    timeout: 15_000,
  });
  // The URL changes as soon as the route's loading skeleton shows; the page
  // itself streams in after it, so wait for its text rather than reading the
  // body the moment the URL matches.
  await expect(primary.getByText(/\bNV\b/).first()).toBeVisible();
  expect(await bodyText(primary)).toMatch(/\bNV\b/);
});

test("the AI helpers are offered only where they can work, and only propose", async ({
  primary,
  api,
}) => {
  const capabilities = await aiCapabilities(api);
  await primary.goto(`/wines/${wineId}/edit`);
  await expect(
    visibleOnly(primary.locator('[data-slot="maker-field"]')).first(),
  ).toBeVisible();
  // This wine was onboarded with no photograph: nothing to re-read.
  await expect(
    primary.getByRole("button", { name: "Re-read label" }),
  ).toHaveCount(0);

  const suggest = primary.getByRole("button", { name: "Suggest details" });
  if (!capabilities.detailSuggestions) {
    await expect(suggest).toHaveCount(0);
    return;
  }
  await expect(suggest).toBeVisible();
  // F-24: a streamed segment's hidden twin can match too, for a moment.
  const region = visibleOnly(
    primary.getByLabel("Region", { exact: true }),
  ).first();
  const before = await region.inputValue();
  await suggest.click();
  // Whatever the model says — suggestions, an abstention, or a refusal —
  // the panel says something, and no field has changed by itself.
  await expect(
    primary
      .getByText(
        /suggestions? below|Nothing to suggest|Not sure what this is|didn't go through|Not available|limit|Taking a break/,
      )
      .first(),
  ).toBeVisible({ timeout: 90_000 });
  expect(await region.inputValue()).toBe(before);
});
