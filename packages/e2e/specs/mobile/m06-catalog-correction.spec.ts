import { firstReferenceValue, onboardItem } from "../../fixtures/catalog.ts";
import { unique } from "../../fixtures/data.ts";
import { edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql, visibleOnly } from "../../fixtures/test.ts";

/**
 * X19 / D8 at 390x844, thumb-first: the brand correction is a bottom sheet
 * whose picker and Save sit on screen above the tab bar, and the wine
 * vintage's year field and NV chip share one row inside the gutter, the chip
 * a full touch target.
 *
 * One wine, made through the API with a brand (`onboardItem`); items have no
 * delete. No places are created.
 */
test.use({ viewport: { width: 390, height: 844 } });

let wineId: string;

test.beforeAll(async () => {
  const api = await Gql.forAccount("primary");
  try {
    wineId = await onboardItem(api, {
      type: "WINE",
      name: unique("E2 Mobile NV"),
      brandName: unique("E2 Mobile Brand"),
      // `null` is the answer "NV"; an absent vintage is refused.
      attributes: {
        vintage: null,
        style: await firstReferenceValue(api, "WINE_STYLE"),
      },
    });
  } finally {
    await api.dispose();
  }
});

test("Edit details' Maker row opens the Maker sheet, its search in reach", async ({
  page,
}) => {
  // FR-12 / FI2-17 (fix-itemedit #907): the maker is changed from Edit
  // details' Maker row, not a "Wrong maker?" row on the item page.
  await page.goto(`/wines/${wineId}/edit`);
  const change = visibleOnly(
    page.locator('[data-slot="maker-field"]'),
  ).first();
  await change.scrollIntoViewIfNeeded();
  const trigger = await edgesOf(change);
  expect(trigger.bottom - trigger.top).toBeGreaterThanOrEqual(44);

  await change.click();
  const sheet = page.getByRole("dialog", { name: "Maker" });
  await expect(sheet).toBeVisible();
  const search = sheet.getByRole("searchbox", {
    name: "Search or add a maker",
  });
  await expect(search).toBeVisible();
  // Measured once the sheet has finished sliding up.
  await expect
    .poll(async () => (await edgesOf(search)).bottom, { timeout: 5_000 })
    .toBeLessThanOrEqual(844);
  const edges = await edgesOf(search);
  expect(edges.left).toBeGreaterThanOrEqual(16);
  expect(edges.right).toBeLessThanOrEqual(390 - 16);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the vintage row: year and NV side by side, inside the gutter", async ({
  page,
}) => {
  await page.goto(`/wines/${wineId}/edit`);
  const nv = page.getByRole("button", { name: "NV", exact: true });
  await nv.scrollIntoViewIfNeeded();
  await expect(nv).toHaveAttribute("aria-pressed", "true");
  // F-24: a streamed segment's hidden twin can match too, for a moment.
  const year = visibleOnly(page.getByLabel("Vintage")).first();
  const [nvEdges, yearEdges] = await Promise.all([edgesOf(nv), edgesOf(year)]);
  // One row: the chip sits beside the year, not under it.
  expect(Math.abs(nvEdges.top - yearEdges.top)).toBeLessThan(12);
  expect(nvEdges.right).toBeLessThanOrEqual(390 - 16);
  expect(yearEdges.left).toBeGreaterThanOrEqual(16);
  // 44 px drawn: FilterChip is `h-11` itself now, with no ::after extension
  // to add up (KIT § 2 Chips).
  const target = (await nv.boundingBox())?.height ?? 0;
  expect(target).toBeGreaterThanOrEqual(44);
});
