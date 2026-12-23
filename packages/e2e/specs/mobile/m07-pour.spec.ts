import { createCellar, unique } from "../../fixtures/data.ts";
import { deleteCellarWithContents } from "../../fixtures/db.ts";
import { edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql } from "../../fixtures/test.ts";

/**
 * X03 · the Pour sheet, at 390x844 with a thumb.
 *
 * One sealed tea in a fresh private cellar, and a tier list it sits on in
 * Good:
 *
 * 1. The bottle URL (X09's item page with that bottle selected) offers Pour
 *    **before** the bottle is opened, as the ActionBar's primary inside the
 *    viewport. Dragging the liquid moves the level (a
 *    slider); a preset sets it exactly; the pour logs a drink, opens the
 *    bottle and sets the level in one tap; the toast's Undo seals it again
 *    and takes the log back.
 * 2. The last pour asks "Finished?" in the sheet; Finished empties the
 *    bottle (N13a's toast), then the sheet asks for the item's rating (the
 *    review) and offers the band that rating reads as on the tier list.
 *
 * Teas, because `createItem` writes a tea without the onboarding flow.
 * Items have no delete, so the tea (and the review step 2 gives it) outlive
 * the run; the cellar, its bottle, its logs and the tier list do not. No
 * places are created.
 */
test.describe.configure({ mode: "serial" });

let api: Gql;
let cellarId: string | undefined;
let tierListId: string | undefined;
let bottleId: string;
let teaId: string;
const teaName = unique("E2 Pour Tea");
const listName = unique("E2 Pour List");

test.beforeAll(async () => {
  api = await Gql.forAccount("primary");
  cellarId = await createCellar(api, unique("E2 Pour Cellar"), "PRIVATE");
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
    { id: crypto.randomUUID(), input: { name: teaName, tea: { category } } },
  );
  expect(
    created.createItem.__typename,
    JSON.stringify(created.createItem),
  ).toBe("MutationCreateItemSuccess");
  teaId = created.createItem.data.id;

  bottleId = crypto.randomUUID();
  const added = await api.query(
    `mutation A($cellarId: ID!, $input: AddCellarItemInput!) {
       addItemToCellar(cellarId: $cellarId, input: $input) {
         __typename ... on CellarItem { id } ... on Error { message }
       }
     }`,
    {
      cellarId,
      input: { cellarItemId: bottleId, item: { id: teaId, type: "TEA" } },
    },
  );
  expect(added.addItemToCellar.__typename).toBe("CellarItem");

  const list = await api.query(
    `mutation T($input: CreateTierListInput!) {
       createTierList(input: $input) { __typename ... on TierList { id } ... on Error { message } }
     }`,
    { input: { name: listName, privacy: "PRIVATE", listType: "tea" } },
  );
  expect(list.createTierList.__typename).toBe("TierList");
  tierListId = list.createTierList.id;
  const entry = await api.query(
    `mutation E($id: ID!, $input: AddTierListItemInput!) {
       addTierListItem(tierListId: $id, input: $input) { __typename }
     }`,
    { id: tierListId, input: { entry: { id: teaId, type: "TEA" }, band: 3 } },
  );
  expect(entry.addTierListItem.__typename).toBe("TierListItem");
});

test.afterAll(async () => {
  try {
    if (tierListId !== undefined) {
      await api.query(
        `mutation D($id: ID!) { deleteTierList(tierListId: $id) { __typename } }`,
        { id: tierListId },
      );
    }
  } finally {
    // The cellar, its bottle and the logs poured from it.
    if (cellarId !== undefined) deleteCellarWithContents(cellarId);
    await api.dispose();
  }
});

/** The tea's band on the test's list. */
const bandOnList = async (): Promise<number | undefined> => {
  const data = await api.query(
    `query L($id: ID!) { item(type: TEA, id: $id) { __typename
       ... on QueryItemSuccess { data {
         tierListEntries(first: 10) { edges { node { band tierList { id } } } } } } } }`,
    { id: teaId },
  );
  return (
    data.item.data.tierListEntries.edges as {
      node: { band: number; tierList: { id: string } | null };
    }[]
  ).find((edge) => edge.node.tierList?.id === tierListId)?.node.band;
};

const bottleState = async () => {
  const data = await api.query(
    `query B($cellarId: ID!, $id: ID!) {
       cellar(id: $cellarId) { __typename ... on Cellar {
         item(id: $id) { openAt emptyAt percentageRemaining } } }
     }`,
    { cellarId, id: bottleId },
  );
  return data.cellar.item as {
    openAt: string | null;
    emptyAt: string | null;
    percentageRemaining: number;
  };
};

