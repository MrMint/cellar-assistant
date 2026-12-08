import { unique } from "../../fixtures/data.ts";
import { edgesOf, expect, test } from "../../fixtures/mobile.ts";
import { Gql, visibleOnly } from "../../fixtures/test.ts";

/**
 * K2 · To finish on a phone (H-13: /needs-details redirects to /to-finish) (390x844, Capture-Place 08 to 15): a saved
 * draft is listed as one row with its reason, the row opens the draft sheet,
 * its Add a bottle takes it off the list with an Undo, and Undo puts it back
 * (tofinish #836: the field chips and the old Save form are gone).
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

test("To finish lists the draft, and Add a bottle lands it with an Undo", async ({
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
  const style = sheet.getByLabel("Style");
  if ((await style.count()) > 0) await style.selectOption({ index: 1 });
  const noVintage = sheet.getByRole("button", { name: "No vintage" });
  if ((await noVintage.count()) > 0) await noVintage.click();
  await sheet.getByRole("button", { name: "Add a bottle" }).click();

  // Landed: the row leaves, and the toast offers Undo before it is filed.
  const toast = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: `Added ${name}` });
  await expect(toast).toBeVisible();
  await expect(row).toHaveCount(0);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(noise.pageErrors).toEqual([]);
});
