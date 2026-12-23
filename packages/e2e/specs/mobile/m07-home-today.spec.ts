import type { Page } from "@playwright/test";
import {
  createCellar,
  ensureFriends,
  ensureNotFriends,
  friendIds,
  unique,
} from "../../fixtures/data.ts";
import { backdateOpened, deleteCellarWithContents } from "../../fixtures/db.ts";
import { bottomNav, expect, test } from "../../fixtures/mobile.ts";
import { Gql, settleNetwork, visibleOnly } from "../../fixtures/test.ts";

/**
 * X10 · Home "Today" at 390x844, on touch.
 *
 * - `/` is Home: one h1, a search pill that opens the full-screen search
 *   sheet (no tab bar there), whose Close comes back; a second tap on the
 *   Home tab scrolls to the top, and at the top does nothing (L14).
 * - Open: the rail of open bottles as cellar tiles; the one past its style's
 *   window (D29) leads with "Past its best", the fresh one reads
 *   "Open · n%". No Pour in a tile's foot (CROSS-LOT).
 * - Drink soon is sealed only (L02): a sealed bottle whose own drink-by date
 *   is a month away, "Sealed · your date: drink by <Mon YYYY>", with Open,
 *   at least 44x44 (L27), which opens it at once with Undo.
 * - The bottle count and Open's See all are doors to All bottles.
 * - Drink tonight: the row opens its sheet; "Not tonight" puts one drink away,
 *   Undo brings it back, and a skip is still there after a reload.
 * - Friends: a friend's rating reads as a sentence in an activity card, the
 *   Ranked chip narrows it away, and a friend's PRIVATE list never shows.
 * - `/discoveries` and `/map/scans` land on Home's inbox.
 *
 * Fixtures: one cellar of two teas (teas, because `createItem` writes one
 * without the onboarding flow), one opened now and one backdated 800 days
 * open; a third tea the friend (test2) rates, and a PRIVATE list of theirs
 * ranking it. The cellar goes afterwards; items and the review outlive the
 * run, as every spec's do. The friendship is put back as it was found.
 * No places are created.
 */
test.describe.configure({ mode: "serial" });

const prefix = unique("E2 Home");
const names = {
  fresh: `${prefix} Fresh Tea`,
  stale: `${prefix} Stale Tea`,
  sealed: `${prefix} Sealed Tea`,
  rated: `${prefix} Rated Tea`,
};
const secretList = `${prefix} Secret List`;

let cellarId: string | undefined;
let secretListId: string | undefined;
let wereFriends = true;
let friendId = "";

const createTea = async (api: Gql, name: string, category: string) => {
  const created = await api.query(
    `mutation C($input: CreateItemInput!, $id: ID) {
       createItem(type: TEA, itemId: $id, input: $input) {
         __typename
         ... on MutationCreateItemSuccess { data { id } }
         ... on Error { message }
       }
     }`,
    { id: crypto.randomUUID(), input: { name, tea: { category } } },
  );
  expect(created.createItem.__typename, JSON.stringify(created)).toBe(
    "MutationCreateItemSuccess",
  );
  return created.createItem.data.id as string;
};

const addBottle = async (api: Gql, cellar: string, itemId: string) => {
  const added = await api.query(
    `mutation A($cellarId: ID!, $input: AddCellarItemInput!) {
       addItemToCellar(cellarId: $cellarId, input: $input) {
         __typename ... on CellarItem { id } ... on Error { message }
       }
     }`,
    {
      cellarId: cellar,
      input: {
        cellarItemId: crypto.randomUUID(),
        item: { id: itemId, type: "TEA" },
      },
    },
  );
  expect(added.addItemToCellar.__typename).toBe("CellarItem");
  const bottleId = added.addItemToCellar.id as string;
  const opened = await api.query(
    `mutation O($cellarId: ID!, $id: ID!) {
       openCellarItem(cellarId: $cellarId, cellarItemId: $id) {
         __typename ... on Error { message }
       }
     }`,
    { cellarId: cellar, id: bottleId },
  );
  expect(opened.openCellarItem.__typename).toBe("CellarItem");
  return bottleId;
};