test("a sealed bottle: Open one, then Steep…, and Undo takes the pour back", async ({
  page,
  noise,
}) => {
  // Drink tonight's link: a sealed bottle's Open one waits, focused, for the
  // tap, and the address drops the request.
  await page.goto(`/cellars/${cellarId}/teas/${bottleId}?act=pour`);
  await expect(page.getByRole("heading", { name: teaName })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "In your cellar" })
      .getByRole("button", { name: "Open one" }),
  ).toBeFocused({ timeout: 20_000 });
  await expect(page).toHaveURL(new RegExp(`/teas/${bottleId}$`));
  expect((await bottleState()).openAt).toBeNull();

  // The bottle block (RA-14, Cellars-Pour): a sealed bottle's row offers
  // Open one; once open, its ghost act is Steep… (Pour… for a bottle).
  const block = page.getByRole("region", { name: "In your cellar" });
  const openOne = block.getByRole("button", { name: "Open one" });
  await openOne.scrollIntoViewIfNeeded();
  await expect(openOne).toBeVisible({ timeout: 20_000 });
  await expect(block.getByRole("button", { name: /^Steep…$/ })).toHaveCount(0);
  await openOne.click();
  await expect
    .poll(async () => (await bottleState()).openAt, { timeout: 20_000 })
    .not.toBeNull();

  const pour = block.getByRole("button", { name: /^Steep…$/ });
  await pour.scrollIntoViewIfNeeded();
  await expect(pour).toBeVisible({ timeout: 20_000 });
  const viewport = page.viewportSize();
  expect((await edgesOf(pour)).bottom).toBeLessThanOrEqual(
    viewport?.height ?? 844,
  );

  await pour.click();
  const sheet = page.getByRole("dialog", { name: "Steep" });
  await expect(sheet).toBeVisible();
  const level = sheet.getByRole("slider", { name: "Level after this pour" });
  // A pot of tea is 8 g of a 100 g bag.
  await expect(level).toHaveAttribute("aria-valuenow", "92");

  // The level is a slider (Q-63): drag its thumb along the track. The sheet
  // slides up from below the screen as it opens, so measure the track once
  // it is on screen and has stopped moving — measured mid-slide, the drag
  // lands on the overlay and closes the sheet instead.
  const track = sheet.locator('[data-slot="pour-level"]');
  let settled = await track.boundingBox();
  await expect
    .poll(async () => {
      const now = await track.boundingBox();
      const still =
        now !== null &&
        settled !== null &&
        now.y === settled.y &&
        now.y + now.height <= (viewport?.height ?? 844);
      settled = now;
      return still;
    })
    .toBe(true);
  const box = await track.boundingBox();
  const thumb = await level.boundingBox();
  expect(box, "the slider is drawn").not.toBeNull();
  if (box !== null && thumb !== null) {
    const y = thumb.y + thumb.height / 2;
    await page.mouse.move(thumb.x + thumb.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 6 });
    await page.mouse.up();
  }
  await expect
    .poll(async () => Number(await level.getAttribute("aria-valuenow")))
    .toBeLessThan(80);

  // A preset puts it exactly: a cup is 3 g (an option row, a radio).
  await sheet.getByRole("radio", { name: /^Cup/ }).click();
  await expect(level).toHaveAttribute("aria-valuenow", "97");
  const submit = sheet.getByRole("button", { name: "Steep 3 g" });
  await expect
    .poll(async () => (await edgesOf(submit)).bottom, { timeout: 5_000 })
    .toBeLessThanOrEqual(viewport?.height ?? 844);
  await submit.click();

  await expect(page.getByText("Steeped and checked in")).toBeVisible({
    timeout: 20_000,
  });
  await expect
    .poll(async () => (await bottleState()).percentageRemaining)
    .toBe(97);
  // The pour logged the drink: it is in "Your log".
  const log = page
    .getByRole("region", { name: "Your log" })
    .getByRole("listitem");
  await expect(log).toHaveCount(1, { timeout: 20_000 });

  // Undo the pour: the log goes and the level comes back; the bottle stays
  // open (Open one was its own step, with its own Undo).
  await page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Steeped and checked in" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect
    .poll(async () => (await bottleState()).percentageRemaining, {
      timeout: 20_000,
    })
    .toBe(100);
  await expect(log).toHaveCount(0, { timeout: 20_000 });

  expect(noise.pageErrors).toEqual([]);
});

