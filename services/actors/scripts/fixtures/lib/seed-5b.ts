/**
 * Phase 5B's fixture additions, run by `recast` (and two of them as their own fixtures):
 *
 *  - **Notes (ITM-52, H5-48).** A review's `text` is a JSON column whose shape the client owns:
 *    a string, a Lexical state, or `{ body }` (`rich-text.ts` `richTextFromReviewText`). The demo
 *    seed wrote `{ text: "…" }`, which the client reads as no note, so Ridge's note never showed.
 *    `normalizeReviewNotes` rewrites every such row to the plain string.
 *  - **Place photos (H-46, F-190).** Place photos come only from Google enrichment, which a dev
 *    stack cannot reach. `seedListPhotos` gives four places of `me`'s place list one photo each: a
 *    tinted PNG uploaded through the API, and the `place_google_photos` row `PlaceActor`'s
 *    enrichment would write. They are #2 to #5, never the list's #1: Places-Place `ranked-top`
 *    draws #1 with the map and its pin, and Social-Lists draws no four-photo strip (LST-49 needs
 *    the top four all photographed, which no cast list is).
 *  - **Ridge's bottle (H5-45, FR-2).** `full` leaves Ridge as the boards draw it (A1): two sealed
 *    bottles and no AI guess. A step that needs more gets its own fixture: `ridge-open` opens one
 *    bottle on the fixture day (the pour steps), `ridge-empty` opens it at 0%, so the bottle block
 *    asks "Finished it?" (finish-ask), `ridge-guess` puts the label read's guess on Ridge's variety
 *    (edit-check's check card). `ridge-sealed` seals any open one again (open-bottle).
 */
import { deflateSync } from "node:zlib";
import { eventually, fixtureId, gql, run, signUp } from "./api.ts";
import {
  OPENED_BOTTLE,
  ownCellar,
  seedAiGuess,
  seedOpenedBottle,
  withGuess,
} from "./boards-seed.ts";
import { db, exists, one, sql, userIdFor } from "./db.ts";

/* ── notes ──────────────────────────────────────────────────────────────────────────── */

/**
 * The plain note a `{ text: "…" }` review body stands for, or null when `value` is any shape the
 * client already reads (a string, a Lexical state, `{ body }`) or holds no words.
 */
export function legacyNote(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const o = value as Record<string, unknown>;
  if ("root" in o || "body" in o) return null;
  const t = o.text;
  return typeof t === "string" && t.trim() !== "" ? t : null;
}

/** The part of the stages' handle `normalizeReviewNotes` uses; a test hands in a fake. */
export interface NotesDb {
  execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }>;
  transaction: <T>(fn: (tx: NotesDb) => Promise<T>) => Promise<T>;
}

/**
 * Every `{ text }` review body rewritten as its plain string; returns how many. The rewrite runs
 * with triggers off (`session_replication_role = replica`, as `demo`'s `settleDates` does):
 * `item_reviews`' BEFORE UPDATE trigger sets `updated_at = now()`, and the item page's
 * "Your rating · <date>" read the run's wall clock (FI2-11).
 */
export async function normalizeReviewNotes(
  handle: NotesDb = db() as unknown as NotesDb,
): Promise<number> {
  const rows = (await handle.execute(sql`
    select id, text from item_reviews
     where text is not null and json_typeof(text) = 'object'
  `)) as { rows: { id: string; text: unknown }[] };
  const notes = rows.rows.flatMap((r) => {
    const note = legacyNote(r.text);
    return note === null ? [] : [{ id: r.id, note }];
  });
  if (notes.length === 0) return 0;
  await handle.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    for (const { id, note } of notes)
      await tx.execute(sql`
        update item_reviews set text = ${JSON.stringify(note)}::json where id = ${id}::uuid
      `);
  });
  return notes.length;
}

/* ── place photos ───────────────────────────────────────────────────────────────────── */

