/**
 * What the phase 5A boards need on top of `recast` (seed stream, L35): To finish rows on `full`,
 * makers with places (H-6), and the two Home fixtures' social states (A37, A39). `recast.ts` calls
 * these; each is idempotent (ids hashed from stable keys, or read back before a write).
 *
 * Every write is through the GraphQL API as the user it belongs to, except one, named here with
 * why: the FAILED onboarding. The app reaches FAILED only when the label-reading model throws
 * (`ItemOnboardingActor`), so going through the API would make the row depend on the stack's AI
 * provider and the hour. This inserts the row the actor's failure leaves: status `FAILED`, the
 * viewer's own verified label photo, aimed at the viewer's own cellar.
 */
import { daysAgo, fixtureId, gql, run } from "./api.ts";
import { db, exists, one, sql, userIdFor } from "./db.ts";
import { uploadPhoto } from "./photos.ts";

/* ── To finish (MC-tofinish) ───────────────────────────────────────────────────────────── */

/** Saved drafts the Add-desktop To finish board draws, in `me`'s Home Cellar (NEEDS_DETAILS). */
export const TO_FINISH_DRAFTS = [
  {
    key: "to-finish:california-square",
    type: "WINE",
    fields: { name: "California Square", attributes: { style: "RED" } },
    confirmedFields: ["name"],
  },
  {
    key: "to-finish:hay-loft-pils",
    type: "BEER",
    fields: { name: "Hay Loft Pils" },
    confirmedFields: ["name"],
  },
] as const;

/** The failed read the boards draw ("Too blurry to read · Failed · Retake"). */
export const TO_FINISH_FAILED = {
  key: "to-finish:failed-read",
  type: "WINE",
  photo: "x_w054.jpg",
} as const;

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

/** `owner`'s cellar named `name`: one they created. Never another person's cellar of that name. */
export async function ownCellar(
  ownerId: string,
  name: string,
): Promise<string> {
  const row = await one<{ id: string }>(
    sql`select id from cellars where created_by_id = ${ownerId}::uuid and name = ${name} order by created_at limit 1`,
  );
  if (row === undefined) throw new Error(`no cellar "${name}" of ${ownerId}`);
  return row.id;
}

/**
 * The FAILED row's values, checked: the photo and the cellar must be `userId`'s own (the actor
 * never writes another person's file or cellar onto an onboarding).
 */
export function failedOnboardingRow(a: {
  id: string;
  userId: string;
  fileOwnerId: string;
  fileId: string;
  cellarId: string;
  cellarOwnerId: string;
  itemType: string;
}) {
  if (a.fileOwnerId !== a.userId)
    throw new Error("the failed read's photo must be the viewer's own upload");
  if (a.cellarOwnerId !== a.userId)
    throw new Error("the failed read must aim at the viewer's own cellar");
  return {
    id: a.id,
    userId: a.userId,
    status: "FAILED" as const,
    itemType: a.itemType,
    frontLabelImageId: a.fileId,
    cellarId: a.cellarId,
  };
}

export async function seedToFinish(email: string): Promise<void> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const home = await ownCellar(me, "Home Cellar");
  for (const d of TO_FINISH_DRAFTS) {
    const id = fixtureId(d.key);
    if (
      await exists(
        sql`select 1 from item_onboardings where id = ${id}::uuid and status = 'NEEDS_DETAILS'`,
      )
    )
      continue;
    await run(
      email,
      OPEN_ITEM_DRAFT,
      { draftId: id, type: d.type },
      "ItemOnboarding",
    );
    const saved = await run(
      email,
      SAVE_DRAFT,
      {
        input: {
          onboardingId: id,
          cellarId: home,
          fields: d.fields,
          confirmedFields: d.confirmedFields,
          vintageAnswer: "UNANSWERED",
        },
      },
      "ItemOnboarding",
    );
    if (saved?.status !== "NEEDS_DETAILS")
      throw new Error(
        `to-finish draft ${d.key} saved as ${String(saved?.status)}`,
      );
  }
  const id = fixtureId(TO_FINISH_FAILED.key);
  if (await exists(sql`select 1 from item_onboardings where id = ${id}::uuid`))
    return;
  const fileId = await uploadPhoto(
    email,
    TO_FINISH_FAILED.photo,
    `photo:${TO_FINISH_FAILED.key}`,
    "label-front",
  );
  const owner = await one<{ uploaded_by: string | null }>(
    sql`select uploaded_by from files where id = ${fileId}::uuid`,
  );
  const row = failedOnboardingRow({
    id,
    userId: me,
    fileOwnerId: owner?.uploaded_by ?? "",
    fileId,
    cellarId: home,
    cellarOwnerId: me,
    itemType: TO_FINISH_FAILED.type,
  });
  await exists(sql`
    insert into item_onboardings (id, user_id, status, item_type, front_label_image_id, cellar_id)
    values (${row.id}::uuid, ${row.userId}::uuid, ${row.status}, ${row.itemType},
            ${row.frontLabelImageId}::uuid, ${row.cellarId}::uuid)
    on conflict (id) do nothing
    returning 1
  `);
}

