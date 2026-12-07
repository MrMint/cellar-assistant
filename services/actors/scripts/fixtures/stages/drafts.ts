/**
 * Stage `drafts` (boards-cast plan, MC-stage; RSH-6, L2): a To finish row of every reason a dev
 * stack can produce (MC-tofinish). Saved drafts on the two `dev:seed` accounts, each aimed at that
 * account's starter cellar (L16), the way the app saves one: `openItemDraft`, then `saveDraft`.
 * Every saved draft is `NEEDS_DETAILS`, so To finish (L25): test@test.com gets three and
 * test2@test.com one. On test@test.com:
 * - `UNFINISHED`: `ridgeline` and `fogline`, drafts set aside with Finish later.
 * - `UNKNOWN_KIND`: `mystery`, a saved draft whose label read found fields but named no kind.
 * - `FAILED_PHOTO`: `smudged`, a label read that failed on a photo never retried (L26).
 * - `WHICH_ONE` is not produced: no candidate-match store exists yet (5B's J-24).
 * Ids are hashed from stable keys, so a second run keeps them. Every write is through the API but
 * two, each a state only a model reaches, written to Postgres directly: `mystery`'s read
 * (`defaults`, with no `labelItemType` in `raw_defaults`), and `smudged`'s failed onboarding row
 * (its photo is uploaded through the API). The starter cellar is read from Postgres.
 */
import { fixtureId, gql, run } from "../lib/api.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";
import { blankPng } from "./recast.ts";

export const stage = {
  name: "drafts",
  line: "To finish rows: saved drafts, an unknown kind and a failed photo on test@test.com, a draft on test2@test.com",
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

const CREATE_UPLOAD_TARGET = gql`
  mutation FixtureCreateUploadTarget($fileId: ID, $input: CreateUploadTargetInput!) {
    createUploadTarget(fileId: $fileId, input: $input) {
      __typename
      ... on UploadTarget { fileId uploadUrl }
      ... on Error { message }
    }
  }
`;
const VERIFY_UPLOAD = gql`
  mutation FixtureVerifyUpload($fileId: ID!) {
    verifyUpload(fileId: $fileId) {
      __typename
      ... on File { id }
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
    // UNKNOWN_KIND: `read` below makes it a read that named no kind.
    key: "test:mystery",
    email: "test@test.com",
    type: "SPIRIT",
    fields: { name: "Unlabelled amber bottle" },
    confirmedFields: [],
    vintageAnswer: "UNANSWERED",
    read: {
      name: "Unlabelled amber bottle",
      fieldConfidence: { name: "check" },
    },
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

/** `FAILED_PHOTO` (L26): a failed label read with its front photo, never retried. */
const FAILED_READS = [
  { key: "test:smudged", email: "test@test.com", type: "WINE" },
] as const;

/** A saved draft's label read, as `startItemOnboarding` stores one with no kind named. */
async function writeRead(id: string, read: unknown): Promise<void> {
  await db().execute(sql`
    update item_onboardings
    set defaults = ${JSON.stringify(read)}::jsonb, raw_defaults = null
    where id = ${id}::uuid and status = 'NEEDS_DETAILS'
  `);
}

async function failedRead(f: (typeof FAILED_READS)[number]): Promise<void> {
  const id = fixtureId(`draft-failed:${f.key}`);
  if (
    await exists(sql`select 1 from item_onboardings where id = ${id}::uuid`)
  ) {
    console.log(`[drafts] ${f.key} already there`);
    return;
  }
  const owner = await userIdFor(f.email, "run `bun run dev:seed` first");
  const fileId = fixtureId(`file:${f.key}`);
  if (
    !(await exists(
      sql`select 1 from files where id = ${fileId}::uuid and verified_at is not null`,
    ))
  ) {
    const target = await run(
      f.email,
      CREATE_UPLOAD_TARGET,
      { fileId, input: { kind: "label-front", contentType: "image/png" } },
      "UploadTarget",
    );
    const put = await fetch(String(target?.uploadUrl), {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(blankPng()),
    });
    if (!put.ok)
      throw new Error(`label photo PUT: ${put.status} ${await put.text()}`);
    await run(f.email, VERIFY_UPLOAD, { fileId }, "File");
  }
  await db().execute(sql`
    insert into item_onboardings (id, user_id, item_type, status, front_label_image_id)
    values (${id}::uuid, ${owner}::uuid, ${f.type}, 'FAILED', ${fileId}::uuid)
  `);
  console.log(`[drafts] failed read ${f.key}`);
}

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
    if ("read" in d) await writeRead(id, d.read);
    console.log(`[drafts] saved ${d.key}`);
  }
  for (const f of FAILED_READS) await failedRead(f);
}

if (import.meta.main) await runStage("drafts", main);