/** The place list whose places #2 to #5 get photos; the boards' "Every place" list. */
export const PHOTO_LIST = "Every place I've been, ranked";
export const PHOTO_COUNT = 4;
/** One tint per photo, in rank order: dusk, brick, moss, slate. */
export const PHOTO_TINTS: readonly (readonly [number, number, number])[] = [
  [74, 62, 92],
  [140, 72, 52],
  [72, 104, 70],
  [64, 84, 104],
];

/**
 * A `w`×`h` RGB PNG in `rgb`, darkening toward the foot: a stand-in photo that reads as one
 * (`blankPng` is a grey menu nothing can read).
 */
export function tintedPng(
  rgb: readonly [number, number, number],
  w = 320,
  h = 240,
): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const at = y * (w * 3 + 1);
    raw[at] = 0;
    const k = 1 - (0.45 * y) / h;
    for (let x = 0; x < w; x++) {
      raw[at + 1 + x * 3] = Math.round(rgb[0] * k);
      raw[at + 2 + x * 3] = Math.round(rgb[1] * k);
      raw[at + 3 + x * 3] = Math.round(rgb[2] * k);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const x of b) c = (crcTable[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A list's entries in the order the list draws them: band high to low, then position. */
export function topOf<T extends { band: number; position: number }>(
  entries: readonly T[],
  n: number,
): T[] {
  return [...entries]
    .sort((a, b) => b.band - a.band || a.position - b.position)
    .slice(0, n);
}

/**
 * The places that get a photo: #2 to #(n + 1) in the list's order. The #1 keeps its map hero
 * (Places-Place `ranked-top`), and with #1 bare the list card draws no strip (LST-49), as the
 * Lists board does.
 */
export function photoTargets<T extends { band: number; position: number }>(
  entries: readonly T[],
  n: number,
): T[] {
  return topOf(entries, n + 1).slice(1);
}

const CREATE_UPLOAD_TARGET = gql`
  mutation FixturePlacePhotoTarget($fileId: ID, $input: CreateUploadTargetInput!) {
    createUploadTarget(fileId: $fileId, input: $input) {
      __typename
      ... on UploadTarget { fileId uploadUrl }
      ... on Error { message }
    }
  }
`;
const VERIFY_UPLOAD = gql`
  mutation FixturePlacePhotoVerify($fileId: ID!) {
    verifyUpload(fileId: $fileId) {
      __typename
      ... on File { id }
      ... on Error { message }
    }
  }
`;

/**
 * H-46 / F-190: one photo on each of places #2 to #5 of `me`'s PHOTO_LIST and none on its #1 (a
 * run before F-190 photographed it); returns the photographed names.
 */
export async function seedListPhotos(email: string): Promise<string[]> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const list = await one<{ id: string }>(sql`
    select id from tier_lists where created_by_id = ${me}::uuid and name = ${PHOTO_LIST}
     order by created_at limit 1
  `);
  if (list === undefined)
    throw new Error(`no list “${PHOTO_LIST}” of ${email}`);
  const entries = await db().execute<{
    placeId: string;
    name: string;
    band: number;
    position: number;
  }>(sql`
    select i.place_id as "placeId", p.name, i.band, i.position
      from tier_list_items i join places p on p.id = i.place_id
     where i.tier_list_id = ${list.id}::uuid and i.place_id is not null
  `);
  const top = photoTargets(entries.rows, PHOTO_COUNT);
  if (top.length < PHOTO_COUNT)
    throw new Error(
      `“${PHOTO_LIST}” has ${top.length + 1} places, not ${PHOTO_COUNT + 1}`,
    );
  const first = topOf(entries.rows, 1)[0];
  if (first !== undefined)
    await db().execute(sql`
      delete from place_google_photos
       where id = ${fixtureId(`place-photo:${first.placeId}`)}::uuid
    `);
  for (const [n, p] of top.entries()) {
    const has = await one<{ n: number }>(sql`
      select count(*)::int n from place_google_photos
       where place_id = ${p.placeId}::uuid and storage_file_id is not null
    `);
    if ((has?.n ?? 0) > 0) continue;
    const fileId = fixtureId(`file:place-photo:${p.placeId}`);
    const target = await run(
      email,
      CREATE_UPLOAD_TARGET,
      { fileId, input: { kind: "place-photo", contentType: "image/png" } },
      "UploadTarget",
    );
    const put = await fetch(String(target?.uploadUrl), {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body: new Uint8Array(tintedPng(PHOTO_TINTS[n] ?? [96, 96, 96])),
    });
    if (!put.ok)
      throw new Error(`place photo PUT: ${put.status} ${await put.text()}`);
    await run(email, VERIFY_UPLOAD, { fileId }, "File");
    await db().execute(sql`
      insert into place_google_photos (id, place_id, google_photo_name, storage_file_id,
        width, height, attributions, display_order)
      values (${fixtureId(`place-photo:${p.placeId}`)}::uuid, ${p.placeId}::uuid,
        ${`places/fixture-${p.placeId}/photos/0`}, ${fileId}::uuid, 320, 240,
        ${JSON.stringify([{ displayName: "Fixture" }])}::jsonb, 0)
      on conflict (id) do nothing
    `);
  }
  return top.map((p) => p.name);
}

/* ── Ridge's bottle ─────────────────────────────────────────────────────────────────── */

const UPDATE_CELLAR_ITEM = gql`
  mutation FixtureRidgeBottle($cellarId: ID!, $cellarItemId: ID!, $input: UpdateCellarItemInput!) {
    updateCellarItem(cellarId: $cellarId, cellarItemId: $cellarItemId, input: $input) {
      __typename
      ... on CellarItem { id }
      ... on Error { message }
    }
  }
`;

/** What each Ridge mode writes on the opened bottle. */
export const RIDGE_MODES = {
  /** open-bottle: no bottle open, so the block offers `Open one`. */
  "ridge-sealed": { openAt: null, percentageRemaining: 100 },
  /** finish-ask: the open bottle at 0%, so the block asks "Finished it?". */
  "ridge-empty": { percentageRemaining: 0 },
} as const;
/** Every Ridge fixture: the two above, and the two that add to `full` without a bottle write. */
export const RIDGE_FIXTURES = [
  "ridge-open",
  "ridge-empty",
  "ridge-sealed",
  "ridge-guess",
] as const;
export type RidgeMode = (typeof RIDGE_FIXTURES)[number];

/** Ridge as `mode` says, on top of `full` (which leaves both bottles sealed and no guess). */
export async function setRidgeBottle(
  email: string,
  mode: RidgeMode,
): Promise<string> {
  if (mode === "ridge-guess") {
    await seedAiGuess(email);
    return `${OPENED_BOTTLE.wine}: an AI guess on its variety`;
  }
  if (mode === "ridge-open" || mode === "ridge-empty") {
    const opened = await seedOpenedBottle(email);
    if (mode === "ridge-open") return `${OPENED_BOTTLE.wine}: ${opened}`;
  }
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const cellarId = await ownCellar(me, OPENED_BOTTLE.cellar);
  const bottle = await one<{ id: string }>(sql`
    select ci.id from cellar_items ci join wines w on w.id = ci.wine_id
     where ci.cellar_id = ${cellarId}::uuid and w.name = ${OPENED_BOTTLE.wine}
       and ci.open_at is not null and ci.empty_at is null
     order by ci.created_at, ci.id limit 1
  `);
  if (bottle === undefined) {
    if (mode === "ridge-sealed") return `${OPENED_BOTTLE.wine}: none open`;
    throw new Error(`no open ${OPENED_BOTTLE.wine} bottle`);
  }
  const input = RIDGE_MODES[mode];
  await run(
    email,
    UPDATE_CELLAR_ITEM,
    { cellarId, cellarItemId: bottle.id, input },
    "CellarItem",
  );
  if ("openAt" in input) {
    // The API may keep an open date it is sent null for; a sealed bottle has none.
    await db().execute(sql`
      update cellar_items set open_at = null where id = ${bottle.id}::uuid
    `);
  }
  return `${OPENED_BOTTLE.wine}: ${mode}`;
}

/* ── A recipe's share states (F-168) ────────────────────────────────────────────────── */

/**
 * Cellars-Bottles' `recipe-draft` and `recipe-private` share the published recipe's page, so each
 * gets its own fixture that turns the one recipe into that state, leaving `full` as the other
 * boards draw it. A draft is AI output its author has not reviewed (private first, D22); the API
 * cannot make a published recipe a draft again, so both are written to the row.
 */
export const RECIPE_STATE_RECIPE = "Espresso Martini";
export const RECIPE_FIXTURES = ["recipe-draft", "recipe-private"] as const;
export type RecipeMode = (typeof RECIPE_FIXTURES)[number];
export const RECIPE_MODES = {
  "recipe-draft": { privacy: "PRIVATE", isDraft: true },
  "recipe-private": { privacy: "PRIVATE", isDraft: false },
} as const satisfies Record<
  RecipeMode,
  { privacy: "PRIVATE"; isDraft: boolean }
>;

/** `email`'s Espresso Martini as `mode` says; throws when they have no such recipe. */
export async function setRecipeState(
  email: string,
  mode: RecipeMode,
): Promise<string> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const { privacy, isDraft } = RECIPE_MODES[mode];
  const hit = await db().execute<{ id: string }>(sql`
    update recipes set privacy = ${privacy}, is_draft = ${isDraft}
     where created_by_id = ${me}::uuid and name = ${RECIPE_STATE_RECIPE}
    returning id
  `);
  if (hit.rows.length === 0)
    throw new Error(`${email} has no recipe named ${RECIPE_STATE_RECIPE}`);
  return `${RECIPE_STATE_RECIPE}: ${mode}`;
}

