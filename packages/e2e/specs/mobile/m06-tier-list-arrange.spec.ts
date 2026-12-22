import { eventually, unique } from "../../fixtures/data.ts";
import { bottomNav, edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql, openEditOrder } from "../../fixtures/test.ts";

/**
 * X23 / D4 / DECISIONS 41 at 390x844: a tier list is read-only until **Edit
 * order**, which puts the handles and a thumb-zone dock (Add entry, then
 * Move up one · Move down one · Move to band… · Done; Undo and Redo above them)
 * on screen; a removal (pick a row, Move to band…, Remove from list) lands
 * at once and its toast's Undo puts it back; the bar's Redo takes it out again; and a
 * fresh Edit order after a reload has nothing to undo (FR-8).
 *
 * Every assertion about the list's contents is read back through the API, so
 * a board that only changed in React state cannot pass. The list is created
 * through the API (a wine list seeded from the account's own cellars) and
 * deleted afterwards. No places are created.
 */
test.describe.configure({ mode: "serial" });

let tierListId: string | undefined;
/**
 * Set once the remove → Undo → Redo step has run to the end. The reload step
 * reads the history that step leaves, so without it there is nothing to
 * check: an account with one wine skips the step, and the one entry
 * `beforeAll` added would otherwise pass for "one entry left" and leave Undo
 * naming that add.
 */
let removedThenRedone = false;

type Entry = { id: string; band: number; name: string };

async function entries(api: Gql, id: string): Promise<Entry[]> {
  const data = await api.query(
    `query T($id: ID!) { tierList(id: $id) { __typename
       ... on TierList { items(first: 50) { edges { node { id band item { name } } } } } } }`,
    { id },
  );
  if (data.tierList.__typename !== "TierList") return [];
  return data.tierList.items.edges.map((e: any) => ({
    id: e.node.id,
    band: e.node.band,
    name: e.node.item?.name ?? e.node.id,
  }));
}

test.beforeAll(async () => {
  const api = await Gql.forAccount("primary");
  try {
    const created = await api.query(
      `mutation C($input: CreateTierListInput!) {
         createTierList(input: $input) { __typename ... on TierList { id } ... on Error { message } }
       }`,
      {
        input: {
          name: unique("E2 Mobile Arrange"),
          privacy: "PRIVATE",
          listType: "wine",
        },
      },
    );
    if (created.createTierList.__typename !== "TierList") {
      throw new Error(`createTierList: ${created.createTierList.message}`);
    }
    tierListId = created.createTierList.id as string;

    const cellars = await api.query(
      `query { myCellars(first: 20) { __typename
         ... on CellarConnection { edges { node { items(first: 50) {
           edges { node { item { id type } } } } } } } } }`,
    );
    const wines = new Set<string>();
    for (const cellar of cellars.myCellars?.edges ?? []) {
      for (const row of cellar.node.items.edges) {
        if (row.node.item?.type === "WINE") wines.add(row.node.item.id);
      }
    }
    // An account whose cellars hold fewer than two wines (a fresh lane's
    // test@test.com holds one) tops up from the catalog, as 07-tier-lists
    // does; without two entries every step below would skip.
    if (wines.size < 2) {
      const found = await api.raw(
        `query { itemSearch(text: "wine", itemTypes: [WINE], limit: 5, first: 5) {
           __typename
           ... on ItemSearchConnection { edges { node { item { id } } } }
         } }`,
      );
      for (const edge of found.data?.itemSearch?.edges ?? []) {
        if (edge.node.item?.id) wines.add(edge.node.item.id);
      }
    }
    for (const wineId of Array.from(wines).slice(0, 2)) {
      await api.query(
        `mutation A($id: ID!, $input: AddTierListItemInput!) {
           addTierListItem(tierListId: $id, input: $input) { __typename }
         }`,
        {
          id: tierListId,
          input: { entry: { id: wineId, type: "WINE" }, band: 3 },
        },
      );
    }
  } finally {
    await api.dispose();
  }
});

test.afterAll(async () => {
  if (tierListId === undefined) return;
  const api = await Gql.forAccount("primary");
  try {
    await api.query(
      `mutation D($id: ID!) { deleteTierList(tierListId: $id) { __typename } }`,
      { id: tierListId },
    );
  } finally {
    await api.dispose();
  }
});

