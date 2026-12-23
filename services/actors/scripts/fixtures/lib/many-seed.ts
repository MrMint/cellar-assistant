/**
 * What the stages `many-drafts` and `many-import` both write (qa2 PR 2, FRESH-06): test@test.com's
 * two cellars, drinks in the catalog that nobody has a bottle of, and saved drafts, each through
 * the API as the app writes it. test2@test.com adds the drinks (no cellar), so none is test's own.
 */
import type { DemoItem } from "../../demo-seed-data.ts";
import { eventually, fixtureId, gql, pool, run } from "./api.ts";
import { exists, one, sql, userIdFor } from "./db.ts";

export const MANY_EMAIL = "test@test.com";
const ADDER = "test2@test.com";

/** Requests at once: `scale`'s own width. */
export const MANY_WIDTH = 6;

const CREATE_CELLAR = gql`
  mutation FixtureManyCreateCellar($input: CreateCellarInput!) {
    createCellar(input: $input) {
      __typename
      ... on Cellar { id }
      ... on Error { message }
    }
  }
`;
const OPEN_ITEM_DRAFT = gql`
  mutation FixtureManyOpenItemDraft($draftId: ID!, $type: ItemType!) {
    openItemDraft(draftId: $draftId, type: $type) {
      __typename
      ... on ItemOnboarding { id }
      ... on Error { message }
    }
  }
`;
const SAVE_DRAFT = gql`
  mutation FixtureManySaveDraft($input: SaveDraftInput!) {
    saveDraft(input: $input) {
      __typename
      ... on ItemOnboarding { id status }
      ... on Error { message }
    }
  }
`;
const CONFIRM_ITEM_ONBOARDING = gql`
  mutation FixtureManyConfirm($onboardingId: ID!, $input: ConfirmItemOnboardingInput!) {
    confirmItemOnboarding(onboardingId: $onboardingId, input: $input) {
      __typename
      ... on Error { message }
    }
  }
`;

/** test@test.com's cellar of that name, made when it has none. */
export async function cellarNamed(name: string): Promise<string> {
  const me = await userIdFor(MANY_EMAIL, "run `bun run dev:seed` first");
  const found = await one<{ id: string }>(
    sql`select id from cellars where created_by_id = ${me}::uuid and name = ${name} order by created_at limit 1`,
  );
  if (found !== undefined) return found.id;
  const made = await run(
    MANY_EMAIL,
    CREATE_CELLAR,
    { input: { name, privacy: "PRIVATE" } },
    "Cellar",
  );
  return String(made?.id);
}

/** The id of a `many-drafts` draft. */
export const manyDraftId = (key: string): string =>
  fixtureId(`many-draft:${key}`);

/** The id `inCatalog` gives a cast drink. */
export const manyItemId = (key: string): string =>
  fixtureId(`many-item:${key}`);

/**
 * The drinks in the catalog, added by test2@test.com with no bottle. Waits for the outbox once,
 * at the end: waiting for each took most of the stage's time.
 */
export async function inCatalog(items: readonly DemoItem[]): Promise<void> {
  const there = (i: DemoItem) =>
    exists(
      sql`select 1 from ${sql.identifier(ITEM_TABLE[i.type])} where id = ${manyItemId(i.key)}::uuid`,
    );
  await pool(items, MANY_WIDTH, async (i) => {
    if (!(await there(i))) await addToCatalog(i);
  });
  for (const i of items) await eventually(() => there(i), `item ${i.name}`);
}

const ITEM_TABLE = {
  WINE: "wines",
  BEER: "beers",
  SPIRIT: "spirits",
  COFFEE: "coffees",
  SAKE: "sakes",
  TEA: "teas",
} as const satisfies Record<DemoItem["type"], string>;

async function addToCatalog(i: DemoItem): Promise<void> {
  const itemId = manyItemId(i.key);
  const draftId = fixtureId(`many-item-draft:${i.key}`);
  await run(
    ADDER,
    OPEN_ITEM_DRAFT,
    { draftId, type: i.type },
    "ItemOnboarding",
  );
  await run(
    ADDER,
    CONFIRM_ITEM_ONBOARDING,
    {
      onboardingId: draftId,
      input: {
        itemId,
        name: i.name,
        country: i.country,
        ...(i.brand === "" ? {} : { brandName: i.brand }),
        attributes: i.attrs,
      },
    },
    "ConfirmedItemOnboarding",
  );
}

export type DraftToSave = {
  readonly id: string;
  readonly type: string;
  readonly name?: string | undefined;
  readonly maker?: string | undefined;
  readonly country?: string | undefined;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly quantity: number;
  /** null: nobody has chosen a cellar yet. */
  readonly cellarId: string | null;
  readonly confirmed: readonly string[];
  readonly vintageAnswer: "VINTAGE" | "NON_VINTAGE" | "UNANSWERED";
};

/** Set aside with Finish later, as the app does it. */
export async function saveDraft(d: DraftToSave): Promise<void> {
  await run(
    MANY_EMAIL,
    OPEN_ITEM_DRAFT,
    { draftId: d.id, type: d.type },
    "ItemOnboarding",
  );
  const saved = await run(
    MANY_EMAIL,
    SAVE_DRAFT,
    {
      input: {
        onboardingId: d.id,
        ...(d.cellarId === null ? {} : { cellarId: d.cellarId }),
        fields: {
          ...(d.name === undefined ? {} : { name: d.name }),
          ...(d.maker === undefined ? {} : { brandName: d.maker }),
          ...(d.country === undefined ? {} : { country: d.country }),
          attributes: d.attrs,
        },
        confirmedFields: d.confirmed,
        vintageAnswer: d.vintageAnswer,
        quantity: d.quantity,
      },
    },
    "ItemOnboarding",
  );
  if (saved?.status !== "NEEDS_DETAILS")
    throw new Error(
      `draft ${d.name ?? d.id} saved as ${String(saved?.status)}`,
    );
}
