/**
 * Stage `drafts` (boards-cast plan, MC-stage): saved drafts on the two `dev:seed` accounts, each
 * aimed at that account's starter cellar (L16), the way the app saves one: `openItemDraft`, then
 * `saveDraft`. Every saved draft is "Needs details" (`NEEDS_DETAILS`); test@test.com gets two and
 * test2@test.com one. Ids are hashed from stable keys, so a second run keeps them. Every write is
 * through the API; the starter cellar is read from Postgres.
 */
import { fixtureId, gql, run } from "../lib/api.ts";
import { exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "drafts",
  line: "saved “Needs details” drafts on test@test.com (two) and test2@test.com (one)",
  users: [
    { key: "test", email: "test@test.com" },
    { key: "test2", email: "test2@test.com" },
  ],
} as const satisfies StageInfo;

const OPEN_ITEM_DRAFT = gql`
  mutation FixtureOpenItemDraft($draftId: ID!, $type: ItemType!) {
    openItemDraft(draftId: $draftId, type: $type) {
      __typename
      ... on ItemOnboarding { id }
      ... on Error { message }
    }
  }
`;
const SAVE_DRAFT = gql`
  mutation FixtureSaveDraft($input: SaveDraftInput!) {
    saveDraft(input: $input) {
      __typename
      ... on ItemOnboarding { id status }
      ... on Error { message }
    }
  }
`;

const DRAFTS = [
  {
    key: "test:ridgeline",
    email: "test@test.com",
    type: "WINE",
    fields: {
      name: "Ridgeline Old Vine Carignan",
      brandName: "Hallowell Family Vineyards",
      country: "UNITED_STATES",
    },
    confirmedFields: ["name", "brandName"],
    vintageAnswer: "UNANSWERED",
  },
  {
    key: "test:fogline",
    email: "test@test.com",
    type: "BEER",
    fields: { name: "Fogline Hazy Pale" },
    confirmedFields: ["name"],
    vintageAnswer: "UNANSWERED",
  },
  {
    key: "test2:pinebluff",
    email: "test2@test.com",
    type: "SPIRIT",
    fields: { name: "Pinebluff Small Batch Rye", brandName: "Pinebluff" },
    confirmedFields: ["name"],
    vintageAnswer: "UNANSWERED",
  },
] as const;

async function main(): Promise<void> {
  for (const d of DRAFTS) {
    const id = fixtureId(`draft-saved:${d.key}`);
    if (
      await exists(
        sql`select 1 from item_onboardings where id = ${id}::uuid and status = 'NEEDS_DETAILS'`,
      )
    ) {
      console.log(`[drafts] ${d.key} already there`);
      continue;
    }
    const owner = await userIdFor(d.email, "run `bun run dev:seed` first");
    const cellar = await one<{ id: string }>(
      sql`select id from cellars where created_by_id = ${owner}::uuid order by created_at limit 1`,
    );
    if (cellar === undefined)
      throw new Error(`${d.email} has no starter cellar`);
    await run(
      d.email,
      OPEN_ITEM_DRAFT,
      { draftId: id, type: d.type },
      "ItemOnboarding",
    );
    const saved = await run(
      d.email,
      SAVE_DRAFT,
      {
        input: {
          onboardingId: id,
          cellarId: cellar.id,
          fields: d.fields,
          confirmedFields: d.confirmedFields,
          vintageAnswer: d.vintageAnswer,
        },
      },
      "ItemOnboarding",
    );
    if (saved?.status !== "NEEDS_DETAILS")
      throw new Error(`draft ${d.key} saved as ${String(saved?.status)}`);
    console.log(`[drafts] saved ${d.key}`);
  }
}

if (import.meta.main) await runStage("drafts", main);
