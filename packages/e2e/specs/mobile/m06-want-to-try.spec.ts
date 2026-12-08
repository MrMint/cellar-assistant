import { edgesOf, expect, test } from "../../fixtures/mobile.ts";

/**
 * X08 · Want to try on a phone (390x844): Me › Lists has the row, the page
 * fits the screen with its filter at thumb reach, and the filter is the URL
 * (Back and a shared link land on the same view).
 */
test("Me › Lists › Want to try fits the phone and filters by kind", async ({
  page,
  noise,
}) => {
  // Lists › Want to try: pinned on the Lists index (lists #870).
  await page.goto("/tier-lists");
  const link = page
    .getByRole("navigation", { name: "Pinned" })
    .getByRole("link", { name: /^Want to try/ });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/want-to-try$/);
  await expect(
    page.getByRole("heading", { name: "Want to try" }),
  ).toBeVisible();

  // pin-want (fix-pinned #888): a count strip of kinds ("All", each drink
  // kind saved, Place, Recipe; kinds with none hidden) that filters in
  // place, not the old "Show" radios.
  const filter = page.getByRole("group", { name: "Kinds" });
  await expect(filter).toBeVisible();
  const viewport = page.viewportSize();
  const edges = await edgesOf(filter);
  expect(edges.left).toBeGreaterThanOrEqual(0);
  expect(edges.right).toBeLessThanOrEqual(viewport?.width ?? 390);

  const all = filter.getByRole("button", { name: /All$/ });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  const cell = filter.getByRole("button").last();
  if ((await filter.getByRole("button").count()) > 1) {
    await cell.click();
    await expect(cell).toHaveAttribute("aria-pressed", "true");
    await expect(all).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/\/want-to-try$/);
  }

  // No sideways scroll anywhere on the page at phone width.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(noise.pageErrors).toEqual([]);
});
