/**
 * Stage `scale` (boards-cast plan, S4): on top of `demo`, brings the main account (test@test.com,
 * demo's `me`) to the owner's scale with invented data from `../corpus/scale.ts`: about 240
 * bottles across six types and five cellars, about 190 ratings, a year of drink logs, a 113-place
 * tier list in bands 11/15/42/22/23, friends' activity over the last 60 days and one incoming and
 * one sent friend request (L2, L15, L19). Photos listed in `../photos/ATTRIBUTION.json` are
 * uploaded and attached last (MC-photos); with none listed, items show the placeholder.
 *
 *   bun run dev:fixture full        # demo, then this; from the worktree root
 *
 * Run it through `bun run dev:fixture` (`stack.sh fixture`), which sets the four variables the
 * fixture scripts refuse to run without (FR-4): DATABASE_URL, BETTER_AUTH_URL, GRAPHQL_API_URL and
 * AUTH_TRUSTED_ORIGIN. A bare `node stages/scale.ts` stops at the first of them.
 *
 * ## Through the API, as each user
 *
 * Every row a user could make in the app is made through the GraphQL API with that user's token.
 * The exceptions write to Postgres directly:
 *
 *  1. **Place approval.** `createPlace` leaves a place `pending` until the AI review approves it;
 *     this sets `review_status = 'approved'` on every place this stage makes (as `demo` does).
 *  2. **Place batches.** `createPlace` allows 25 places per user per 24 hours
 *     (`place-creation-actor.ts`). Before a create that would pass the limit, this moves
 *     `places.created_at` of the places it has already made 25 hours back, so the next batch fits.
 *     Demo's own places are never touched.
 *  3. **Backdated `created_at`** on reviews and cellar bottles: neither has a date field in the
 *     API, and a year of activity all stamped today would look fake (as `demo` does). Drink logs
 *     are backdated through the API (`logDrink(drankAt:)`).
 *  4. **Settled dates** (FR-9): last, `settleDates` from `demo.ts` puts back each review's
 *     `updated_at` (a trigger resets it on every update) and moves tier-list entries, lists and
 *     list history this apply stamped onto days in the past.
 *
 * Reads (ids, what already exists) go to Postgres too.
 *
 * ## Deterministic and re-runnable
 *
 * The corpus is built from a seeded random source, and every client-minted id is hashed from a
 * corpus key (`fixtureId`), so two applies make the same names, counts and ranks, and a second
 * run on the same database skips what is there. The friends' band reorders are the exception:
 * each apply makes them again.
 */
import {
  ITEMS as DEMO_ITEMS,
  USERS as DEMO_USERS,
} from "../../demo-seed-data.ts";
import {
  type ScaleCorpus,
  scaleCorpus,
  type UserKey,
} from "../corpus/scale.ts";
import {
  boardDaysAgo,
  daysAgo,
  env,
  eventually,
  fixtureId,
  gql,
  isoDate,
  MIDDAY_UTC,
  pool,
  run,
  signUp,
} from "../lib/api.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import { loadPhotos, loadStandIns } from "../lib/photos.ts";
import type { StageInfo } from "../types.ts";
import { settleDates } from "./demo.ts";

const EMAILS: Record<UserKey, string> = {
  ...(Object.fromEntries(DEMO_USERS.map((u) => [u.key, u.email])) as Record<
    (typeof DEMO_USERS)[number]["key"],
    string
  >),
  lena: "lena.okafor@demo.test",
  theo: "theo.lindqvist@demo.test",
};

export const stage = {
  name: "scale",
  line: "on top of demo: ~240 bottles, ~190 ratings, a 113-place tier list, friends' recent activity",
  users: (Object.entries(EMAILS) as [UserKey, string][]).map(
    ([key, email]) => ({ key, email }),
  ),
} as const satisfies StageInfo;

/* -------------------------------------------------------------------------- */
/* Documents                                                                   */
/* -------------------------------------------------------------------------- */

