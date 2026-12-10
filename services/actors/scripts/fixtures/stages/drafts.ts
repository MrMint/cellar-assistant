/**
 * Stage `drafts` (boards-cast plan, MC-stage; RSH-6, L2): a To finish row of every reason a dev
 * stack can produce (MC-tofinish). Saved drafts on the two `dev:seed` accounts, each aimed at that
 * account's starter cellar (L16), the way the app saves one: `openItemDraft`, then `saveDraft`.
 * Every saved draft is `NEEDS_DETAILS`, so To finish (L25): test@test.com gets three and
 * test2@test.com one. On test@test.com:
 * - `UNFINISHED`: `ridgeline` and `fogline`, drafts set aside with Finish later.
 * - `UNKNOWN_KIND`: `mystery`, a saved draft whose label read found fields but named no kind.
 * - `FAILED_PHOTO`: `smudged`, a label read that failed on a photo never retried (L26).
 * - `WHICH_ONE`: `arcos`, a label read that matched two tequilas (MC-whichone, L66): a `COMPLETED`
 *   onboarding whose `defaults.catalogCandidates` names both, with its front photo. The two
 *   tequilas are catalogue items test2@test.com added with no cellar, so neither is test's bottle.
 * Ids are hashed from stable keys, so a second run keeps them. Every write is through the API but
 * three, each a state only a model reaches, written to Postgres directly: `mystery`'s read
 * (`defaults`, with no `labelItemType` in `raw_defaults`), `smudged`'s failed onboarding row and
 * `arcos`'s completed read with its candidates (their photos are uploaded through the API). The starter cellar is read from Postgres.
 */
import { CATALOG_CANDIDATES_KEY } from "@cellar-assistant/contracts";
import { eventually, fixtureId, gql, run } from "../lib/api.ts";
import { blankPng } from "../lib/blank-png.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "drafts",
  line: "To finish rows: saved drafts, an unknown kind, a failed photo and a Which one? read on test@test.com, a draft on test2@test.com",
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

const CONFIRM_ITEM_ONBOARDING = gql`
  mutation FixtureConfirmItemOnboarding($onboardingId: ID!, $input: ConfirmItemOnboardingInput!) {
    confirmItemOnboarding(onboardingId: $onboardingId, input: $input) {
      __typename
      ... on Error { message }
    }
  }
`;