/* ── Discover lists (H5-70) ─────────────────────────────────────────────────────────── */

/** Discover pages six at a time, so seven lists make its `Show more in Discover`. */
export const DISCOVER_PAGE = 6;

/**
 * Public place lists by people `me` is not friends with: /tier-lists shows them under
 * Discover only when the owner is neither `me` nor a friend (collection-sections.ts).
 */
export const DISCOVER_LISTS: readonly { owner: string; name: string }[] = [
  { owner: "lena.okafor@demo.test", name: "Patios worth the drive" },
  { owner: "lena.okafor@demo.test", name: "Late-night spots" },
  { owner: "lena.okafor@demo.test", name: "Where I take visitors" },
  { owner: "lena.okafor@demo.test", name: "Quiet bars for a weeknight" },
  { owner: "theo.lindqvist@demo.test", name: "Taprooms, ranked" },
  { owner: "theo.lindqvist@demo.test", name: "Best bottle shops" },
  { owner: "theo.lindqvist@demo.test", name: "Coffee before the hike" },
];

/** H5-70: DISCOVER_LISTS, three places each; refuses an owner who is `me` or a friend. */
export async function seedDiscoverLists(email: string): Promise<number> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const places = await db().execute<{ id: string }>(sql`
    select id from places order by name, id limit 9
  `);
  if (places.rows.length < 3) throw new Error("Discover lists need places");
  for (const [n, list] of DISCOVER_LISTS.entries()) {
    const owner = await userIdFor(list.owner, "run `bun run dev:seed` first");
    const friend = await one<{ n: number }>(sql`
      select count(*)::int n from friends
       where (user_id = ${me}::uuid and friend_id = ${owner}::uuid)
          or (user_id = ${owner}::uuid and friend_id = ${me}::uuid)
    `);
    if (owner === me || (friend?.n ?? 0) > 0)
      throw new Error(
        `${list.owner} is ${email} or a friend: not a Discover list`,
      );
    const listId = fixtureId(`discover:${list.name}`);
    await db().execute(sql`
      insert into tier_lists (id, name, created_by_id, privacy, list_type)
      values (${listId}::uuid, ${list.name}, ${owner}::uuid, 'PUBLIC', 'place')
      on conflict (id) do nothing
    `);
    for (let i = 0; i < 3; i++) {
      const place = places.rows[(n + i * 3) % places.rows.length];
      if (place === undefined) continue;
      await db().execute(sql`
        insert into tier_list_items (id, tier_list_id, band, position, place_id)
        values (${fixtureId(`discover:${list.name}:${i}`)}::uuid, ${listId}::uuid,
          ${5 - i}, 0, ${place.id}::uuid)
        on conflict (id) do nothing
      `);
    }
  }
  return DISCOVER_LISTS.length;
}