const SEND_FRIEND_REQUEST = gql`
  mutation FixtureSendFriendRequest($userId: ID!) {
    sendFriendRequest(userId: $userId) {
      __typename
      ... on FriendRequest { id }
      ... on Error { message }
    }
  }
`;
const OPEN_ITEM_DRAFT = gql`
  mutation FixtureOpenItemDraft($draftId: ID!, $type: ItemType!) {
    openItemDraft(draftId: $draftId, type: $type) {
      __typename
      ... on ItemOnboarding { id }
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
const CREATE_PLACE = gql`
  mutation FixtureCreatePlace($input: CreatePlaceInput!) {
    createPlace(input: $input) {
      __typename
      ... on CreatePlacePayload { place { id } }
      ... on Error { message }
    }
  }
`;
const CREATE_CELLAR = gql`
  mutation FixtureCreateCellar($input: CreateCellarInput!) {
    createCellar(input: $input) {
      __typename
      ... on Cellar { id }
      ... on Error { message }
    }
  }
`;
const ADD_ITEM_TO_CELLAR = gql`
  mutation FixtureAddItemToCellar($cellarId: ID!, $input: AddCellarItemInput!) {
    addItemToCellar(cellarId: $cellarId, input: $input) {
      __typename
      ... on CellarItem { id }
      ... on Error { message }
    }
  }
`;
const ADD_ITEM_REVIEW = gql`
  mutation FixtureAddItemReview($itemId: ID!, $type: ItemType!, $input: AddItemReviewInput!) {
    addItemReview(itemId: $itemId, type: $type, input: $input) {
      __typename
      ... on ItemReview { id }
      ... on Error { message }
    }
  }
`;
const LOG_DRINK = gql`
  mutation FixtureLogDrink($id: ID, $input: LogDrinkInput!) {
    logDrink(id: $id, input: $input) {
      __typename
      ... on LoggedDrinkPayload { entryIds }
      ... on Error { message }
    }
  }
`;
const CREATE_TIER_LIST = gql`
  mutation FixtureCreateTierList($input: CreateTierListInput!) {
    createTierList(input: $input) {
      __typename
      ... on TierList { id }
      ... on Error { message }
    }
  }
`;
const ADD_TIER_LIST_ITEMS = gql`
  mutation FixtureAddTierListItems($tierListId: ID!, $input: AddTierListItemsInput!) {
    addTierListItems(tierListId: $tierListId, input: $input) {
      __typename
      ... on AddTierListItemsPayload { skippedCount }
      ... on Error { message }
    }
  }
`;
const REORDER_TIER_LIST_BAND = gql`
  mutation FixtureReorderTierListBand($tierListId: ID!, $band: Int!, $orderedIds: [ID!]!) {
    reorderTierListBand(tierListId: $tierListId, band: $band, orderedIds: $orderedIds) {
      __typename
      ... on Error { message }
    }
  }
