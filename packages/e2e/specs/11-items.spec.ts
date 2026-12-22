import type { Locator, Page } from "@playwright/test";
import { createCellar, unique } from "../fixtures/data.ts";
import { deleteCellarWithContents } from "../fixtures/db.ts";
import {
  bodyText,
  expect,
  test,
  visibleOnly,
  watch,
} from "../fixtures/test.ts";

/**
 * X09's one item page: the item URL, the edit form, and the **bottle** URL —
 * which is the same page with that bottle selected ("Your bottles" marks it
 * and carries its level). There is no bottom bar any more (Cellars-Bottles
 * 01): the open row holds Check in, Pour and Log, Want to try sits in
 * the bottle block while you hold none, and the bar's `⋯` menu holds Add to a list, the add, Share, Edit
 * details and, for your own bottle, Mark finished and Remove (last).
 *
 * A tea, because sake and tea are the two types `createItem` can write
 * without the onboarding flow (`item_onboarding_id NOT NULL` on the other
 * four), so the fixture is one mutation rather than the whole wizard (04 owns
 * that). Items have no delete, so the tea outlives the run; the cellar and its
 * bottle do not.
 */
test.describe.configure({ mode: "serial" });

let cellarId: string;
let cellarName: string;
let teaId: string;
let teaName: string;
let bottleId: string;

test.afterAll(() => {
  if (cellarId !== undefined) deleteCellarWithContents(cellarId);
});

test("fixtures: a cellar, a tea with attributes, a bottle of it", async ({
  api,
}) => {
  cellarName = unique("E2 Items");
  cellarId = await createCellar(api, cellarName, "PRIVATE");

  const ref = await api.query(
    `query { referenceData(kind: TEA_CATEGORY, first: 1) {
       __typename ... on ReferenceRowConnection { edges { node { value } } }
     } }`,
  );
  const category = ref.referenceData.edges[0]?.node.value;
  expect(category, "no tea categories seeded").toBeTruthy();

  teaName = unique("E2 Tea");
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
      input: {
        name: teaName,
        description: "An e2e tea.",
        tea: {
          category,
          isOrganic: true,
          flavorProfile: "Toasted chestnut",
          steepingTemperature: "80°C",
        },
      },
    },
  );
  expect(
    created.createItem.__typename,
    JSON.stringify(created.createItem),
  ).toBe("MutationCreateItemSuccess");
  teaId = created.createItem.data.id;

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
        item: { id: teaId, type: "TEA" },
      },
    },
  );
  expect(added.addItemToCellar.__typename).toBe("CellarItem");
  bottleId = added.addItemToCellar.id;

  const review = await api.query(
    `mutation R($itemId: ID!) {
       addItemReview(itemId: $itemId, type: TEA, input: { score: 4.5, text: { body: "E2 lovely" } }) {
         __typename ... on Error { message }
       }
     }`,
    { itemId: teaId },
  );
  expect(review.addItemReview.__typename).toBe("ItemReview");
});

