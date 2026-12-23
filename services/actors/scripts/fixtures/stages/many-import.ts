/**
 * Stage `many-import` (qa2 PR 2, Finish-many `import`): the account the 200-row spreadsheet
 * `packages/board-harness/assets/cellar-200.csv` was made for. The catalog holds the drinks the
 * file's rows are to match, Home Cellar the bottles of the 38 rows test@test.com already has, and
 * To finish the drafts of two more. `corpus/many.ts` is the file and the account; its test holds
 * the counts and that the checked-in file is the one it makes. Every write is through the API.
 */
import { importFile } from "../corpus/many.ts";
import { daysAgo, fixtureId, gql, isoDate, pool, run } from "../lib/api.ts";
import { exists, runStage, sql } from "../lib/db.ts";
import {
  cellarNamed,
  inCatalog,
  MANY_EMAIL,
  MANY_WIDTH,
  manyItemId,
  saveDraft,
} from "../lib/many-seed.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "many-import",
  line: "the catalog, bottles and drafts the 200-row import file meets on test@test.com",
  users: [{ key: "me", email: MANY_EMAIL }],
} as const satisfies StageInfo;

const ADD_ITEM_TO_CELLAR = gql`
  mutation FixtureManyAddItemToCellar($cellarId: ID!, $input: AddCellarItemInput!) {
    addItemToCellar(cellarId: $cellarId, input: $input) {
      __typename
      ... on CellarItem { id }
      ... on Error { message }
    }
  }
`;

async function main(): Promise<void> {
  const { rows, catalog } = importFile();
  const home = await cellarNamed("Home Cellar");
  await inCatalog(catalog);

  const bottles = rows.flatMap((r) =>
    r.group === "IN_CELLAR" && r.item !== undefined
      ? Array.from({ length: r.quantity }, (_, n) => ({ item: r.item, n }))
      : [],
  );
  await pool(bottles, MANY_WIDTH, async ({ item, n }) => {
    if (item === undefined) return;
    const id = fixtureId(`many-bottle:${item.key}:${n}`);
    if (await exists(sql`select 1 from cellar_items where id = ${id}::uuid`))
      return;
    await run(
      MANY_EMAIL,
      ADD_ITEM_TO_CELLAR,
      {
        cellarId: home,
        input: {
          cellarItemId: id,
          item: { id: manyItemId(item.key), type: item.type },
          sourceType: "manual",
          acquiredOn: isoDate(daysAgo(40)),
        },
      },
      "CellarItem",
    );
  });

  const waiting = rows.filter((r) => r.group === "IN_DRAFT");
  for (const { item, quantity } of waiting) {
    if (item === undefined) continue;
    const id = fixtureId(`many-import-draft:${item.key}`);
    if (
      await exists(sql`select 1 from item_onboardings where id = ${id}::uuid`)
    )
      continue;
    await saveDraft({
      id,
      type: item.type,
      name: item.name,
      maker: item.brand,
      country: item.country,
      attrs: item.attrs,
      quantity,
      cellarId: home,
      confirmed: ["name"],
      vintageAnswer: item.type === "WINE" ? "VINTAGE" : "UNANSWERED",
    });
  }
  console.log(
    `[many-import] ${catalog.length} drinks in the catalog, ${bottles.length} bottles, ${waiting.length} drafts`,
  );
}

if (import.meta.main) await runStage("many-import", main);