`;

/* -------------------------------------------------------------------------- */

const TABLE: Record<string, string> = {
  WINE: "wines",
  BEER: "beers",
  SPIRIT: "spirits",
  COFFEE: "coffees",
  SAKE: "sakes",
  TEA: "teas",
};
const COLUMN: Record<string, string> = {
  WINE: "wine_id",
  BEER: "beer_id",
  SPIRIT: "spirit_id",
  COFFEE: "coffee_id",
  SAKE: "sake_id",
  TEA: "tea_id",
};
const WIDTH = 6;
const DAY = 86_400_000;

const ids = {
  user: new Map<UserKey, string>(),
  item: new Map<string, string>(),
  cellar: new Map<string, string>(),
  place: new Map<string, string>(),
};
const need = <K>(m: Map<K, string>, key: K, what: string): string => {
  const v = m.get(key);
  if (v === undefined) throw new Error(`no ${what} id for ${String(key)}`);
  return v;
};

const tally = new Map<string, { created: number; kept: number }>();
const count = (step: string, created: boolean): void => {
  const t = tally.get(step) ?? { created: 0, kept: 0 };
  if (created) t.created += 1;
  else t.kept += 1;
  tally.set(step, t);
};

async function stepAccounts(c: ScaleCorpus): Promise<void> {
  for (const u of c.users) await signUp(u);
  for (const [key, email] of Object.entries(EMAILS) as [UserKey, string][]) {
    ids.user.set(
      key,
      await userIdFor(
        email,
        "run `bun run dev:seed` and the `demo` stage first",
      ),
    );
  }
}

async function stepRequests(c: ScaleCorpus): Promise<void> {
  for (const r of c.requests) {
    const from = need(ids.user, r.from, "user");
    const to = need(ids.user, r.to, "user");
    const pending = await exists(
      sql`select 1 from friend_requests where user_id = ${from}::uuid and friend_id = ${to}::uuid`,
    );
    if (!pending)
      await run(
        EMAILS[r.from],
        SEND_FRIEND_REQUEST,
        { userId: to },
        "FriendRequest",
        { conflictOk: true },
      );
    count("friend requests", !pending);
  }
}

/**
 * Items the way the app makes a hand-typed one: `openItemDraft`, then `confirmItemOnboarding`.
 * Waits for the outbox once, at the end: waiting for each took most of the stage's minute.
 */
async function stepItems(c: ScaleCorpus): Promise<void> {
  const lookup = (i: ScaleCorpus["items"][number]) =>
    one<{ id: string }>(
      sql`select id from ${sql.raw(TABLE[i.type] ?? "")} where name = ${i.name} order by created_at limit 1`,
    );
  await pool(c.items, WIDTH, async (i) => {
    const found = await lookup(i);
    if (found === undefined) {
      const draft = await run(
        EMAILS.me,
        OPEN_ITEM_DRAFT,
        { draftId: fixtureId(`draft:${i.key}`), type: i.type },
        "ItemOnboarding",
      );
      await run(
        EMAILS.me,
        CONFIRM_ITEM_ONBOARDING,
        {
          onboardingId: draft?.id,
          input: {
            itemId: fixtureId(`item:${i.key}`),
            name: i.name,
            country: i.country,
            ...(i.brand === "" ? {} : { brandName: i.brand }),
            attributes: i.attrs,
            ...(i.description === undefined
              ? {}
              : { description: i.description }),
          },
        },
        "ConfirmedItemOnboarding",
      );
    }
    count("items", found === undefined);
  });
  for (const i of c.items)
    await eventually(async () => {
      const row = await lookup(i);
      if (row !== undefined) ids.item.set(i.key, row.id);
      return row !== undefined;
    }, `item ${i.name}`);
}

/** One at a time, so the 25-a-day count is exact; direct writes (1) and (2). */
async function stepPlaces(c: ScaleCorpus): Promise<void> {
  const me = need(ids.user, "me", "user");
  const mine = c.places.map((p) => fixtureId(`place:${p.key}`));
  const list = sql.join(
    mine.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  for (const p of c.places) {
    const id = fixtureId(`place:${p.key}`);
    ids.place.set(p.key, id);
    if (await exists(sql`select 1 from places where id = ${id}::uuid`)) {
      count("places", false);
      continue;
    }
    const recent = await one<{ n: number }>(
      sql`select count(*)::int n from places where created_by = ${me}::uuid and created_at >= now() - interval '24 hours'`,
    );
    if ((recent?.n ?? 0) >= 25) {
      await db().execute(sql`
        update places set created_at = created_at - interval '25 hours'
         where created_by = ${me}::uuid and id in (${list})
           and created_at >= now() - interval '24 hours'
      `);
    }
    await run(
      EMAILS.me,
      CREATE_PLACE,
      {
        input: {
          placeId: id,
          name: p.name,
          categories: p.categories,
          description: p.description,
          location: { lat: p.lat, lng: p.lng },
          streetAddress: p.street,
          locality: p.locality,
          region: p.region,
          postcode: p.postcode,
          countryCode: "US",
          ...(p.phone === undefined ? {} : { phone: p.phone }),
          ...(p.website === undefined ? {} : { website: p.website }),
        },
      },
      "CreatePlacePayload",
    );
    count("places", true);
  }
  await db().execute(sql`
    update places
       set review_status = 'approved', reviewed_at = coalesce(reviewed_at, now()), updated_at = now()
     where created_by = ${me}::uuid and id in (${list}) and review_status is distinct from 'approved'
  `);
}

async function stepCellars(c: ScaleCorpus): Promise<void> {
  const me = need(ids.user, "me", "user");
  for (const cellar of c.cellars) {
    const found = await one<{ id: string }>(
      sql`select id from cellars where created_by_id = ${me}::uuid and name = ${cellar.name} order by created_at limit 1`,
    );
    let id = found?.id;
    if (id === undefined) {
      if (cellar.existing)
        throw new Error(
          `no “${cellar.name}” on test@test.com: run the demo stage first`,
        );
      const res = await run(
        EMAILS.me,
        CREATE_CELLAR,
        { input: { name: cellar.name, privacy: cellar.privacy } },
        "Cellar",
      );
      id = String(res?.id);
    }
    ids.cellar.set(cellar.key, id);
    count("cellars", found === undefined);
  }
}

/** Direct write (3): each bottle's `created_at` is the day it was bought. */
async function stepBottles(c: ScaleCorpus): Promise<void> {
  const byKey = new Map(c.items.map((i) => [i.key, i]));
  const today = env().today.getTime();
  await pool(c.bottles, WIDTH, async (b) => {
    const id = fixtureId(`bottle:${b.key}`);
    if (await exists(sql`select 1 from cellar_items where id = ${id}::uuid`)) {
      count("bottles", false);
      return;
    }
    const i = byKey.get(b.item);
    if (i === undefined) throw new Error(`no corpus item ${b.item}`);
    const acquired = daysAgo(b.acquired);
    await run(
      EMAILS.me,
      ADD_ITEM_TO_CELLAR,
      {
        cellarId: need(ids.cellar, b.cellar, "cellar"),
        input: {
          cellarItemId: id,
          item: { id: need(ids.item, b.item, "item"), type: i.type },
          sourceType: "manual",
          acquiredOn: isoDate(acquired),
          ...(b.opened === undefined
            ? {}
            : {
                openAt: daysAgo(
                  boardDaysAgo(b.opened, "scaleOpened"),
                  MIDDAY_UTC - 1,
                ).toISOString(),
              }),
          ...(b.emptied === undefined
            ? {}
            : {
                emptyAt: daysAgo(
                  boardDaysAgo(b.emptied, "scaleEmptied"),
                  MIDDAY_UTC + 1,
                ).toISOString(),
              }),
          ...(b.left === undefined ? {} : { percentageRemaining: b.left }),
          ...(b.drinkUntilIn === undefined
            ? {}
            : { drinkUntil: isoDate(new Date(today + b.drinkUntilIn * DAY)) }),
          ...(b.price === undefined
            ? {}
            : { priceAmount: b.price, priceCurrency: "USD" }),
          ...(b.location === undefined ? {} : { location: b.location }),
        },
      },
      "CellarItem",
    );
    await db().execute(
      sql`update cellar_items set created_at = ${acquired.toISOString()}::timestamptz where id = ${id}::uuid`,
    );
    count("bottles", true);
  });
}

/** Direct write (3): each review's `created_at` is spread over its window. */
async function stepReviews(c: ScaleCorpus): Promise<void> {
  const byKey = new Map(c.items.map((i) => [i.key, i]));
  await pool(c.reviews, WIDTH, async (r) => {
    const i = byKey.get(r.item);
    if (i === undefined) throw new Error(`no corpus item ${r.item}`);
    const col = sql.raw(COLUMN[i.type] ?? "");
    const user = need(ids.user, r.user, "user");
    const item = need(ids.item, r.item, "item");
    if (
      await exists(
        sql`select 1 from item_reviews where user_id = ${user}::uuid and ${col} = ${item}::uuid`,
      )
    ) {
      count("reviews", false);
      return;
    }
    const reviewId = fixtureId(`review:${r.key}`);
    await run(
      EMAILS[r.user],
      ADD_ITEM_REVIEW,
      {
        itemId: item,
        type: i.type,
        input: {
          reviewId,
          score: r.score,
          // A plain string: the client reads a string, a Lexical state or `{ body }`, not `{ text }`.
          ...(r.text === undefined ? {} : { text: r.text }),
        },
      },
      "ItemReview",
      { conflictOk: true },
    );
    const when = daysAgo(r.daysAgo, MIDDAY_UTC + 1).toISOString();
    await db().execute(sql`
      update item_reviews set created_at = ${when}::timestamptz, updated_at = ${when}::timestamptz
       where id = ${reviewId}::uuid
    `);
    count("reviews", true);
  });
}

async function stepLogs(c: ScaleCorpus): Promise<void> {
  const byKey = new Map(c.items.map((i) => [i.key, i]));
  await pool(c.logs, WIDTH, async (l) => {
    const id = fixtureId(`log:${l.key}`);
    if (await exists(sql`select 1 from check_ins where id = ${id}::uuid`)) {
      count("drink logs", false);
      return;
    }
    const i = byKey.get(l.item);
    if (i === undefined) throw new Error(`no corpus item ${l.item}`);
    await run(
      EMAILS[l.user],
      LOG_DRINK,
      {
        id,
        input: {
          item: { id: need(ids.item, l.item, "item"), type: i.type },
          drankAt: daysAgo(l.daysAgo, l.hour).toISOString(),
          ...(l.score === undefined ? {} : { score: l.score }),
          ...(l.note === undefined ? {} : { note: l.note }),
          ...(l.tags === undefined ? {} : { tags: l.tags }),
          ...(l.place === undefined
            ? {}
            : { placeId: need(ids.place, l.place, "place") }),
          ...(l.companion === undefined
            ? {}
            : { companionIds: [need(ids.user, l.companion, "user")] }),
        },
      },
      "LoggedDrinkPayload",
      { conflictOk: true },
    );
    count("drink logs", true);
  });
}

async function stepTierLists(c: ScaleCorpus): Promise<void> {
  const byKey = new Map(c.items.map((i) => [i.key, i]));
  for (const t of c.tierLists) {
    const owner = need(ids.user, t.owner, "user");
    const found = await one<{ id: string }>(
      sql`select id from tier_lists where created_by_id = ${owner}::uuid and name = ${t.name} order by created_at limit 1`,
    );
    let id = found?.id;
    if (id === undefined) {
      const res = await run(
        EMAILS[t.owner],
        CREATE_TIER_LIST,
        {
          input: {
            name: t.name,
            description: t.description,
            listType: t.listType,
            privacy: t.privacy,
            startFrom: "EMPTY",
          },
        },
        "TierList",
      );
      id = String(res?.id);
    }
    count("tier lists", found === undefined);
    const entryId = (key: string): string =>
      fixtureId(`tier-entry:${t.key}:${key}`);
    const missing: (readonly [number, string])[] = [];
    for (const e of t.entries) {
      if (
        !(await exists(
          sql`select 1 from tier_list_items where id = ${entryId(e[1])}::uuid`,
        ))
      )
        missing.push(e);
    }
    // At most 100 entries a call; each is appended to its band in order.
    for (let at = 0; at < missing.length; at += 100) {
      await run(
        EMAILS[t.owner],
        ADD_TIER_LIST_ITEMS,
        {
          tierListId: id,
          input: {
            entries: missing.slice(at, at + 100).map(([band, key]) => {
              const item = byKey.get(key);
              return {
                band,
                tierListItemId: entryId(key),
                entry:
                  t.listType === "place"
                    ? { id: need(ids.place, key, "place"), type: "PLACE" }
                    : { id: need(ids.item, key, "item"), type: item?.type },
              };
            }),
          },
        },
        "AddTierListItemsPayload",
      );
    }
    count("tier list entries", missing.length > 0);
  }
}

/** L19: each friend reorders a band of their list (reversed). */
async function stepMoves(c: ScaleCorpus): Promise<void> {
  for (const m of c.moves) {
    const owner = need(ids.user, m.owner, "user");
    const list = await one<{ id: string }>(
      sql`select id from tier_lists where created_by_id = ${owner}::uuid and name = ${m.list} order by created_at limit 1`,
    );
    if (list === undefined)
      throw new Error(`no tier list “${m.list}” for ${m.owner}`);
    const rows = await db().execute<{ id: string }>(
      sql`select id from tier_list_items where tier_list_id = ${list.id}::uuid and band = ${m.band} order by position`,
    );
    const order = rows.rows.map((r) => r.id).reverse();
    await run(
      EMAILS[m.owner],
      REORDER_TIER_LIST_BAND,
      { tierListId: list.id, band: m.band, orderedIds: order },
      "ReorderBandPayload",
    );
    count("tier list moves", true);
  }
}

/** A photo may name a corpus item or one of demo's (a real product whose label it shows). */
async function stepPhotos(c: ScaleCorpus): Promise<void> {
  const byKey = new Map(c.items.map((i) => [i.key, i]));
  const demo = new Map(DEMO_ITEMS.map((i) => [i.key, i]));
  for (const i of demo.values()) {
    const row = await one<{ id: string }>(
      sql`select id from ${sql.raw(TABLE[i.type] ?? "")} where name = ${i.name} order by created_at limit 1`,
    );
    if (row !== undefined) ids.item.set(i.key, row.id);
  }
  const n = await loadPhotos(EMAILS.me, (key) => {
    const i = byKey.get(key) ?? demo.get(key);
    if (i === undefined) throw new Error(`photo for unknown item ${key}`);
    return { id: need(ids.item, key, "item"), type: i.type };
  });
  console.log(`[scale] photos attached: ${n}`);
  // The boards' stand-ins (CEL-22): resolved by name over the corpus and demo's items.
  const named = new Map<string, { id: string; type: string }>();
  for (const i of [...c.items, ...demo.values()]) {
    const id = ids.item.get(i.key);
    if (id !== undefined) named.set(i.name, { id, type: i.type });
  }
  const s = await loadStandIns(EMAILS.me, (name) => named.get(name));
  console.log(`[scale] stand-in photos attached: ${s}`);
}

async function report(): Promise<void> {
  const me = need(ids.user, "me", "user");
  const rows = await db().execute<{ what: string; n: string }>(sql`
    select 'bottles' what, count(*)::text n from cellar_items ci join cellars c on c.id = ci.cellar_id
      where c.created_by_id = ${me}::uuid
    union all select 'ratings', count(*)::text from item_reviews where user_id = ${me}::uuid
    union all select 'drink logs', count(*)::text from check_ins where user_id = ${me}::uuid
    union all select 'tier lists', count(*)::text from tier_lists where created_by_id = ${me}::uuid
    union all select 'places', count(*)::text from places where created_by = ${me}::uuid
  `);
  console.log("[scale] test@test.com now has:");
  for (const r of rows.rows) console.log(`  ${r.what.padEnd(12)} ${r.n}`);
}

const STEPS: readonly [string, (c: ScaleCorpus) => Promise<void>][] = [
  ["accounts", stepAccounts],
  ["friend requests", stepRequests],
  ["items", stepItems],
  ["places", stepPlaces],
  ["cellars", stepCellars],
  ["bottles", stepBottles],
  ["reviews", stepReviews],
  ["drink logs", stepLogs],
  ["tier lists", stepTierLists],
  ["tier list moves", stepMoves],
  ["photos", stepPhotos],
];

async function main(): Promise<void> {
  const since = new Date(Date.now() - 1000);
  const c = scaleCorpus();
  console.log(`[scale] today ${isoDate(env().today)}  api ${env().apiUrl}`);
  for (const [name, step] of STEPS) {
    const started = Date.now();
    await step(c);
    console.log(
      `[scale] ${name} done (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
  }
  for (const [step, t] of tally)
    console.log(
      `  ${step.padEnd(20)} ${String(t.created).padStart(4)} created  ${String(t.kept).padStart(4)} kept`,
    );
  await settleDates(since);
  await report();
}

if (import.meta.main) await runStage("scale", main);