/* ── Makers with places (H-6, A32 / Q-94) ──────────────────────────────────────────────── */

/** A place `me` added and a maker it serves: the maker page's places section draws these. */
export const PLACE_BRANDS = [
  { place: "Lakeside Tap House", brand: "Russian River Brewing Company" },
  { place: "Isthmus Bottle Shop", brand: "Ridge Vineyards" },
  { place: "Copper Still Cocktail Room", brand: "Del Maguey" },
] as const;

const LINK_PLACE_BRAND = gql`
  mutation FixtureLinkPlaceBrand($placeId: ID!, $input: LinkPlaceBrandInput!) {
    linkPlaceBrand(placeId: $placeId, input: $input) {
      __typename
      ... on Error { message }
    }
  }
`;

export async function seedPlaceBrands(email: string): Promise<number> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  let linked = 0;
  for (const pb of PLACE_BRANDS) {
    // Only a place `me` created: linking is the place creator's, and never someone else's place.
    const place = await one<{ id: string }>(
      sql`select id from places where name = ${pb.place} and created_by = ${me}::uuid order by created_at limit 1`,
    );
    const brand = await one<{ id: string }>(
      sql`select id from brands where name = ${pb.brand} order by created_at limit 1`,
    );
    if (place === undefined || brand === undefined) {
      console.log(
        `[recast] no ${place === undefined ? `place ${pb.place}` : `brand ${pb.brand}`}; skipped`,
      );
      continue;
    }
    await run(
      email,
      LINK_PLACE_BRAND,
      {
        placeId: place.id,
        input: { brandId: brand.id, relationshipType: "serves" },
      },
      "PlaceBrand",
    );
    linked++;
  }
  return linked;
}

/* ── The Home fixtures' social states (A37, A39) ───────────────────────────────────────── */

const REMOVE_FRIEND = gql`
  mutation FixtureRemoveFriend($userId: ID!) {
    removeFriend(userId: $userId) {
      __typename
      ... on Error { message }
    }
  }
`;
const REJECT_FRIEND_REQUEST = gql`
  mutation FixtureRejectFriendRequest($requestId: ID!) {
    rejectFriendRequest(requestId: $requestId) {
      __typename
      ... on Error { message }
    }
  }
`;
const SEND_FRIEND_REQUEST = gql`
  mutation FixtureSendFriendRequest($userId: ID!) {
    sendFriendRequest(userId: $userId) {
      __typename
      ... on FriendRequest { id }
      ... on Error { message }
    }
  }
`;
const ACCEPT_FRIEND_REQUEST = gql`
  mutation FixtureAcceptFriendRequest($requestId: ID!) {
    acceptFriendRequest(requestId: $requestId) {
      __typename
      ... on Error { message }
    }
  }
`;

/**
 * Who `me` unfriends: the other side of every friendship row that has `me` on one side. A row
 * between two other people is never `me`'s to remove.
 */
export function friendsOf(
  me: string,
  rows: readonly { user_id: string; friend_id: string }[],
): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.user_id === me && r.friend_id !== me) out.add(r.friend_id);
    else if (r.friend_id === me && r.user_id !== me) out.add(r.user_id);
  }
  return [...out];
}