/* ── A friend's picks for Try this next (H5-195, F-193) ─────────────────────────────── */

/**
 * Insights' "Try this next" offers what a friend ranked in their top two bands
 * (`FRIEND_PICK_MIN_BAND`) on a list `me` may see, among places `me` hasn't visited, rated or
 * logged a drink at (tier-list-suggestions `untriedBy`). `full` had none: "Every place" holds
 * every approved place, all visited. So these are new, invented places a friend made, approved,
 * on the friend's FRIENDS list, and never touched by `me`.
 */
export const FRIEND_PICKS = {
  by: "maya.chen@demo.test",
  list: "Maya's Madison picks",
  places: [
    {
      key: "place:friend-pick:lantern-row",
      name: "Lantern Row Cocktail Bar",
      categories: ["cocktail_bar"],
      street: "118 King St",
      postcode: "53703",
      lat: 43.0749,
      lng: -89.3816,
      band: 5,
    },
    {
      key: "place:friend-pick:prairie-smoke",
      name: "Prairie Smoke Taproom",
      categories: ["brewery", "taproom"],
      street: "2210 Atwood Ave",
      postcode: "53704",
      lat: 43.0921,
      lng: -89.3502,
      band: 5,
    },
    {
      key: "place:friend-pick:foxglove",
      name: "Foxglove Coffee Works",
      categories: ["coffee_shop"],
      street: "1406 Regent St",
      postcode: "53711",
      lat: 43.0681,
      lng: -89.4092,
      band: 4,
    },
  ],
} as const;

