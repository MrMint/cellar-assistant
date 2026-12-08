import { createCellar, unique } from "../../fixtures/data.ts";
import { deleteCellarWithContents } from "../../fixtures/db.ts";
import { bottomNav, edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql } from "../../fixtures/test.ts";

/**
 * X09 · one item page, at 390×844 with a thumb.
 *
 * 1. The taste header's three cells (You · Friends · Everyone) fit the
 *    phone, and the page's controls — the bar's ⋯ disc over the photo, Want
 *    to try and the heart by the name, and the open row's Check in — are 44
 *    pt targets with nothing clipped. There is no bottom bar any more
 *    (Cellars-Bottles 01).
 * 2. "Your bottles": Pour is X03's Pour sheet (a cup moves the level and
 *    logs the drink in one tap), and the row's Log opens "Log a drink" for
 *    that bottle.
 * 3. The bottle URL is the same page with that bottle selected, its row open
 *    with Check in, and ⋯ ends with Delete this bottle.
 *
 * Creates one cellar (deleted after) and one tea; no places.
 */
test.describe.configure({ mode: "serial" });

let api: Gql;
let cellarId: string | undefined;
let cellarName: string;
let teaId: string;
let teaName: string;
let bottleId: string;

test.beforeAll(async () => {
  api = await Gql.forAccount("primary");
  cellarName = unique("E2 Item Cellar");
  cellarId = await createCellar(api, cellarName, "PRIVATE");
  const ref = await api.query(
    `query { referenceData(kind: TEA_CATEGORY, first: 1) {
       __typename ... on ReferenceRowConnection { edges { node { value } } }
     } }`,
  );
  const category = ref.referenceData.edges[0]?.node.value;
  expect(category, "no tea categories seeded").toBeTruthy();

  teaName = unique("E2 Item Tea");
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
        description: "An e2e tea for the item page.",
        tea: { category, steepingTemperature: "80°C" },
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
        openAt: new Date().toISOString(),
      },
    },
  );
  expect(added.addItemToCellar.__typename).toBe("CellarItem");
  bottleId = added.addItemToCellar.id;
});

test.afterAll(async () => {
  // Leave no logs behind on the shared account; the cellar takes its bottle.
  const data = await api.query(
    `query Mine($id: ID!) {
       item(type: TEA, id: $id) {
         __typename
         ... on QueryItemSuccess { data { checkIns(first: 50, scope: MINE) { edges { node { id } } } } }
       }
     }`,
    { id: teaId },
  );
  for (const edge of data.item?.data?.checkIns.edges ?? []) {
    await api.query(
      `mutation D($id: ID!) { deleteDrinkLog(id: $id) { __typename } }`,
      { id: edge.node.id },
    );
  }
  if (cellarId !== undefined) deleteCellarWithContents(cellarId);
  await api.dispose();
});

test("the taste header and the page's controls fit the phone, with no bottom bar", async ({
  page,
  noise,
}) => {
  await page.goto(`/teas/${teaId}`);
  await expect(page.getByRole("heading", { name: teaName })).toBeVisible();
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  const width = viewport?.width ?? 390;
  const height = viewport?.height ?? 844;

  // You · Friends · Everyone: three cells in a row, none clipped.
  const ratings = page.getByRole("navigation", { name: "Ratings" });
  // F-121 / F-151: a Friends cell no friend has filled, or an Everyone cell
  // that only repeats Friends, is dropped — so two cells or three.
  const cells = ratings.getByRole("link");
  await expect(cells.nth(0)).toHaveAccessibleName("You: Rate it");
  const count = await cells.count();
  expect(count).toBeGreaterThanOrEqual(2);
  expect(count).toBeLessThanOrEqual(3);
  const rows = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    const cell = cells.nth(index);
    const edges = await edgesOf(cell);
    rows.add(Math.round(edges.top));
    expect(edges.left).toBeGreaterThanOrEqual(0);
    expect(edges.right).toBeLessThanOrEqual(width);
    expect(edges.bottom - edges.top).toBeGreaterThanOrEqual(44);
  }
  expect(rows.size, "the three cells share one row").toBe(1);

  // No bottom bar; the ⋯ disc rides at the top, over the photo.
  await expect(page.getByRole("toolbar", { name: "Item actions" })).toHaveCount(
    0,
  );
  const more = await edgesOf(
    page.getByRole("button", { name: "More actions", exact: true }),
  );
  expect(more.top).toBeLessThan(height / 4);
  const tabs = await edgesOf(await bottomNav(page));
  expect(tabs.bottom).toBeLessThanOrEqual(height + 1);

  // Each control: a 44 pt target whose words are not clipped.
  // Want to try is a labelled button (CEL-70), offered only while nothing
  // says you have the tea (itempage #882); Check in is the bottle block's
  // and Your log's (the first is measured).
  const wantToTry = page.getByRole("button", {
    name: "Want to try",
    exact: true,
  });
  const offered = (await wantToTry.count()) > 0;
  for (const name of [
    "More actions",
    ...(offered ? ["Want to try"] : []),
    // Favorite, not Love (RA-9).
    `Favorite ${teaName}`,
    "Check in",
  ]) {
    const control = page.getByRole("button", { name, exact: true }).first();
    await control.scrollIntoViewIfNeeded();
    await expect(control, name).toBeVisible();
    const edges = await edgesOf(control);
    expect(edges.bottom - edges.top, name).toBeGreaterThanOrEqual(44);
    expect(edges.right - edges.left, name).toBeGreaterThanOrEqual(44);
    const clipped = await control.evaluate(
      (el) => el.scrollWidth > el.clientWidth + 1,
    );
    expect(clipped, `${name} is clipped`).toBe(false);
  }
  // No sideways scroll anywhere on the page.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(noise.pageErrors).toEqual([]);
});