export const DRAFTS = [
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

/** A label photo uploaded and verified through the API, as the camera leaves one; its file id. */
async function uploadLabel(email: string, key: string): Promise<string> {
  const fileId = fixtureId(`file:${key}`);
  if (
    await exists(
      sql`select 1 from files where id = ${fileId}::uuid and verified_at is not null`,
    )
  )
    return fileId;
  const target = await run(
    email,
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
  await run(email, VERIFY_UPLOAD, { fileId }, "File");
  return fileId;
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
  const fileId = await uploadLabel(f.email, f.key);
  await db().execute(sql`
    insert into item_onboardings (id, user_id, item_type, status, front_label_image_id)
    values (${id}::uuid, ${owner}::uuid, ${f.type}, 'FAILED', ${fileId}::uuid)
  `);
  console.log(`[drafts] failed read ${f.key}`);
}

/**
 * `WHICH_ONE` (MC-whichone, Capture-Camera `needs-you`): a read of a tequila label that matched
 * two catalogue tequilas of one maker. `adder` adds the look-alikes to the catalogue (no cellar);
 * `email` owns the read, aimed at its starter cellar.
 */
export const WHICH_ONE = {
  key: "test:arcos",
  email: "test@test.com",
  adder: "test2@test.com",
  type: "SPIRIT",
  read: {
    name: "Los Arcos Tequila",
    brandName: "Hacienda Los Arcos",
    country: "MEXICO",
    fieldConfidence: { name: "check" },
  },
  candidates: [
    {
      key: "arcos-blanco",
      name: "Los Arcos Blanco Tequila",
      confidence: 0.82,
    },
    {
      key: "arcos-reposado",
      name: "Los Arcos Reposado Tequila",
      confidence: 0.74,
    },
  ],
} as const;

/** The read's `defaults` as `ItemOnboardingActor` stores a match: the read plus its candidates. */
export function whichOneDefaults(
  ids: readonly string[],
): Record<string, unknown> {
  return {
    ...WHICH_ONE.read,
    [CATALOG_CANDIDATES_KEY]: WHICH_ONE.candidates.map((c, i) => ({
      type: WHICH_ONE.type,
      id: ids[i],
      confidence: c.confidence,
    })),
  };
}

async function catalogTequila(
  c: (typeof WHICH_ONE.candidates)[number],
): Promise<string> {
  const itemId = fixtureId(`item:${c.key}`);
  const there = () =>
    exists(sql`select 1 from spirits where id = ${itemId}::uuid`);
  if (await there()) return itemId;
  const draftId = fixtureId(`draft-item:${c.key}`);
  await run(
    WHICH_ONE.adder,
    OPEN_ITEM_DRAFT,
    { draftId, type: WHICH_ONE.type },
    "ItemOnboarding",
  );
  await run(
    WHICH_ONE.adder,
    CONFIRM_ITEM_ONBOARDING,
    {
      onboardingId: draftId,
      input: {
        itemId,
        name: c.name,
        country: WHICH_ONE.read.country,
        brandName: WHICH_ONE.read.brandName,
        attributes: { spiritType: "TEQUILA", alcoholContentPercentage: 40 },
      },
    },
    "ConfirmedItemOnboarding",
  );
  await eventually(there, `item ${c.name}`);
  return itemId;
}

/** WHICH_ONE's catalogue tequilas, in candidate order; `recast` adds them to `full` too (HF-2). */
export async function seedWhichOneCatalog(): Promise<string[]> {
  const ids: string[] = [];
  for (const c of WHICH_ONE.candidates) ids.push(await catalogTequila(c));
  return ids;
}

async function whichOne(): Promise<void> {
  const id = fixtureId(`draft-which:${WHICH_ONE.key}`);
  if (
    await exists(sql`select 1 from item_onboardings where id = ${id}::uuid`)
  ) {
    console.log(`[drafts] ${WHICH_ONE.key} already there`);
    return;
  }
  const ids = await seedWhichOneCatalog();
  const owner = await userIdFor(
    WHICH_ONE.email,
    "run `bun run dev:seed` first",
  );
  const cellar = await one<{ id: string }>(
    sql`select id from cellars where created_by_id = ${owner}::uuid order by created_at limit 1`,
  );
  if (cellar === undefined)
    throw new Error(`${WHICH_ONE.email} has no starter cellar`);
  const fileId = await uploadLabel(WHICH_ONE.email, WHICH_ONE.key);
  await db().execute(sql`
    insert into item_onboardings
      (id, user_id, item_type, status, front_label_image_id, cellar_id, defaults,
       display_name, display_maker)
    values (${id}::uuid, ${owner}::uuid, ${WHICH_ONE.type}, 'COMPLETED', ${fileId}::uuid,
            ${cellar.id}::uuid, ${JSON.stringify(whichOneDefaults(ids))}::jsonb,
            ${WHICH_ONE.read.name}, ${WHICH_ONE.read.brandName})
  `);
  console.log(`[drafts] which one ${WHICH_ONE.key}: ${ids.length} candidates`);
}

/** One of `DRAFTS`, saved as the app saves a draft (and given its read, if it has one). */
async function saveDraftRow(d: (typeof DRAFTS)[number]): Promise<void> {
  const id = fixtureId(`draft-saved:${d.key}`);
  if (
    await exists(
      sql`select 1 from item_onboardings where id = ${id}::uuid and status = 'NEEDS_DETAILS'`,
    )
  ) {
    console.log(`[drafts] ${d.key} already there`);
    return;
  }
  const owner = await userIdFor(d.email, "run `bun run dev:seed` first");
  const cellar = await one<{ id: string }>(
    sql`select id from cellars where created_by_id = ${owner}::uuid order by created_at limit 1`,
  );
  if (cellar === undefined) throw new Error(`${d.email} has no starter cellar`);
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

/** The drafts `recast` adds to `full`: To finish's unknown-kind row (H5C-tofinish-3). */
export const RECAST_DRAFT_KEYS = ["test:mystery"] as const;

/**
 * To finish's two rows `full` lacked (H5C-tofinish-3): the read that named no kind, and the
 * Which one? read over the catalogue tequilas. Same rows, same ids as the drafts stage writes.
 */
export async function seedToFinishReads(): Promise<string[]> {
  for (const d of DRAFTS)
    if ((RECAST_DRAFT_KEYS as readonly string[]).includes(d.key))
      await saveDraftRow(d);
  await whichOne();
  return [...RECAST_DRAFT_KEYS, WHICH_ONE.key];
}

async function main(): Promise<void> {
  for (const d of DRAFTS) await saveDraftRow(d);
  for (const f of FAILED_READS) await failedRead(f);
  await whichOne();
}

if (import.meta.main) await runStage("drafts", main);