test("read-only until Edit order; the dock sits in the thumb zone above the tabs", async ({
  page,
}) => {
  const id = tierListId ?? "";
  const api = await Gql.forAccount("primary");
  const before = await entries(api, id);
  await api.dispose();
  test.skip(before.length < 2, "the account has fewer than two wines to rank");

  await page.goto(`/tier-lists/${id}`);
  // Edit order is in the Arrange sheet (listpage #846).
  const arrange = page.getByRole("button", { name: /^Arrange: / });
  await expect(arrange, "no Arrange for the owner").toBeVisible({
    timeout: 20_000,
  });
  // Read-only: no handles, no dock — and no padlock any more.
  await expect(page.locator('[aria-roledescription="sortable"]')).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: /^Reorder / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /editing$/ })).toHaveCount(0);

  await openEditOrder(page);
  const bar = page.getByRole("region", { name: "Rearranging" });
  await expect(bar).toBeVisible();
  await expect(page.locator('[aria-roledescription="sortable"]')).toHaveCount(
    2,
  );
  // The dock (TierListView "Rearranging"): Add a wine until a row is
  // picked, then the moves in its place. LISTS-14: Undo and Redo
  // are drawn, and wait for a move of this session (FR-8).
  for (const name of [/^Add a wine$/, /^Done$/]) {
    await expect(bar.getByRole("button", { name })).toBeVisible();
  }
  for (const name of [/^Undo/, /^Redo/]) {
    await expect(bar.getByRole("button", { name })).toBeDisabled();
  }
  // A row's button reads "<name>, #1 in <band>, …, tap to pick up".
  await page
    .getByRole("button", { name: /, tap to pick up$/ })
    .first()
    .tap();
  // F-91 (fix-tlook #906): the arrows are named as the board names them.
  for (const name of [/^Move up one$/, /^Move down one$/, /^Move to band…$/]) {
    await expect(bar.getByRole("button", { name })).toBeVisible();
  }
  const nav = await bottomNav(page);
  const barEdges = await edgesOf(bar);
  const navEdges = await edgesOf(nav);
  expect(
    barEdges.bottom,
    "the Arrange bar is under the tab bar",
  ).toBeLessThanOrEqual(navEdges.top + 1);
  expect(barEdges.bottom).toBeLessThanOrEqual(844);

  await bar.getByRole("button", { name: "Done" }).tap();
  await expect(bar).toBeHidden();
  await expect(page.getByRole("button", { name: /^Reorder / })).toHaveCount(0);
});

test("remove lands at once; the toast's Undo and the bar's Redo step the history", async ({
  page,
}) => {
  const id = tierListId ?? "";
  const api = await Gql.forAccount("primary");
  try {
    const before = await entries(api, id);
    test.skip(
      before.length < 2,
      "the account has fewer than two wines to rank",
    );

    await page.goto(`/tier-lists/${id}`);
    await openEditOrder(page);
    const handle = page.getByRole("button", { name: /^Reorder / }).first();
    const label = (await handle.getAttribute("aria-label")) ?? "";
    const name = label.replace(/^Reorder /, "");
    // Pick the row, then remove it from the band sheet.
    // The row's button reads "<name>, #1 in <band>, …, tap to pick up".
    await page
      .getByRole("button", {
        name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, `),
      })
      .tap();
    await page
      .getByRole("region", { name: "Rearranging" })
      .getByRole("button", { name: "Move to band…" })
      .tap();
    await page
      .getByRole("dialog", { name })
      .getByRole("button", { name: "Remove from list" })
      .tap();

    const toast = page.locator("[data-sonner-toast]").filter({
      hasText: `Removed ${name}`,
    });
    await expect(toast, "no Removed toast").toBeVisible({ timeout: 15_000 });
    await eventually(
      async () => ((await entries(api, id)).length === 1 ? true : null),
      { timeoutMs: 20_000, what: "the removal to reach the server" },
    );

    await toast.getByRole("button", { name: "Undo" }).tap();
    await eventually(
      async () => ((await entries(api, id)).length === 2 ? true : null),
      { timeoutMs: 20_000, what: "Undo to put the entry back" },
    );
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    });

    // LISTS-14: the bar's own Redo takes it out again.
    const redo = page
      .getByRole("region", { name: "Rearranging" })
      .getByRole("button", { name: /^Redo/ });
    await expect(redo).toBeEnabled({ timeout: 15_000 });
    await redo.tap();
    await eventually(
      async () => ((await entries(api, id)).length === 1 ? true : null),
      { timeoutMs: 20_000, what: "Redo to take it out again" },
    );
    removedThenRedone = true;
  } finally {
    await api.dispose();
  }
});

test("a fresh Edit order after a reload offers no Undo of the earlier session (FR-8)", async ({
  page,
}) => {
  const id = tierListId ?? "";
  const api = await Gql.forAccount("primary");
  try {
    const now = await entries(api, id);
    test.skip(
      !removedThenRedone || now.length !== 1,
      "the remove → Undo → Redo step did not run, or did not leave one entry",
    );

    // FR-8: Undo and Redo cover only the moves made since Edit order
    // opened, after a reload included; the stored history stays for the
    // actor. So ⌘Z in a fresh session takes nothing back.
    await page.goto(`/tier-lists/${id}`);
    await openEditOrder(page);
    await expect(
      page.getByRole("region", { name: "Rearranging" }),
    ).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Z");
    await page.waitForTimeout(2_000);
    expect((await entries(api, id)).length).toBe(1);
  } finally {
    await api.dispose();
  }
});