/** L02: a sealed bottle with the owner's own drink-by date. */
const addSealedBottle = async (
  api: Gql,
  cellar: string,
  itemId: string,
  drinkUntil: string,
) => {
  const added = await api.query(
    `mutation A($cellarId: ID!, $input: AddCellarItemInput!) {
       addItemToCellar(cellarId: $cellarId, input: $input) {
         __typename ... on CellarItem { id drinkUntil } ... on Error { message }
       }
     }`,
    {
      cellarId: cellar,
      input: {
        cellarItemId: crypto.randomUUID(),
        item: { id: itemId, type: "TEA" },
        drinkUntil,
      },
    },
  );
  expect(added.addItemToCellar.__typename, JSON.stringify(added)).toBe(
    "CellarItem",
  );
  expect(added.addItemToCellar.drinkUntil).toBe(drinkUntil);
};

/** A month from today, as `yyyy-mm-dd` and as Drink soon prints it. */
const inAMonth = (() => {
  const d = new Date(Date.now() + 30 * 86_400_000);
  const iso = d.toISOString().slice(0, 10);
  const month = d.toLocaleString("en", { month: "short", timeZone: "UTC" });
  return { iso, label: `${month} ${d.getUTCFullYear()}` };
})();

test.beforeAll(async () => {
  const api = await Gql.forAccount("primary");
  const api2 = await Gql.forAccount("secondary");
  try {
    const ref = await api.query(
      `query { referenceData(kind: TEA_CATEGORY, first: 20) {
         __typename ... on ReferenceRowConnection { edges { node { value } } }
       } }`,
    );
    const categories: string[] = ref.referenceData.edges.map(
      (edge: { node: { value: string } }) => edge.node.value,
    );
    // Any category the table knows; 800 days is past every tea's window.
    const category = categories.find((c) => c === "green") ?? categories[0];
    expect(category, "no tea categories seeded").toBeTruthy();
    if (category === undefined) return;

    cellarId = await createCellar(api, unique("E2 Home Cellar"), "PRIVATE");
    await addBottle(api, cellarId, await createTea(api, names.fresh, category));
    const stale = await addBottle(
      api,
      cellarId,
      await createTea(api, names.stale, category),
    );
    backdateOpened(stale, 800);
    await addSealedBottle(
      api,
      cellarId,
      await createTea(api, names.sealed, category),
      inAMonth.iso,
    );

    const me = (await api.query("query { me { id } }")).me.id as string;
    friendId = (await api2.query("query { me { id } }")).me.id as string;
    wereFriends = (await friendIds(api)).includes(friendId);
    await ensureFriends(api, api2, me, friendId);

    const rated = await createTea(api2, names.rated, category);
    const review = await api2.query(
      `mutation R($itemId: ID!) {
         addItemReview(itemId: $itemId, type: TEA, input: { score: 4.5 }) {
           __typename ... on Error { message }
         }
       }`,
      { itemId: rated },
    );
    expect(review.addItemReview.__typename).toBe("ItemReview");
    const list = await api2.query(
      `mutation T($input: CreateTierListInput!) {
         createTierList(input: $input) { __typename ... on TierList { id } }
       }`,
      { input: { name: secretList, privacy: "PRIVATE", listType: "tea" } },
    );
    secretListId = list.createTierList.id;
    await api2.query(
      `mutation A($id: ID!, $input: AddTierListItemInput!) {
         addTierListItem(tierListId: $id, input: $input) { __typename }
       }`,
      {
        id: secretListId,
        input: { entry: { id: rated, type: "TEA" }, band: 4 },
      },
    );
  } finally {
    await api.dispose();
    await api2.dispose();
  }
});

test.afterAll(async () => {
  if (cellarId !== undefined) deleteCellarWithContents(cellarId);
  const api = await Gql.forAccount("primary");
  const api2 = await Gql.forAccount("secondary");
  try {
    if (secretListId !== undefined) {
      await api2.query(
        `mutation D($id: ID!) { deleteTierList(tierListId: $id) { __typename } }`,
        { id: secretListId },
      );
    }
    if (!wereFriends && friendId !== "") await ensureNotFriends(api, friendId);
  } finally {
    await api.dispose();
    await api2.dispose();
  }
});