const CREATE_FRIEND_PLACE = gql`
  mutation FixtureCreateFriendPick($input: CreatePlaceInput!) {
    createPlace(input: $input) {
      __typename
      ... on CreatePlacePayload { place { id } }
      ... on Error { message }
    }
  }
`;

/** H5-195: FRIEND_PICKS made (once), approved and ranked by the friend; throws if `me` touched one. */
export async function seedFriendPicks(email: string): Promise<string[]> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const p = FRIEND_PICKS;
  const owner = await userIdFor(p.by, "run `bun run dev:seed` first");
  const friend = await one<{ n: number }>(sql`
    select count(*)::int n from friends
     where (user_id = ${me}::uuid and friend_id = ${owner}::uuid)
        or (user_id = ${owner}::uuid and friend_id = ${me}::uuid)
  `);
  if ((friend?.n ?? 0) === 0)
    throw new Error(`${p.by} is not ${email}'s friend: no friend's picks`);
  const listId = fixtureId(`friend-picks:${p.list}`);
  await db().execute(sql`
    insert into tier_lists (id, name, created_by_id, privacy, list_type)
    values (${listId}::uuid, ${p.list}, ${owner}::uuid, 'FRIENDS', 'place')
    on conflict (id) do nothing
  `);
  for (const [n, place] of p.places.entries()) {
    const id = fixtureId(place.key);
    if (!(await exists(sql`select 1 from places where id = ${id}::uuid`)))
      await run(
        p.by,
        CREATE_FRIEND_PLACE,
        {
          input: {
            placeId: id,
            name: place.name,
            categories: place.categories,
            location: { lat: place.lat, lng: place.lng },
            streetAddress: place.street,
            locality: "Madison",
            region: "WI",
            postcode: place.postcode,
            countryCode: "US",
          },
        },
        "CreatePlacePayload",
      );
    await db().execute(sql`
      update places
         set review_status = 'approved', reviewed_at = coalesce(reviewed_at, now()), updated_at = now()
       where id = ${id}::uuid and review_status is distinct from 'approved'
    `);
    const touched = await exists(sql`
      select 1 from user_place_interactions
       where place_id = ${id}::uuid and user_id = ${me}::uuid
         and (is_visited or rating is not null)
      union all
      select 1 from check_ins where place_id = ${id}::uuid and user_id = ${me}::uuid
      union all
      select 1 from tier_list_items i join tier_lists l on l.id = i.tier_list_id
       where i.place_id = ${id}::uuid and l.created_by_id = ${me}::uuid
    `);
    if (touched)
      throw new Error(`${email} has been to or ranked ${place.name}`);
    await db().execute(sql`
      insert into tier_list_items (id, tier_list_id, band, position, place_id)
      values (${fixtureId(`friend-picks:${place.key}`)}::uuid, ${listId}::uuid,
        ${place.band}, ${p.places.slice(0, n).filter((q) => q.band === place.band).length}, ${id}::uuid)
      on conflict (id) do nothing
    `);
  }
  return p.places.map((place) => place.name);
}

