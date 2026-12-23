import { unique } from "../../fixtures/data.ts";
import { edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql, visibleOnly } from "../../fixtures/test.ts";

/**
 * K2 · To finish on a phone (H-13: /needs-details redirects to /to-finish) (390x844, Capture-Place 08 to 15): a saved
 * draft is listed as one row with its reason, the row opens the draft sheet,
 * whose Add a bottle refuses while the style is missing and names Edit
 * details; there the style and No vintage are answered, Add a bottle lands
 * it with an Undo, it leaves the list, and Undo puts it back (F-209)
 * (tofinish #836: the field chips
 * and the old Save form are gone; H5-193: Style and No vintage live behind
 * Edit details).
 *
 * The draft is made through the API: `startItemOnboarding` with no photo
 * leaves an open session (refused, nothing to read), and `saveDraft` files
 * it as Needs details — but only while it is below the server's floor
 * (`draftMeetsFloor`): a name alone meets a beer's, so a named beer keeps
 * its open status and is never listed. The draft is a wine with no style,
 * which the floor refuses. The spec finishes the draft rather than deleting it
 * (the sheet's Delete draft is not exercised here), so it outlives the run;
 * its name is unique, and the spec only ever looks for its own row.
 */

let api: Gql;
const name = unique("M22 draft wine");

test.beforeAll(async () => {
  api = await Gql.forAccount("primary");
  const onboardingId = crypto.randomUUID();
  await api.query(
    `mutation S($id: ID!) {
       startItemOnboarding(input: { itemType: WINE }, onboardingId: $id) {
         __typename
       }
     }`,
    { id: onboardingId },
  );
  const saved = await api.query(
    `mutation D($input: SaveDraftInput!) {
       saveDraft(input: $input) {
         __typename
         ... on ItemOnboarding { status }
         ... on Error { message }
       }
     }`,
    {
      input: {
        onboardingId,
        fields: { name },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      },
    },
  );
  if (saved.saveDraft.__typename.endsWith("Error")) {
    throw new Error(`saveDraft refused: ${JSON.stringify(saved.saveDraft)}`);
  }
  // Only a draft below the floor is listed; say so here, not as a missing row.
  if (saved.saveDraft.status !== "NEEDS_DETAILS") {
    throw new Error(
      `the draft is ${saved.saveDraft.status}, not NEEDS_DETAILS: it would not be listed`,
    );
  }
});

test.afterAll(async () => {
  await api.dispose();
});

test("To finish lists the draft, Add a bottle lands it, and Undo brings it back", async ({
  page,
  noise,
}) => {
  // The old route still lands: it redirects to /to-finish (H-13).
  await page.goto("/needs-details");
  await expect(page).toHaveURL(/\/to-finish(\?|$)/);
  await expect(page.getByRole("heading", { name: "To finish" })).toBeVisible();

  // F-24: a hidden streamed twin of the list is in the DOM for a moment;
  // count only the row a person can see. One row per draft, by reason, with
  // a status line (tofinish #836); the field chips are gone.
  const row = visibleOnly(
    page.locator('[data-slot="draft-row"]', { hasText: name }),
  );
  await expect(row).toBeVisible();
  // Finish many: the reason is the server's. This draft was started as a wine,
  // so its style is what is missing, not its kind (R-570). Its group's chip says
  // the same, unless a draft with no kind at all is in the group too.
  await expect(row).toContainText("No style");
  await expect(
    visibleOnly(page.getByRole("button", { name: /^No (style|kind)/ })),
  ).toBeVisible();

  const viewport = page.viewportSize();
  const edges = await edgesOf(row);
  expect(edges.left).toBeGreaterThanOrEqual(0);
  expect(edges.right).toBeLessThanOrEqual(viewport?.width ?? 390);

  // The row opens the board's draft sheet (Capture-Place `resume`): only
  // the fields that block landing, then Finish later and Add a bottle.
  await row.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Finish later" }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Delete draft" }),
  ).toBeVisible();
  // H5-193: the sheet has no form (RA-2); Style and the vintage live behind
  // Edit details, the full form (`/add?draft=`). A wine with no style can't
  // land from the sheet: its Add a bottle names where to answer it.
  await sheet.getByRole("button", { name: "Add a bottle" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "Pick a style in Edit details.",
  );
  await sheet.getByRole("link", { name: "Edit details" }).click();
  await expect(page).toHaveURL(/\/add\?draft=/);

  // The name was confirmed when the draft was saved, so it is not asked
  // about again (CAPTURE-27); then the style and No vintage, and Add a bottle
  // counts nothing left to check.
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(name);
  await expect(page.getByRole("button", { name: "Looks right" })).toHaveCount(
    0,
  );
  // From its start: the list behind this page is hidden, not gone, and its rows
  // say "No style".
  await page.getByLabel(/^Style/).click();
  // The first option is "None", which clears the field (V2-5).
  await page
    .getByRole("option")
    .filter({ hasNotText: /^None$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "NV" }).click();
  const add = page.getByRole("button", { name: /^Add a bottle/ });
  await expect(add).toHaveText("Add a bottle");
  await add.click();

  // Landed: the done sheet names it and offers Undo.
  const done = page.getByRole("dialog").filter({ hasText: "1 bottle added" });
  await expect(done).toBeVisible();
  await expect(done).toContainText(name);
  const undo = done.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();

  // Landed, it leaves To finish (asked of the API: the done sheet stays up).
  const listed = async () => {
    const data = await api.query(
      `query { toFinish(first: 100) {
         ... on ToFinishConnection { edges { node { displayName } } }
       } }`,
    );
    return (
      (data.toFinish?.edges ?? []) as { node: { displayName: string | null } }[]
    ).some((edge) => edge.node.displayName === name);
  };
  await expect.poll(listed).toBe(false);

  // F-209: Undo reverses the whole finish: the bottle comes out and the
  // draft is back on To finish, as it was.
  await undo.click();
  await expect(
    page.getByText("Taken back out · back on To finish"),
  ).toBeVisible();
  // F-212: Undo itself lands on To finish, where the draft now is (no
  // navigation here). It kept its style and No vintage, so nothing is missing
  // now: Finish many counts it in the panel, and Choose lists it.
  await expect(page).toHaveURL(/\/to-finish(\?|$)/);
  await expect(page.getByRole("heading", { name: "To finish" })).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("checkbox", { name }),
  ).toBeChecked();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(noise.pageErrors).toEqual([]);
});