test("the item page: hero, taste header, fact sheet, Your bottles, the ⋯ menu", async ({
  primary,
}) => {
  const noise = watch(primary);
  const response = await primary.goto(`/teas/${teaId}`);
  expect(response?.status()).toBeLessThan(400);

  await expect(primary.getByRole("heading", { name: teaName })).toBeVisible();

  // You · Friends · Everyone: the viewer's own review is the "You" score.
  const ratings = primary.getByRole("navigation", { name: "Ratings" });
  await expect(
    ratings.getByRole("link", { name: /^Your rating\b.*4\.5 out of 5/ }),
  ).toBeVisible();
  // H5C-item-2 (beb28eeb): from md the header leaves the compare figures to
  // the board's "Friends and everyone" card, which carries Everyone's score.
  await expect(ratings.getByRole("link", { name: /^Everyone:/ })).toHaveCount(
    0,
  );
  await expect(
    primary
      .getByRole("region", { name: "Friends and everyone", exact: true })
      .getByRole("button", {
        name: /^Everyone \d+ ratings? Rated .* out of 5/,
      }),
  ).toBeVisible();

  // The fact sheet is the About region now (J-17 ItemFacts): labelled rows.
  const facts = primary.getByRole("region", { name: "About" });
  await expect(facts.getByText("Organic", { exact: true })).toBeVisible();
  await expect(facts.getByText("80°C", { exact: true })).toBeVisible();
  await expect(facts.getByText("Toasted chestnut")).toBeVisible();

  // The bottle block (J-18, RA-14): the viewer's bag, sealed, in its cellar,
  // with Check in and Open one.
  const bottles = primary.getByRole("region", { name: "In your cellar" });
  await expect(
    bottles.getByRole("link", { name: new RegExp(`^${cellarName}\\b`) }),
  ).toBeVisible();
  await expect(bottles.getByText("Sealed").first()).toBeVisible();
  await expect(
    bottles.getByRole("button", { name: "Check in" }).first(),
  ).toBeVisible();
  await expect(bottles.getByRole("button", { name: "Open one" })).toBeVisible();

  // The item page's parts (J-17): your rank, everyone, your log, about.
  for (const name of [
    "Your rank",
    "Friends and everyone",
    "Your log",
    "About",
  ]) {
    await expect(
      primary.getByRole("region", { name, exact: true }),
      `the item page is missing "${name}"`,
    ).toBeVisible();
  }
  expect(await bodyText(primary)).toContain(cellarName);
  // One review per viewer: the rating block shows the viewer's own, its
  // note and its stars, each a way to change it.
  const yours = primary.getByRole("region", { name: "Your rating" });
  await expect(yours.getByText("E2 lovely")).toBeVisible();
  await expect(
    yours.getByRole("button", {
      name: `Your rating for ${teaName}, 4.5, change it`,
    }),
  ).toBeVisible();

  // No bottom bar: the heart ends the stars row, the rest in ⋯. Want to
  // try is offered only while nothing says you have it (X08, CEL-70): this
  // tea is held and reviewed, so it is not.
  await expect(
    primary.getByRole("toolbar", { name: "Item actions" }),
  ).toHaveCount(0);
  await expect(
    primary.getByRole("button", { name: `Want to try ${teaName}` }),
  ).toHaveCount(0);
  await expect(
    // Favorite, not Love (RA-9).
    primary.getByRole("button", { name: `Favorite ${teaName}` }),
  ).toBeVisible();
  // DSA-89: from md the ⋯ is the desktop header's labelled "More", and its
  // menu is a popover of menu items, each with its key ("Add to a list L").
  await primary
    .getByRole("banner")
    .getByRole("button", { name: "More", exact: true })
    .click();
  const menu = primary.getByTestId("item-menu");
  for (const name of ["Add to a list", "Share"]) {
    await expect(menuEntry(menu, name)).toBeVisible();
  }
  await expect(
    // The add names the cellar it opens on (item-menu.ts addLabel).
    menu.getByRole("menuitem", {
      name: /^Add (another (bottle|to )|a bottle|to (?!a list( [A-Z])?$))/,
    }),
  ).toBeVisible();
  // H5-46 (dd5d426f): on the item URL, the next-up bottle you hold here is
  // the one Mark finished and Remove act on (OWNER-4).
  await expect(menuEntry(menu, "Mark finished")).toBeVisible();
  await expect(menuEntry(menu, "Remove, added by mistake")).toBeVisible();
  await primary.keyboard.press("Escape");
  expect(noise.pageErrors).toEqual([]);
});

/**
 * One entry of the item's More menu: from md a menu item whose name ends in
 * its key, if it has one ("Edit details E"), DSA-89.
 */
const menuEntry = (menu: Locator, name: string): Locator =>
  menu.getByRole("menuitem", {
    name: new RegExp(
      `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( [A-Z])?$`,
    ),
  });

/**
 * Edit details, Share, Add to a list, Mark finished and Remove live behind the
 * desktop header's "More" (DSA-89): a popover of menu items
 * (`parts/ItemMenu`).
 */
async function overflowAction(page: Page, name: string) {
  await page
    .getByRole("banner")
    .getByRole("button", { name: "More", exact: true })
    .click();
  await menuEntry(page.getByTestId("item-menu"), name).click();
}

test("the Edit item sheet saves an attribute over the item (D24)", async ({
  primary,
}) => {
  await primary.goto(`/teas/${teaId}`);
  await overflowAction(primary, "Edit details");
  // D24 (H-54): Edit is a sheet over the item, not a trip to /edit.
  const sheet = primary.getByRole("dialog", { name: "Edit item" });
  await expect(sheet).toBeVisible();
  await expect(primary).toHaveURL(new RegExp(`/teas/${teaId}$`));

  // F-104: the sheet keeps the short set (name, maker, category, form,
  // region, year, country); steeping lives on the full Edit details page.
  await expect(sheet.getByLabel("Steeping Temperature")).toHaveCount(0);
  const region = sheet.getByLabel("Region", { exact: true });
  await expect(region).toHaveValue("", { timeout: 20_000 });
  await region.fill("Uji");
  await sheet.getByRole("button", { name: "Save" }).click();

  // Save closes the sheet; the page stays on the item.
  await expect(sheet).toBeHidden({ timeout: 20_000 });
  await expect(primary).toHaveURL(new RegExp(`/teas/${teaId}$`));
  await expect(
    primary.getByTestId("item-facts").getByText(/Uji/).first(),
  ).toBeVisible({ timeout: 20_000 });
});

