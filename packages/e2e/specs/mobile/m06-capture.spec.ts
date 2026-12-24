import { createCellar, unique } from "../../fixtures/data.ts";
import {
  deleteCellarWithContents,
  deleteTeas,
  teaIdsInCellar,
} from "../../fixtures/db.ts";
import { expect, stubCamera, test } from "../../fixtures/mobile.ts";
import { Gql } from "../../fixtures/test.ts";

/**
 * X05 · N21 — adding a bottle at 390x844, thumb-first.
 *
 * 1. The cellar's add page opens straight on the one camera (no type cards,
 *    no steps): a type picker that remembers, "Type it", and —
 *    after the draft is saved — the success sheet's "1 bag added", whose
 *    "Snap another" puts the camera back with the same type chosen.
 * 2. `/add` (no cellar pinned) defaults the draft card's "Into" row to the
 *    cellar last filed into.
 * 3. The item page's Add to Cellar is a sheet (cellar, quantity, "Already
 *    open?") and ends in a toast whose Undo takes the bottles back out.
 *
 * The camera is refused (`stubCamera`), so nothing is photographed and no
 * model is asked anything; the draft is typed. One cellar and one tea are
 * created through the API, one more tea by the typed draft; all of them are
 * removed afterwards (`deleteTeas`). No places are created.
 */

test.describe.configure({ mode: "serial" });

let cellarId = "";
let cellarName = "";
let teaId = "";
let teaName = "";

const bottlesIn = async (api: Gql, id: string): Promise<string[]> => {
  const data = await api.query(
    `query C($id: ID!) { cellar(id: $id) {
       __typename
       ... on Cellar { items(first: 50) { edges { node { id item { id name } } } } }
     } }`,
    { id },
  );
  return data.cellar.items.edges.map(
    (edge: { node: { item: { name: string } } }) => edge.node.item.name,
  );
};

test.beforeAll(async () => {
  const api = await Gql.forAccount("primary");
  try {
    cellarName = unique("E2 Capture");
    cellarId = await createCellar(api, cellarName, "PRIVATE");
    const ref = await api.query(
      `query { referenceData(kind: TEA_CATEGORY, first: 1) {
         __typename ... on ReferenceRowConnection { edges { node { value } } }
       } }`,
    );
    const category = ref.referenceData.edges[0]?.node.value;
    teaName = unique("E2 Capture Tea");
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
    teaId = created.createItem.data.id;
  } finally {
    await api.dispose();
  }
});

test.afterAll(() => {
  // Leftovers 7: the teas go too — the API-made one and the typed draft the
  // first test files, read off the cellar before its bottles are removed.
  const teas = new Set(cellarId === "" ? [] : teaIdsInCellar(cellarId));
  if (teaId !== "") teas.add(teaId);
  if (cellarId !== "") deleteCellarWithContents(cellarId);
  deleteTeas([...teas]);
});

test("the cellar's add page: one camera, a remembered type, a draft, 1 bag added", async ({
  page,
  context,
  noise,
}) => {
  test.setTimeout(150_000);
  await stubCamera(context, "denied");
  // The capture surface has no kind radios before typing any more (capture
  // #837, fix-capask #885): the kind comes from `?type=`, the remembered
  // one, or Wine, and the draft card shows it as a chip.
  await page.goto(`/cellars/${cellarId}/items/add?type=TEA`);

  await expect(
    page.getByRole("heading", { name: `Add to ${cellarName}` }),
  ).toBeVisible();
  // N04 holds: a refused camera still offers the library.
  await expect(
    page
      .getByRole("button", {
        name: /choose a photo|use a photo|choose from your photos|library/i,
      })
      .first(),
  ).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: "Type it" }).tap();
  const draft = page.locator('[data-slot="draft-card"]');
  await expect(draft).toBeVisible({ timeout: 45_000 });
  await expect(draft.getByText("Tea", { exact: true })).toBeVisible();

  const name = unique("E2 Capture Draft");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("combobox", { name: /Category/ }).tap();
  // The first option is "None", which clears the field (V2-5).
  await page.getByRole("option", { name: "Black", exact: true }).tap();
  await page
    .getByRole("main")
    .getByRole("button", { name: "Add a bag", exact: true })
    .tap();

  const sheet = page.getByRole("dialog", { name: "1 bag added" });
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await expect(sheet).toContainText(name);
  await expect(sheet).toContainText(`In ${cellarName}`);
  await expect(sheet.getByRole("button", { name: "View bag" })).toBeVisible();
  // A typed-in add offers "Add something else" (W-21); "Snap another" is after a photo.
  await sheet.getByRole("button", { name: "Add something else" }).tap();

  // Back on the camera, the type still Tea — the last used, remembered for
  // the next capture.
  await expect(page.getByRole("button", { name: "Type it" })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(window.localStorage.getItem("ca.capture.v1") ?? "{}")
            .itemType,
      ),
    )
    .toBe("TEA");

  const api = await Gql.forAccount("primary");
  try {
    expect(await bottlesIn(api, cellarId)).toContain(name);
  } finally {
    await api.dispose();
  }
  expect(noise.pageErrors).toEqual([]);
});