/** "Items, no friends": `me` keeps every item and check-in, and has no friend and no request. */
export async function unfriendAll(email: string): Promise<number> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const rows = await db().execute<{ user_id: string; friend_id: string }>(
    sql`select user_id::text, friend_id::text from friends where user_id = ${me}::uuid or friend_id = ${me}::uuid`,
  );
  const friends = friendsOf(me, rows.rows);
  for (const f of friends)
    await run(email, REMOVE_FRIEND, { userId: f }, "RemoveFriendPayload");
  const pending = await db().execute<{ id: string }>(
    sql`select id::text from friend_requests where friend_id = ${me}::uuid and status = 'PENDING'`,
  );
  for (const r of pending.rows)
    await run(
      email,
      REJECT_FRIEND_REQUEST,
      { requestId: r.id },
      "RejectFriendRequestPayload",
    );
  return friends.length;
}

/** "Friends, no friend activity": `me` and test2 are friends, and neither has logged anything. */
export async function befriend(
  email: string,
  otherEmail: string,
): Promise<void> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const other = await userIdFor(otherEmail, "run `bun run dev:seed` first");
  if (
    await exists(
      sql`select 1 from friends where (user_id = ${me}::uuid and friend_id = ${other}::uuid) or (user_id = ${other}::uuid and friend_id = ${me}::uuid)`,
    )
  )
    return;
  const sent = await run(
    email,
    SEND_FRIEND_REQUEST,
    { userId: other },
    "FriendRequest",
  );
  await run(
    otherEmail,
    ACCEPT_FRIEND_REQUEST,
    { requestId: sent?.id },
    "AcceptFriendRequestPayload",
  );
}

/* ── The fix round's additions to `full` (fx-seed, F-31) ──────────────────────────────── */

/**
 * D22 (H-31): how many places `me` has been to and not ranked, the leading "Been there, not
 * ranked" section of a place list's add sheet (Q-47). They are picked from the places already in
 * `full`: approved, open, on none of `me`'s lists and not yet in `me`'s places, first by name, so
 * every apply picks the same three.
 */
export const VISITED_UNRANKED = 3;

/** Cellars-desktop item-pour (H-31): one Ridge bottle in Home Cellar, opened today, all left. */
export const OPENED_BOTTLE = {
  cellar: "Home Cellar",
  wine: "Ridge Lytton Springs",
  percentageRemaining: 100,
} as const;

/** Cellars-Pour edit-check (H-22, A14): the label read guessed Ridge's variety, unconfirmed. */
export const AI_GUESS = {
  wine: "Ridge Lytton Springs",
  field: "variety",
} as const;

const RECORD_VISIT = gql`
  mutation FixtureRecordVisit($input: RecordPlaceInteractionInput!) {
    recordPlaceInteraction(input: $input) {
      __typename
      ... on PlaceInteraction { id }
      ... on Error { message }
    }
  }
`;
const UPDATE_CELLAR_ITEM = gql`
  mutation FixtureOpenBottle($cellarId: ID!, $cellarItemId: ID!, $input: UpdateCellarItemInput!) {
    updateCellarItem(cellarId: $cellarId, cellarItemId: $cellarItemId, input: $input) {
      __typename
      ... on CellarItem { id }
      ... on Error { message }
    }
  }
`;

/**
 * The places to mark visited: `need` minus those already visited-and-unranked, from `candidates`
 * (in order), skipping any that is ranked or already one of `me`'s places.
 */
export function pickVisitedUnranked(a: {
  need: number;
  already: number;
  candidates: readonly { id: string; name: string }[];
  ranked: ReadonlySet<string>;
  mine: ReadonlySet<string>;
}): { id: string; name: string }[] {
  const left = Math.max(0, a.need - a.already);
  return a.candidates
    .filter((p) => !a.ranked.has(p.id) && !a.mine.has(p.id))
    .slice(0, left);
}

/**
 * An onboarding's `defaults` and `confirmed_fields` with `field` marked as the label read's guess
 * ("check"), and no longer confirmed: what `Item.unconfirmedFields` reads (drafts-collection-actor
 * `guessedFieldsOf` minus `confirmed_fields`). Every other key is kept.
 */
export function withGuess(
  defaults: unknown,
  confirmed: readonly string[],
  field: string,
): { defaults: Record<string, unknown>; confirmedFields: string[] } {
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const base = isObj(defaults) ? { ...defaults } : {};
  const levels = isObj(base.fieldConfidence) ? { ...base.fieldConfidence } : {};
  levels[field] = "check";
  return {
    defaults: { ...base, fieldConfidence: levels },
    confirmedFields: confirmed.filter((f) => f !== field),
  };
}