/* ── Ready insights (H5-74) ─────────────────────────────────────────────────────────── */

/** The insights panel's payload (tier-list adapter `aiInsightsFromJson`); every heading shows. */
export const READY_INSIGHTS = {
  palateProfile:
    "You rank rooms by the glass in front of you: lively taps and a short, sharp cocktail list beat a long menu.",
  archetype: "The Taproom Regular",
  archetypeDescription:
    "Your top places pour what they make, and you go back to the ones that change the board.",
  hotTake: "A great patio cannot save a flat pint.",
  blindSpots: "Wine bars and coffee roasters barely show up in your top half.",
  recommendation: "Try a natural-wine bar with a by-the-glass list.",
} as const;

/**
 * H5-194 / F-192: when the READY insights were written. A fixed moment before the fixture clock
 * (2026-12-02T18:00 local) and the Tier-list board's byline (`generatedAt: '2026-11-30'`), at
 * midday across US zones, so the byline reads the same day on every apply.
 */
export const READY_INSIGHTS_AT = "2026-11-30T18:00:00.000Z";

/** H5-74: READY insights on `me`'s PHOTO_LIST, so no AI call is needed to show them. */
export async function seedReadyInsights(email: string): Promise<string> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const done = await db().execute<{ id: string }>(sql`
    update tier_lists
       set ai_insights = ${JSON.stringify({ ...READY_INSIGHTS, generatedAt: READY_INSIGHTS_AT })}::jsonb,
           insights_generated_at = ${READY_INSIGHTS_AT}::timestamptz, insights_requested_at = null,
           insights_failure = null, insights_failed_at = null, insights_retry_at = null
     where created_by_id = ${me}::uuid and name = ${PHOTO_LIST}
     returning id
  `);
  if (done.rows.length !== 1)
    throw new Error(`no list “${PHOTO_LIST}” of ${email}`);
  return PHOTO_LIST;
}

/* ── A viewer with no cellar (H5-77, Cellars-Bottles nocellar) ──────────────────────────── */

/**
 * The board's `nocellar` is the item page's Add sheet for someone who keeps no cellar: "No cellar
 * yet" · "Make a cellar". Sign-up makes a starter cellar, so this account signs up and deletes it
 * through the API (an empty cellar's delete is the owner's to make).
 */