test("/add files into the home cellar, whatever was filed into last (FR-27)", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await stubCamera(context, "denied");
  // The home cellar is the viewer's oldest one that holds anything, else their
  // oldest (`home-cellar.ts`). The last one filed into, which is what /add once
  // opened on, is set here the way an older build stored it: it must lose.
  const api = await Gql.forAccount("primary");
  let home: { id: string; name: string } | undefined;
  try {
    const { me, myCellars } = await api.query(`query {
      me { id }
      myCellars(first: 100) { ... on CellarConnection { edges { node {
        id name createdById createdAt itemCount
      } } } }
    }`);
    const own = myCellars.edges
      .map((edge: any) => edge.node)
      .filter((node: any) => node.createdById === me.id)
      .sort((a: any, b: any) => (a.createdAt < b.createdAt ? -1 : 1));
    home = own.find((node: any) => node.itemCount > 0) ?? own[0];
  } finally {
    await api.dispose();
  }
  expect(
    home?.id,
    "the spec's own cellar is home: this proves nothing",
  ).not.toBe(cellarId);
  await page.goto(`/cellars/${cellarId}/items/add`);
  await page.evaluate((id) => {
    window.localStorage.setItem(
      "ca.capture.v1",
      JSON.stringify({ cellarId: id, itemType: "TEA" }),
    );
  }, cellarId);
  await page.goto("/add?mode=bottle");
  await page.getByRole("button", { name: "Type it" }).tap();
  const draft = page.locator('[data-slot="draft-card"]');
  await expect(draft).toBeVisible({ timeout: 45_000 });
  await expect(
    page.locator('[data-slot="cellar-picker"]'),
    "the draft card did not default to the home cellar",
  ).toHaveText(`Add to ${home?.name}`);
});

test("item page: Add to Cellar is a sheet, and Undo takes the bottles back out", async ({
  page,
  noise,
}) => {
  test.setTimeout(90_000);
  const api = await Gql.forAccount("primary");
  try {
    const before = (await bottlesIn(api, cellarId)).filter(
      (n) => n === teaName,
    );
    await page.goto(`/teas/${teaId}`);
    // The bottle block's own add, in the kind's noun ("No bags" · "Add a
    // bag"), opens the same sheet.
    await page.getByRole("button", { name: "Add a bag", exact: true }).tap();
    const sheet = page.getByRole("dialog", { name: /^Add to cellar$/i });
    await expect(sheet).toBeVisible();
    // The sheet opens on the home cellar (FR-27): a row that changes it, a
    // count row and Already open.
    await sheet.getByRole("button", { name: /^Into .+\. Change$/ }).tap();
    await page
      .getByRole("list", { name: "Cellars" })
      .getByRole("button", { name: cellarName })
      .tap();
    await expect(
      sheet.getByRole("button", { name: new RegExp(`^Into ${cellarName}`) }),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "One more" }).tap();
    await expect(sheet.getByRole("switch")).toBeVisible();
    await sheet.getByRole("button", { name: /^Add 2 \w+$/ }).tap();

    const toast = page.getByText(
      new RegExp(
        `^Added 2 \\w+ to ${cellarName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
      ),
    );
    await expect(toast).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(
        async () =>
          (await bottlesIn(api, cellarId)).filter((n) => n === teaName).length,
      )
      .toBe(before.length + 2);

    await page.getByRole("button", { name: "Undo" }).tap();
    await expect(page.getByText("Took back 2.")).toBeVisible({
      timeout: 20_000,
    });
    await expect
      .poll(
        async () =>
          (await bottlesIn(api, cellarId)).filter((n) => n === teaName).length,
      )
      .toBe(before.length);
  } finally {
    await api.dispose();
  }
  expect(noise.pageErrors).toEqual([]);
});