/** D22: `me` marks VISITED_UNRANKED places visited, with no rating, on none of `me`'s lists. */
export async function seedVisitedUnranked(email: string): Promise<string[]> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const ranked = await db().execute<{ id: string }>(sql`
    select distinct i.place_id::text as id from tier_list_items i
      join tier_lists l on l.id = i.tier_list_id
     where l.created_by_id = ${me}::uuid and i.place_id is not null
  `);
  const mine = await db().execute<{ id: string; visited: boolean }>(sql`
    select place_id::text as id, (is_visited and rating is null) as visited
      from user_place_interactions where user_id = ${me}::uuid
  `);
  const rankedIds = new Set(ranked.rows.map((r) => r.id));
  const already = mine.rows.filter(
    (r) => r.visited && !rankedIds.has(r.id),
  ).length;
  const candidates = await db().execute<{ id: string; name: string }>(sql`
    select p.id::text, p.name from places p
      left join place_google_enrichments g on g.place_id = p.id
     where p.review_status = 'approved' and p.street_address is not null
       and g.google_business_status is distinct from 'CLOSED_PERMANENTLY'
     order by p.name, p.id
  `);
  const picks = pickVisitedUnranked({
    need: VISITED_UNRANKED,
    already,
    candidates: candidates.rows,
    ranked: rankedIds,
    mine: new Set(mine.rows.map((r) => r.id)),
  });
  for (const p of picks)
    await run(
      email,
      RECORD_VISIT,
      { input: { placeId: p.id, isVisited: true } },
      "PlaceInteraction",
    );
  return picks.map((p) => p.name);
}

/** H-31: one Ridge bottle in `me`'s Home Cellar opened on the fixture day, 100% left. */
export async function seedOpenedBottle(email: string): Promise<string> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const cellarId = await ownCellar(me, OPENED_BOTTLE.cellar);
  const opened = await one<{ id: string }>(sql`
    select ci.id from cellar_items ci join wines w on w.id = ci.wine_id
     where ci.cellar_id = ${cellarId}::uuid and w.name = ${OPENED_BOTTLE.wine}
       and ci.open_at is not null and ci.empty_at is null limit 1
  `);
  if (opened !== undefined) return "already open";
  const bottle = await one<{ id: string }>(sql`
    select ci.id from cellar_items ci join wines w on w.id = ci.wine_id
     where ci.cellar_id = ${cellarId}::uuid and w.name = ${OPENED_BOTTLE.wine}
       and ci.empty_at is null
     order by ci.created_at, ci.id limit 1
  `);
  if (bottle === undefined)
    throw new Error(
      `no ${OPENED_BOTTLE.wine} bottle in ${OPENED_BOTTLE.cellar}`,
    );
  await run(
    email,
    UPDATE_CELLAR_ITEM,
    {
      cellarId,
      cellarItemId: bottle.id,
      input: {
        openAt: daysAgo(0, 18).toISOString(),
        percentageRemaining: OPENED_BOTTLE.percentageRemaining,
      },
    },
    "CellarItem",
  );
  return "opened";
}

/**
 * H-22: Ridge's variety as an unconfirmed AI guess for `me`. A direct write, like the FAILED
 * onboarding above: only the label-reading model (`ItemOnboardingActor`) writes `defaults`, so the
 * API offers no way to set one. The row is the wine's own onboarding, which must be `me`'s.
 */
export async function seedAiGuess(email: string): Promise<void> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const row = await one<{
    id: string;
    userId: string;
    defaults: unknown;
    confirmed: string[];
  }>(sql`
    select o.id, o.user_id as "userId", o.defaults, o.confirmed_fields as confirmed
      from wines w join item_onboardings o on o.id = w.item_onboarding_id
     where w.name = ${AI_GUESS.wine} and w.created_by_id = ${me}::uuid
     order by w.created_at limit 1
  `);
  if (row === undefined)
    throw new Error(`no ${AI_GUESS.wine} of ${email}'s with an onboarding`);
  if (row.userId !== me)
    throw new Error(`${AI_GUESS.wine}'s onboarding is not ${email}'s`);
  const next = withGuess(row.defaults, row.confirmed ?? [], AI_GUESS.field);
  await db().execute(sql`
    update item_onboardings
       set defaults = ${JSON.stringify(next.defaults)}::jsonb,
           confirmed_fields = array_remove(confirmed_fields, ${AI_GUESS.field})
     where id = ${row.id}::uuid
  `);
}