test("In your cellar: Steep… is X03's sheet, Check in logs from the bottle", async ({
  page,
  noise,
}) => {
  await page.goto(`/teas/${teaId}`);
  // The bottle block (bottle #857, RA-14): no heading, a status line, a row
  // per bottle with one ghost act, and Check in the only logging verb.
  const bottles = page.getByRole("region", { name: "In your cellar" });
  await bottles.scrollIntoViewIfNeeded();
  await expect(bottles.getByText("100% left").first()).toBeVisible();

  // X03: open + log + level in one action — a cup of tea is 3 g of a 100 g
  // tin, so the level goes to 97 and the drink is logged from this bottle.
  await bottles.getByRole("button", { name: /^Steep…$/ }).click();
  // The sheet is the tea's own word, and a preset is an option row.
  const pour = page.getByRole("dialog", { name: "Steep" });
  await pour.getByRole("radio", { name: /^Cup/ }).click();
  await pour.getByRole("button", { name: "Steep 3 g" }).click();
  await expect(pour).toBeHidden({ timeout: 20_000 });
  await expect
    .poll(
      async () => {
        const data = await api.query(
          `query B($c: ID!, $b: ID!) { cellar(id: $c) { __typename ... on Cellar { item(id: $b) { percentageRemaining } } } }`,
          { c: cellarId, b: bottleId },
        );
        return data.cellar?.item?.percentageRemaining;
      },
      { timeout: 20_000 },
    )
    .toBe(97);
  await expect(bottles.getByText("97% left").first()).toBeVisible({
    timeout: 20_000,
  });

  // Check in opens the Check in sheet for the lead bottle (O-1).
  const sheet = page.getByRole("dialog", { name: "Check in" });
  await bottles.getByRole("button", { name: "Check in", exact: true }).click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Check in" }).click();

  const log = page.getByRole("region", { name: "Your log" });
  await expect(log.locator('[data-slot="drink-log-entry"]')).toHaveCount(2, {
    timeout: 20_000,
  });
  expect(noise.pageErrors).toEqual([]);
});

test("the bottle URL is this page with that bottle selected", async ({
  page,
  noise,
}) => {
  await page.goto(`/cellars/${cellarId}/teas/${bottleId}`);
  await expect(page.getByRole("heading", { name: teaName })).toBeVisible();
  // The bottle's URL backs out to its cellar (bottle #857).
  await expect(
    page.getByRole("button", { name: `Back to ${cellarName}` }),
  ).toBeVisible();
  // The bottle block marks the selected bottle as "This tin", with its
  // level, Check in and the open bottle's one ghost act, Steep….
  const bottles = page.getByRole("region", { name: "In your cellar" });
  await expect(
    // 0f5afdad: the row is named "This tin, opened …. Dates, price, …".
    bottles.getByRole("button", { name: /^This \w+, opened\b/ }),
  ).toBeVisible();
  await expect(bottles.getByText(/\d+% left/).first()).toBeVisible();
  await expect(
    bottles.getByRole("button", { name: "Check in", exact: true }),
  ).toBeVisible();
  await expect(bottles.getByRole("button", { name: /^Steep…$/ })).toBeVisible();
  // Delete this bottle is in ⋯, last.
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  const menu = page.getByTestId("item-menu");
  // dd5d426f: in the kind's own noun ("Delete this bag").
  await expect(
    menu.getByRole("button", { name: /^Delete this \w+$/ }),
  ).toBeVisible();
  const labels = (await menu.getByRole("button").allTextContents())
    .map((label) => label.trim())
    .filter((label) => label !== "");
  expect(labels.at(-1)).toMatch(/^Delete this \w+$/);
  expect(noise.pageErrors).toEqual([]);
});