export const NO_CELLAR_VIEWER = {
  key: "newcomer",
  email: "nell.newcomer@demo.test",
  name: "Nell Newcomer",
} as const;

const DELETE_CELLAR = gql`
  mutation FixtureDeleteCellar($cellarId: ID!) {
    deleteCellar(cellarId: $cellarId) {
      __typename
      ... on Error { message }
    }
  }
`;

/** H5-77: NO_CELLAR_VIEWER with no cellar of their own and none shared; returns how many it deleted. */
export async function seedNoCellarViewer(): Promise<number> {
  const before = await one<{ id: string }>(
    sql`select id from "user" where email = ${NO_CELLAR_VIEWER.email}`,
  );
  await signUp(NO_CELLAR_VIEWER);
  const id = await userIdFor(NO_CELLAR_VIEWER.email, "sign-up did not land");
  // The starter cellar is made a moment after sign-up (the outbox): wait for it on a new account,
  // or the delete below finds nothing and the cellar lands after.
  if (before === undefined)
    await eventually(
      () =>
        exists(sql`select 1 from cellars where created_by_id = ${id}::uuid`),
      `${NO_CELLAR_VIEWER.email}'s starter cellar`,
    );
  const owned = await db().execute<{ id: string; n: number }>(sql`
    select c.id, (select count(*)::int from cellar_items ci where ci.cellar_id = c.id) n
      from cellars c where c.created_by_id = ${id}::uuid
  `);
  for (const c of owned.rows) {
    if (c.n > 0)
      throw new Error(`${NO_CELLAR_VIEWER.email}'s cellar ${c.id} holds items`);
    await run(
      NO_CELLAR_VIEWER.email,
      DELETE_CELLAR,
      { cellarId: c.id },
      "DeletedCellar",
    );
  }
  const left = await one<{ n: number }>(sql`
    select count(*)::int n from cellars c
     where c.created_by_id = ${id}::uuid
        or exists (select 1 from cellar_owners o where o.cellar_id = c.id and o.user_id = ${id}::uuid)
  `);
  if ((left?.n ?? 0) !== 0)
    throw new Error(
      `${NO_CELLAR_VIEWER.email} still keeps ${left?.n} cellar(s)`,
    );
  return owned.rows.length;
}

/* ── Check details (H5-75, Add-bottle check-details) ────────────────────────────────────── */

/** The board's check card asks `Style · Geuze` on the item just added: Boon, a beer of `me`'s. */
export const CHECK_DETAILS_GUESS = {
  beer: "Boon Oude Geuze Mariage Parfait",
  field: "style",
} as const;

/** H5-75: Boon's style as the label read's unconfirmed guess, on its own onboarding (`me`'s). */
export async function seedCheckDetailsGuess(email: string): Promise<string> {
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const row = await one<{
    id: string;
    defaults: unknown;
    confirmed: string[];
  }>(sql`
    select o.id, o.defaults, o.confirmed_fields as confirmed
      from beers b join item_onboardings o on o.id = b.item_onboarding_id
     where b.name = ${CHECK_DETAILS_GUESS.beer} and o.user_id = ${me}::uuid
     order by b.created_at limit 1
  `);
  if (row === undefined)
    throw new Error(`no ${CHECK_DETAILS_GUESS.beer} onboarded by ${email}`);
  const next = withGuess(
    row.defaults,
    row.confirmed ?? [],
    CHECK_DETAILS_GUESS.field,
  );
  await db().execute(sql`
    update item_onboardings
       set defaults = ${JSON.stringify(next.defaults)}::jsonb,
           confirmed_fields = array_remove(confirmed_fields, ${CHECK_DETAILS_GUESS.field})
     where id = ${row.id}::uuid
  `);
  return CHECK_DETAILS_GUESS.beer;
}
