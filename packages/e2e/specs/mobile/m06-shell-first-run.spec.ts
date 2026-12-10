import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/mobile.ts";
import { visibleOnly } from "../../fixtures/test.ts";

/**
 * Wave A "shell" at 390x844: the IA mapping (D1), re-tap to root (X01),
 * the sectioned indexes (X11) and a brand-new account's first run (N15).
 *
 * Signed in as test@test.com, except the first-run test, which signs up an
 * account of its own — the only way to see what a new user sees. That leaves
 * one user row per run (there is no account deletion to clean up with); it
 * creates no place, so the shared place cap is untouched.
 */

test("Me: your numbers, Friends, your taste — Top rated and Favorites pinned on Lists, no Recipes or Brands (D1)", async ({
  page,
}) => {
  // me #866 (Me board): one stat strip, Friends, Your taste, Account; the
  // pinned lists moved to the Lists index (lists #870).
  await page.goto("/me");
  const main = page.getByRole("main");
  const numbers = main.getByRole("region", { name: "Your numbers" });
  await expect(numbers).toBeVisible();
  await expect(
    numbers.getByRole("link", { name: /^\d+ lists?$/ }),
  ).toHaveAttribute("href", /\/tier-lists$/);
  await expect(
    main.getByRole("region", { name: "Friends" }).getByRole("link", {
      name: /^Friends/,
    }),
  ).toBeVisible();
  await expect(main.getByRole("region", { name: "Your taste" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Recipes" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Brands" })).toHaveCount(0);

  await page.goto("/tier-lists");
  const pinned = page.getByRole("navigation", { name: "Pinned" });
  await expect(pinned.getByRole("link", { name: /^Top rated/ })).toBeVisible();
  await expect(pinned.getByRole("link", { name: /^Favorites/ })).toBeVisible();
  await expect(
    pinned.getByRole("link", { name: /^Want to try/ }),
  ).toBeVisible();
});

test("re-tapping the lit tab pops to its root (X01)", async ({ page }) => {
  // Favorites is pinned in Lists (RA-18 (3)), so Lists is lit there; tapping
  // it again goes to the Lists index rather than doing nothing. Me is an
  // avatar now, not a tab.
  await page.goto("/favorites");
  await expect(page).toHaveURL(/\/favorites/);
  const lists = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Lists", exact: true });
  await expect(lists).toHaveAttribute("aria-current", "page");
  await lists.click();
  await expect(page).toHaveURL(/\/tier-lists$/);
});

test("the Cellars strip is Cellars · Recipes, a door to recipes under Cellars (D1, FR-5, RA-18)", async ({
  page,
}) => {
  await page.goto("/cellars");
  const segments = page.getByRole("navigation", {
    name: "Cellars or Recipes",
  });
  await expect(segments.getByRole("link", { name: "Cellars" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("region", { name: "Yours" })).toBeVisible();
  await segments.getByRole("link", { name: "Recipes" }).click();
  await expect(page).toHaveURL(/\/recipes/);
  // Recipes lives under Cellars (IA §7): the Cellars tab stays lit.
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Cellars" }),
  ).toHaveAttribute("aria-current", "page");
});

test("a brand-new account: lands Home, has My Cellar, and every empty screen offers one thing to do (N15)", async ({
  browser,
}) => {
  // Its own context, signed out: the fixture's is test@test.com. The runner
  // applies the project's `storageState` to `browser.newContext()` too, so it
  // has to be cleared here — signed in, /sign-up redirects to / and the test
  // would only ever skip.
  const ctx = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  try {
    await page.goto("/sign-up");
    const email = page.getByLabel("Email");
    test.skip(
      (await email.count()) === 0,
      "this stack does not offer password sign-up (AUTH_PASSWORD_MODE)",
    );
    await page.getByLabel("Name", { exact: true }).fill("First Run");
    await email.fill(`e2e-first-run-${randomUUID()}@test.com`);
    await page.getByLabel("Password").fill(`pw-${randomUUID()}`);
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();

    // X01/X10: Home "Today" at `/` — not /cellars, and not /search any more.
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?.*)?$/, {
      timeout: 30_000,
    });
    // A brand-new account has no items: the new-person Home (Landing
    // first-run), the bottle in a disc, one line and one way on, Add an
    // item — and no count that isn't theirs (CROSS-LOT 3): "No items yet",
    // not one digit on the page's main.
    const start = page.getByRole("region", { name: "Start with one item" });
    await expect(start).toBeVisible({ timeout: 20_000 });
    await expect(
      start.getByRole("link", { name: "Add an item" }),
    ).toHaveAttribute("href", "/add?mode=bottle");
    await expect(page.getByRole("main")).not.toContainText(/\d/);

    // The starter cellar is made through the outbox, a few seconds behind
    // the sign-up: poll for it rather than racing it.
    const yours = page.getByRole("region", { name: "Yours" });
    await expect(async () => {
      await page.goto("/cellars");
      // The card carries its empty line ("Nothing in My Cellar yet") too.
      await expect(
        yours.getByRole("link", { name: "My Cellar", exact: true }),
      ).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
    // Nobody else's cellar is among the new account's own.
    await expect(yours.locator('[data-slot="cellar-card"]')).toHaveCount(1);

    // An empty cellar: one line, one action.
    await yours.getByRole("link", { name: "My Cellar", exact: true }).click();
    // F-24: a streamed hidden twin holds the same line for a moment.
    await expect(
      visibleOnly(page.getByText("Nothing in My Cellar yet")).first(),
    ).toBeVisible();
    // The empty shelf's one action (shelf #875 EmptyShelf).
    await expect(page.getByRole("link", { name: "Add an item" })).toBeVisible();

    await page.goto("/tier-lists");
    // F-24: the streamed hidden twin holds the same copy for a moment.
    // Lists (lists #870): the empty "Your lists" section, its one action.
    const yourLists = page.getByRole("region", { name: "Your lists" });
    await expect(
      visibleOnly(yourLists.getByText("No lists yet")).first(),
    ).toBeVisible();
    await expect(
      yourLists.getByRole("button", { name: "New list" }),
    ).toBeVisible();

    await page.goto("/friends");
    await expect(page.getByText("No friends yet")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Invite" }).last(),
    ).toBeVisible();

    // Top rated opens on Me, and Me has rated nothing yet.
    await page.goto("/rankings");
    await expect(page.getByText(/Nothing rated yet/)).toBeVisible({
      timeout: 20_000,
    });

    // No install prompt before the first save.
    await expect(
      page.getByRole("dialog", { name: "Install Cellar Assistant" }),
    ).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