const HOME_URL = /^https?:\/\/[^/]+\/(?:[?#].*)?$/;
const searchField = (page: Page) =>
  page.getByRole("link", { name: "Search items, places, lists" });

test("/ is Home: one h1, and its search field opens the search sheet and comes back", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const nav = await bottomNav(page);
  await expect(
    nav.getByRole("link", { name: "Home", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  await searchField(page).tap();
  await expect(page).toHaveURL(/\/search$/);
  await expect(
    page.getByRole("heading", { name: "Search", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("searchbox").first()).toBeVisible();
  // FR-2: the tab bar shows on /search, and the Close control is gone.
  await expect(page.locator('nav[data-slot="tab-bar"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Close search" })).toHaveCount(
    0,
  );

  await page.goBack();
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.locator('nav[data-slot="tab-bar"]')).toBeVisible();
});

test("tapping Home on Home scrolls to the top, and at the top does nothing (L14)", async ({
  page,
}) => {
  await page.goto("/");
  const nav = await bottomNav(page);
  await settleNetwork(page);
  const home = nav.getByRole("link", { name: "Home", exact: true });
  const scroller = page.locator("[data-app-scroller]");
  const top = () => scroller.evaluate((el) => el.scrollTop);
  await scroller.evaluate((el) => el.scrollTo({ top: 300 }));
  await expect.poll(top).toBeGreaterThan(100);
  await home.tap();
  await expect.poll(top).toBe(0);
  await expect(page).toHaveURL(HOME_URL);

  await home.tap();
  await settleNetwork(page);
  await expect(page).toHaveURL(HOME_URL);
  expect(await top()).toBe(0);
  await expect(page.locator("input:focus, textarea:focus")).toHaveCount(0);
});

test("Open: past its best leads the rail, the fresh bottle shows its level, no Pour", async ({
  page,
}) => {
  await page.goto("/");
  // B25: a streamed segment's hidden twin can match for a moment.
  const tiles = visibleOnly(page.locator('[data-slot="open-bottle"]'));
  const stale = tiles.filter({ hasText: names.stale });
  const fresh = tiles.filter({ hasText: names.fresh });
  await expect(fresh).toBeVisible({ timeout: 20_000 });
  await expect(fresh).toContainText(/Open · \d+%/);
  await expect(stale).toContainText("Past its best");
  await expect(stale).toHaveAttribute("data-past", "true");
  // Past its best comes first.
  const texts = await tiles.allTextContents();
  expect(texts.findIndex((t) => t.includes(names.stale))).toBeLessThan(
    texts.findIndex((t) => t.includes(names.fresh)),
  );
  // The tile is a link to the bottle; nothing in its foot pours.
  await expect(fresh.getByRole("link", { name: names.fresh })).toBeVisible();
  await expect(fresh.getByRole("button", { name: /^Pour/ })).toHaveCount(0);
});

test("the count and Open's See all go to every bottle", async ({ page }) => {
  await page.goto("/");
  await expect(
    visibleOnly(page.locator('[data-slot="open-bottle"]')).first(),
  ).toBeVisible({ timeout: 20_000 });
  // With one cellar both go to that cellar instead.
  const count = visibleOnly(page.locator('[data-slot="home-count"]'));
  await expect(count).toHaveAttribute(
    "href",
    /^\/cellars\/(all|[0-9a-f-]+\/items)$/,
  );
  await expect(
    visibleOnly(page.getByRole("link", { name: "See all open items" })),
  ).toHaveAttribute("href", /^\/cellars\/(all|[0-9a-f-]+\/items)\?open=1$/);
  await count.tap();
  await expect(page).toHaveURL(/\/cellars\/(all|[0-9a-f-]+\/items)$/);
});

test("Drink tonight: Not tonight swaps one, Undo brings it back, a skip outlives a reload", async ({
  page,
}) => {
  const api = await Gql.forAccount("primary");
  const clear = () =>
    api.query("mutation { clearTonightSkips { __typename } }");
  try {
    await clear();
    await page.goto("/");
    const row = visibleOnly(page.locator('[data-slot="drink-tonight-row"]'));
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.tap();
    const sheet = page.getByRole("dialog", { name: "Drink tonight" });
    const picks = sheet.locator('[data-slot="tonight-pick"]');
    await expect(picks.first()).toBeVisible();
    // The sheet reads again as it opens, and keeps what is up in its place.
    await settleNetwork(page);
    const drink = picks.first().getByRole("link", { name: /^Drink this, / });
    const label = (await drink.getAttribute("aria-label")) ?? "";
    const name = label.replace("Drink this, ", "");
    await expect(drink).toHaveAttribute("href", /\?act=pour$/);
    const same = sheet.getByRole("link", { name: label, exact: true });
    const skip = sheet.getByRole("button", {
      name: `Not tonight, ${name}`,
      exact: true,
    });

    await skip.tap();
    await expect(sheet.getByRole("status")).toHaveText(
      "Skipped until tomorrow",
    );
    await expect(same).toHaveCount(0);
    await sheet.getByRole("button", { name: "Undo" }).tap();
    await expect(same).toHaveCount(1);

    await expect(sheet.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await settleNetwork(page);
    await skip.tap();
    await expect(same).toHaveCount(0);
    await settleNetwork(page);
    await page.reload();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.tap();
    await expect(sheet).toBeVisible();
    await settleNetwork(page);
    await expect(same).toHaveCount(0);
  } finally {
    await clear();
    await api.dispose();
  }
});

test("Drink soon lives on Cellars: a sealed bottle whose own date is close links to the bottle (L02)", async ({
  page,
}) => {
  // Drink soon left Home (W1-1, fix-home #886) for the Cellars index's
  // panel and its See all page, where each row is a link to the bottle and
  // takes no action (RA-17 (8)).
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Drink soon" })).toHaveCount(0);

  await page.goto("/cellars/drink-soon");
  // B25: the streamed segment's hidden twin is never counted.
  const rows = visibleOnly(page.locator('[data-kind="drink-soon"]'));
  const sealed = rows.filter({ hasText: names.sealed });
  await expect(sealed).toBeVisible({ timeout: 20_000 });
  await expect(sealed).toContainText(
    `Sealed · your date: drink by ${inAMonth.label}`,
  );
  // Sealed only: the opened teas are on Home's Open rail, not here.
  await expect(rows.filter({ hasText: names.stale })).toHaveCount(0);
  await expect(rows.filter({ hasText: names.fresh })).toHaveCount(0);
  await expect(sealed.getByRole("button")).toHaveCount(0);
  await sealed.getByRole("link").tap();
  await expect(page).toHaveURL(/\/cellars\/[^/]+\//);
});

test("Friends: a friend's rating reads as a sentence; their PRIVATE list never shows", async ({
  page,
}) => {
  // Home's feed is "Activity" (phase 5A, 9f989018): its rows are links that
  // read as a sentence, and its chips are whose activity (All · You ·
  // Friends). The kind chips (Rated, Ranked, …) live on its See all,
  // /activity (350bdd06).
  await page.goto("/");
  const feed = page.getByRole("region", { name: "Activity", exact: true });
  await expect(feed).toBeVisible({ timeout: 20_000 });
  const ratedName = new RegExp(`rated, ${names.rated}, their stars 4\\.5\\b`);
  const rated = feed.getByRole("link", { name: ratedName });
  await expect(rated).toBeVisible();
  await expect(
    feed.getByRole("img", { name: "Rated 4.5 out of 5" }).first(),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(secretList);
  // You keeps your own: the friend's rating steps out, Friends and All bring
  // it back.
  const whose = feed.getByRole("group", { name: "Whose activity" });
  await whose.getByRole("button", { name: "You", exact: true }).tap();
  await expect(rated).toHaveCount(0);
  await whose.getByRole("button", { name: "Friends", exact: true }).tap();
  await expect(rated).toBeVisible();
  await whose.getByRole("button", { name: "All", exact: true }).tap();
  await expect(rated).toBeVisible();

  // See all: the Ranked chip keeps lists only, so the rating steps out, and
  // Rated brings it back; the PRIVATE list never shows there either.
  await feed.getByRole("link", { name: "See all" }).tap();
  await expect(page).toHaveURL(/\/activity$/);
  const all = page.getByRole("link", { name: ratedName });
  await expect(all).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Ranked", exact: true }).tap();
  await expect(all).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(secretList);
  await page.getByRole("button", { name: "Rated", exact: true }).tap();
  await expect(all).toBeVisible();
});

test("/discoveries and the /map/scans list land on Home's inbox (D1)", async ({
  page,
}) => {
  for (const retired of ["/discoveries", "/map/scans"]) {
    await page.goto(retired);
    await expect(page, `${retired} did not land Home`).toHaveURL(
      /^https?:\/\/[^/]+\/#waiting$/,
    );
    await expect(searchField(page)).toBeVisible();
  }
});