test("the last pour: Finished, then the rating, then the band it reads as", async ({
  page,
  noise,
}) => {
  // A bottle with a little left.
  const set = await api.query(
    `mutation U($cellarId: ID!, $id: ID!, $input: UpdateCellarItemInput!) {
       updateCellarItem(cellarId: $cellarId, cellarItemId: $id, input: $input) { __typename }
     }`,
    {
      cellarId,
      id: bottleId,
      input: { percentageRemaining: 6, openAt: new Date().toISOString() },
    },
  );
  expect(set.updateCellarItem.__typename).toBe("CellarItem");

  await page.goto(`/cellars/${cellarId}/teas/${bottleId}`);
  // The open bottle's ghost act in the block (bottle #857, RA-14).
  await page
    .getByRole("region", { name: "In your cellar" })
    .getByRole("button", { name: /^Steep…$/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "Steep" });
  await sheet.getByRole("radio", { name: /^The rest/ }).click();
  await sheet.getByRole("button", { name: "Steep the last of it" }).click();

  // F-110 (fix-itempour #901): the sheet closes and the bottle block asks
  // "Finished it?" in the card, with Not yet and Finished.
  const block = page.getByRole("region", { name: "In your cellar" });
  await expect(block).toContainText("Finished it?", { timeout: 20_000 });
  const last = block.locator('[data-slot="finish-ask"]');
  await expect(last.getByRole("button", { name: "Not yet" })).toBeVisible();
  await last.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(
    page.getByText("Finished. Moved out of the cellar."),
  ).toBeVisible({ timeout: 20_000 });

  const rate = page.getByRole("dialog", { name: "How was it?" });
  await expect(rate).toBeVisible({ timeout: 20_000 });
  // Leftovers 3: the "Finished" Undo toast sits above the open sheet (M5's
  // `--sheet-inset`), so it never covers the sheet's action area. Measure
  // both while the toast is still showing — it stays five seconds
  // (UNDO_TOAST_MS), so before anything else.
  const finished = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Finished. Moved out of the cellar." });
  const save = rate.getByRole("button", { name: /^Save/ });
  await expect(page.locator("html[data-sheet-open]")).toHaveCount(1);
  await expect(finished).toBeVisible();
  const [toastBox, saveBox] = await Promise.all([
    finished.boundingBox({ timeout: 2_000 }),
    save.boundingBox({ timeout: 2_000 }),
  ]);
  // Save stays disabled until there is a score. The stars are
  // visually-hidden radios: pick one as a keyboard does.
  const four = rate.getByRole("radio", { name: /^4\.5 stars/ });
  await four.focus();
  await page.keyboard.press("Space");
  await expect(four).toBeChecked();
  // Save takes a hit-tested tap (a trial click fails when another element
  // would receive it).
  await expect(save).toHaveAccessibleName("Save 4.5");
  await save.click({ trial: true });
  expect(toastBox, "the toast has a box").not.toBeNull();
  expect(saveBox, "Save has a box").not.toBeNull();
  if (toastBox !== null && saveBox !== null) {
    const overlaps =
      toastBox.x < saveBox.x + saveBox.width &&
      saveBox.x < toastBox.x + toastBox.width &&
      toastBox.y < saveBox.y + saveBox.height &&
      saveBox.y < toastBox.y + toastBox.height;
    expect(overlaps, "the toast covers the rating sheet's Save").toBe(false);
  }
  await save.click();

  // F2b's band sheet for the list it is on, showing where it really sits
  // (ruling 3): its title is the drink, its header the rank, band and list.
  const bands = page.getByRole("dialog", { name: teaName });
  await expect(bands).toBeVisible({ timeout: 20_000 });
  await expect(bands.getByText(`#1 · Good · ${listName}`)).toBeVisible();
  await expect(bands.getByRole("radio", { name: /^Good/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await bands.getByRole("radio", { name: /^Outstanding/ }).click();
  const moved = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: `Moved to Outstanding · #1 · ${teaName}` });
  await expect(moved).toBeVisible({ timeout: 20_000 });
  await expect(bands).toBeHidden();
  await expect.poll(bandOnList, { timeout: 20_000 }).toBe(5);

  // The toast's Undo takes back this move, through the list's history.
  await moved.getByRole("button", { name: "Undo" }).click();
  await expect.poll(bandOnList, { timeout: 20_000 }).toBe(3);

  const state = await bottleState();
  expect(state.emptyAt, "the bottle is finished").not.toBeNull();
  const review = await api.query(
    `query R($id: ID!) { item(type: TEA, id: $id) { __typename
       ... on QueryItemSuccess { data { myReview { score }
         tierListEntries(first: 10) { edges { node { band tierList { id } } } } } } } }`,
    { id: teaId },
  );
  expect(review.item.data.myReview?.score).toBe(4.5);

  expect(noise.pageErrors).toEqual([]);
});