test("an item id at the cellar URL redirects to its one bottle (decision 1)", async ({
  primary,
}) => {
  await primary.goto(`/cellars/${cellarId}/teas/${teaId}`);
  await expect(primary).toHaveURL(
    new RegExp(`/cellars/${cellarId}/teas/${bottleId}$`),
  );
});

test("the bottle URL is the item page with that bottle selected: pour it (which opens it), log and check in from it, delete it", async ({
  primary,
}) => {
  const noise = watch(primary);
  await primary.goto(`/cellars/${cellarId}/teas/${bottleId}`);
  await expect(primary.getByRole("heading", { name: teaName })).toBeVisible();
  // The same page: the taste header is here too. "Located in" is gone
  // (F-105/F-106, FR-12): the bottle block names the cellar.
  await expect(
    primary.getByRole("navigation", { name: "Ratings" }),
  ).toBeVisible();
  await expect(
    primary.getByRole("heading", { name: "Located in", exact: true }),
  ).toHaveCount(0);
  // The bottle block (bottle #857, RA-14): the selected bottle's row is
  // "This bag", sealed, with Open one as its one ghost act.
  const bottles = primary.getByRole("region", { name: "In your cellar" });
  await expect(
    // 0f5afdad: the row is named "This bag, added Dec 8. Dates, price, …";
    // the block's own heading says Sealed.
    bottles.getByRole("button", { name: /^This \w+, added\b/ }),
  ).toBeVisible();
  await expect(bottles).toContainText("Sealed");

  // Open one, then the open row's act is Steep… (X03: the sheet opens, logs
  // and sets the level in one action).
  let friendsReads = 0;
  primary.on("request", (request) => {
    if (request.postData()?.includes("ItemFriendsCheckIns")) friendsReads += 1;
  });
  await bottles.getByRole("button", { name: "Open one" }).click();
  const steep = bottles.getByRole("button", { name: /^Steep…$/ });
  await expect(steep).toBeVisible({ timeout: 20_000 });
  // A write re-reads the logs once. It used to do so thousands of times, until
  // the page's own refresh could not land.
  expect(friendsReads).toBeLessThan(5);
  await steep.click();
  // The sheet is the tea's own word ("Steep"); a preset is an option row.
  const sheet = primary.getByRole("dialog", { name: "Steep" });
  await sheet.getByRole("radio", { name: /^Cup/ }).click();
  await sheet.getByRole("button", { name: "Steep 3 g" }).click();
  await expect(primary.getByText("Steeped and checked in")).toBeVisible({
    timeout: 20_000,
  });

  // Check in, the block's one logging verb, for the lead bottle (O-1).
  await bottles.getByRole("button", { name: "Check in", exact: true }).click();
  await primary
    .getByRole("dialog", { name: "Check in" })
    .getByRole("button", { name: "Check in" })
    .click();
  const log = primary.getByRole("region", { name: "Your log" });
  await expect(
    log.locator('[data-slot="drink-log-entry"]').first(),
  ).toBeVisible({ timeout: 20_000 });

  // Marked finished and undone: the same open bag, no check-in of its own.
  await overflowAction(primary, "Mark finished");
  await expect(
    bottles.getByRole("button", { name: "Put this bag back" }),
  ).toBeVisible({
    timeout: 20_000,
  });
  // Its own toast's Undo: the check-in's may still be up.
  await primary
    .getByRole("listitem")
    .filter({ hasText: "Marked finished" })
    .getByRole("button", { name: /^Undo/ })
    .click();
  await expect(steep).toBeVisible({ timeout: 20_000 });

  // Removed at once, with Undo in the toast instead of a question (OWNER-4).
  await overflowAction(primary, "Remove, added by mistake");
  await expect(primary).toHaveURL(new RegExp(`/cellars/${cellarId}/items$`), {
    timeout: 20_000,
  });
  expect(noise.pageErrors).toEqual([]);
});

test("the log outlives the bottle: the item page still lists it", async ({
  primary,
}) => {
  await primary.goto(`/teas/${teaId}`);
  const log = primary.locator("section", {
    has: primary.getByRole("heading", { name: "Your log" }),
  });
  await expect(
    log.locator('[data-slot="drink-log-entry"]').first(),
  ).toBeVisible({ timeout: 20_000 });
  // …and the bag is gone from the bottle block: it lists no bottle to act on.
  const bags = primary.getByRole("region", { name: "In your cellar" });
  await expect(bags.locator('[data-slot="your-bottle"]')).toHaveCount(0);
  await expect(bags.getByRole("button", { name: /^Steep…$/ })).toHaveCount(0);
});
