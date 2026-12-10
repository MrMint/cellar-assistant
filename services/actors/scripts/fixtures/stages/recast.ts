/**
 * Stage `recast` (boards-recast plan, SD): on top of `scale`, the main account's (test@test.com,
 * `me`) records that the recast boards draw and the corpus did not have:
 *
 *  - a brand with no bottles anywhere (`/brands/<id>`'s "No drinks yet"), made with `resolveBrand`;
 *  - a permanently closed place, approved and on the map (`/places/<id>`);
 *  - a place whose review was rejected, visible to `me` alone (`/places/<id>`);
 *  - an approved place with no street address (`/places/<id>`'s details without an address);
 *  - an empty place tier list named “Empty list” (`/tier-lists/<id>`), made with `createTierList`;
 *  - a menu scan still waiting to be read, and one that failed (`/map/scans/<id>`), each at its
 *    own place, so `demo`'s completed scan stays the newest at Lakeside Tap House (H5-86: the
 *    place page's sample reads it);
 *  - the AI review's suggested categories on `me`'s pending place and on the rejected one;
 *  - the two catalogue tequilas the WHICH_ONE read matches (`drafts`' `WHICH_ONE`), so the
 *    capture strip's sure, needs-you and queue steps share `full` (H5-87 HF-2).
 *
 * Already in `full` and so not made here: finished bottles and tea items (`scale`'s corpus),
 * a pending friend request to `me` (lena's, `scale`), friends' FRIENDS cellars (`demo`).
 *
 *   bun run dev:fixture full        # demo, scale, then this; from the worktree root
 *
 * ## Through the API, as `me`
 *
 * The brand, the places (each saved by `me` with `recordPlaceInteraction`, so the cast names it),
 * the list and the scans' image upload go through the GraphQL API. The exceptions
 * write to Postgres directly, each a state only a background job reaches:
 *
 *  1. **Place verdicts.** `createPlace` leaves a place `pending` until the AI review lands. This
 *     sets `review_status` to `approved` on the closed and the addressless place (as `scale`
 *     does) and to `rejected`,
 *     with a `rejection_reason`, on the other: the columns `PlaceActor`'s review writes. A review
 *     job that runs later skips a decided place.
 *  2. **Closed.** Google enrichment (`place_google_enrichments`) is written only by
 *     `PlaceActor`'s Google lookup, which needs a Places key a dev stack lacks. This writes the
 *     row with `google_business_status = 'CLOSED_PERMANENTLY'`, the value the place page reads.
 *  3. **Scans.** `createMenuScan` enqueues `MenuScanActor.process`, which needs the vision model,
 *     so its outcome would depend on the stack's AI provider and the hour. As `demo` does for its
 *     completed scan, this inserts the `menu_scans` rows: one `pending` with no job (the app's
 *     "still reading" state, held), one `failed` with a stored failure in the format
 *     `MenuScanActor` writes (`@cellar-assistant/contracts`'s `formatStoredFailure`).
 *  4. **Suggestions.** `suggested_categories` is the AI review's advisory output, written only by
 *     `PlaceActor`'s review; this writes it on `me`'s pending place and the rejected one, each
 *     from `PLACE_CATEGORIES` and not already on the place.
 *
 * Ids are hashed from stable keys, so a second run on the same database finds and skips them.
 */
import { daysAgo, fixtureId, gql, MIDDAY_UTC, run } from "../lib/api.ts";
import { blankPng } from "../lib/blank-png.ts";
import {
  befriend,
  OPENED_BOTTLE,
  seedPlaceBrands,
  seedToFinish,
  seedUnvisitedPlace,
  seedVisitedUnranked,
  unfriendAll,
} from "../lib/boards-seed.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import {
  NO_CELLAR_VIEWER,
  normalizeReviewNotes,
  RECIPE_FIXTURES,
  RIDGE_FIXTURES,
  type RidgeMode,
  seedCheckDetailsGuess,
  seedDiscoverLists,
  seedFriendPicks,
  seedListPhotos,
  seedNoCellarViewer,
  seedReadyInsights,
  setRecipeState,
  setRidgeBottle,
} from "../lib/seed-5b.ts";
import type { StageInfo } from "../types.ts";
import { seedToFinishReads, seedWhichOneCatalog } from "./drafts.ts";

export { blankPng };

const ME = "test@test.com";

export const stage = {
  name: "recast",
  line: "on top of scale: an empty brand and list, closed, rejected and addressless places, a waiting and a failed menu scan",
  users: [
    { key: "me", email: ME },
    { key: NO_CELLAR_VIEWER.key, email: NO_CELLAR_VIEWER.email },
  ],
  // An `--only` run makes no one: `friends-quiet` (first-run + befriend) has no newcomer to sign
  // in as, and its cast export got a 401 for one (FI1-28).
  usersFor: (args: readonly string[]) =>
    recastMode(args) === "all"
      ? [
          { key: "me", email: ME },
          { key: NO_CELLAR_VIEWER.key, email: NO_CELLAR_VIEWER.email },
        ]
      : [{ key: "me", email: ME }],
} as const satisfies StageInfo;

/** What this stage makes, by stable key; tests read it. */
export const RECAST = {
  brand: { key: "brand:thornapple", name: "Thornapple Ridge Distilling" },
  places: [
    {
      key: "place:larkspur",
      verdict: "closed",
      name: "Larkspur Wine Room",
      categories: ["wine_bar"],
      description: "A narrow wine bar with a long by-the-glass list.",
      street: "1450 Williamson St",
      postcode: "53703",
      lat: 43.0823,
      lng: -89.3712,
    },
    {
      key: "place:quarry-lane",
      verdict: "rejected",
      name: "Quarry Lane Bottle Shop",
      categories: ["liquor_store"],
      description: "Bottles to go.",
      street: "2310 Atwood Ave",
      postcode: "53704",
      lat: 43.0941,
      lng: -89.3477,
      reason:
        "We couldn't confirm a bottle shop at this address. Check the street number and add a photo of the storefront.",
    },
    {
      key: "place:fennel-cart",
      verdict: "approved",
      name: "Fennel Street Coffee Cart",
      categories: ["coffee_shop"],
      description: "A coffee cart that parks by the lake on weekend mornings.",
      lat: 43.0712,
      lng: -89.3796,
    },
  ],
  tierList: { name: "Empty list", listType: "place" },
  /** Direct write (4): the AI review's suggestions, by place name (H5-86, mine and rejected). */
  suggestions: [
    { place: "Night Heron Mezcaleria", categories: ["bar", "restaurant"] },
    {
      place: "Quarry Lane Bottle Shop",
      categories: ["beer_wine_and_spirits", "wine_shop"],
    },
  ],
  scans: [
    {
      key: "scan:waiting",
      status: "pending",
      daysAgo: 0,
      // H5-86: its own place, so Lakeside's newest scan is `demo`'s read one (the sample).
      place: "Sakura Izakaya",
    },
    {
      key: "scan:failed",
      status: "failed",
      daysAgo: 1,
      // H-46: its own place, so the place page draws the failed scan and not the waiting one.
      place: "Hollow Oak Brewing",
      error:
        "VALIDATION: the menu photo could not be read: the text is too blurred to make out",
    },
  ],
  /**
   * FD-D6 (FR-9): Ridge's onboarding keeps a front label photograph, so its edit page offers
   * Re-read label (`correction.canRereadLabel`: an onboarding with a front or back label).
   * The demo seed confirms Ridge from a draft with no photo, which already gives it the
   * onboarding Suggest details needs; only the label was missing.
   */
  ridgeLabel: { key: "file:ridge-label", wine: OPENED_BOTTLE.wine },
} as const;

const RESOLVE_BRAND = gql`
  mutation FixtureResolveBrand($name: String!) {
    resolveBrand(name: $name) {
      __typename
      ... on Brand { id }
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
const RECORD_PLACE_INTERACTION = gql`
  mutation FixtureRecordPlaceInteraction($input: RecordPlaceInteractionInput!) {
    recordPlaceInteraction(input: $input) {
      __typename
      ... on PlaceInteraction { id }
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

async function stepBrand(): Promise<void> {
  const b = RECAST.brand;
  await run(ME, RESOLVE_BRAND, { name: b.name }, "Brand");
  console.log(`[recast] brand “${b.name}”`);
}

/** Direct writes (1) and (2). */
async function stepPlaces(me: string): Promise<void> {
  for (const p of RECAST.places) {
    const id = fixtureId(p.key);
    if (!(await exists(sql`select 1 from places where id = ${id}::uuid`))) {
      const recent = await one<{ n: number }>(
        sql`select count(*)::int n from places where created_by = ${me}::uuid and created_at >= now() - interval '24 hours'`,
      );
      if ((recent?.n ?? 0) >= 25) {
        throw new Error(
          `${ME} has made 25 places in the last 24 hours; createPlace would refuse “${p.name}”`,
        );
      }
      await run(
        ME,
        CREATE_PLACE,
        {
          input: {
            placeId: id,
            name: p.name,
            categories: p.categories,
            description: p.description,
            location: { lat: p.lat, lng: p.lng },
            ...("street" in p
              ? {
                  streetAddress: p.street,
                  locality: "Madison",
                  region: "WI",
                  postcode: p.postcode,
                }
              : {}),
            countryCode: "US",
          },
        },
        "CreatePlacePayload",
      );
    }
    if (p.verdict === "rejected") {
      await db().execute(sql`
        update places
           set review_status = 'rejected', rejection_reason = ${p.reason},
               reviewed_at = coalesce(reviewed_at, now()), updated_at = now()
         where id = ${id}::uuid and review_status is distinct from 'rejected'
      `);
    } else {
      await db().execute(sql`
        update places
           set review_status = 'approved', reviewed_at = coalesce(reviewed_at, now()), updated_at = now()
         where id = ${id}::uuid and review_status is distinct from 'approved'
      `);
    }
    if (p.verdict === "closed") {
      await db().execute(sql`
        insert into place_google_enrichments (place_id, google_place_id, google_name,
          google_formatted_address, google_business_status, resolved_via, details_fetched_at)
        values (${id}::uuid, ${`fixture-${p.key}`}, ${p.name},
          ${`${p.street}, Madison, WI ${p.postcode}, USA`}, 'CLOSED_PERMANENTLY', 'text_search', now())
        on conflict (place_id) do update set google_business_status = 'CLOSED_PERMANENTLY'
      `);
    }
    // Saved, so it is among `me`'s places: on the map's list, and in the cast by name.
    await run(
      ME,
      RECORD_PLACE_INTERACTION,
      { input: { placeId: id, wantToVisit: true } },
      "PlaceInteraction",
    );
    console.log(`[recast] place “${p.name}” (${p.verdict})`);
  }
}

async function stepTierList(me: string): Promise<void> {
  const t = RECAST.tierList;
  if (
    await exists(
      sql`select 1 from tier_lists where created_by_id = ${me}::uuid and name = ${t.name}`,
    )
  ) {
    console.log(`[recast] list “${t.name}” already there`);
    return;
  }
  await run(
    ME,
    CREATE_TIER_LIST,
    {
      input: {
        name: t.name,
        listType: t.listType,
        privacy: "PRIVATE",
        startFrom: "EMPTY",
      },
    },
    "TierList",
  );
  console.log(`[recast] list “${t.name}”`);
}

/** A blank PNG uploaded as `ME` through the API under `key`, once; returns the file id. */
async function uploadBlank(key: string, kind: string): Promise<string> {
  const fileId = fixtureId(key);
  if (
    await exists(
      sql`select 1 from files where id = ${fileId}::uuid and verified_at is not null`,
    )
  )
    return fileId;
  const target = await run(
    ME,
    CREATE_UPLOAD_TARGET,
    { fileId, input: { kind, contentType: "image/png" } },
    "UploadTarget",
  );
  const put = await fetch(String(target?.uploadUrl), {
    method: "PUT",
    headers: { "content-type": "image/png" },
    body: new Uint8Array(blankPng()),
  });
  if (!put.ok)
    throw new Error(`${key} image PUT: ${put.status} ${await put.text()}`);
  await run(ME, VERIFY_UPLOAD, { fileId }, "File");
  return fileId;
}

/**
 * Direct write (5), like `seedAiGuess`: only `ItemOnboardingActor` writes an onboarding's
 * photos, so the API has no way to add one after the fact. The row is Ridge's own onboarding,
 * which must be `me`'s, and only its front label is set.
 */
async function stepRidgeLabel(me: string): Promise<void> {
  const { wine, key } = RECAST.ridgeLabel;
  const row = await one<{ id: string; userId: string }>(sql`
    select o.id, o.user_id as "userId"
      from wines w join item_onboardings o on o.id = w.item_onboarding_id
     where w.name = ${wine} and w.created_by_id = ${me}::uuid
     order by w.created_at limit 1
  `);
  if (row === undefined)
    throw new Error(`no ${wine} of ${ME}'s with an onboarding: run demo first`);
  if (row.userId !== me) throw new Error(`${wine}'s onboarding is not ${ME}'s`);
  const fileId = await uploadBlank(key, "label-front");
  await db().execute(sql`
    update item_onboardings set front_label_image_id = ${fileId}::uuid
     where id = ${row.id}::uuid
  `);
  console.log(`[recast] ${wine}: a front label photo on its onboarding`);
}

/** Direct write (3); each scan's image is uploaded through the API first. */
async function stepScans(me: string): Promise<void> {
  // The place `demo`'s completed scan is of; a scan that names its own place sits there instead.
  const demoAt = await one<{ placeId: string }>(
    sql`select place_id as "placeId" from menu_scans where user_id = ${me}::uuid and place_id is not null order by created_at limit 1`,
  );
  if (demoAt === undefined)
    throw new Error(`${ME} has no menu scan: run the demo stage first`);
  for (const s of RECAST.scans) {
    const at =
      "place" in s ? await placeNamed(s.place) : { placeId: demoAt.placeId };
    const id = fixtureId(s.key);
    if (await exists(sql`select 1 from menu_scans where id = ${id}::uuid`)) {
      console.log(`[recast] scan ${s.key} already there`);
      continue;
    }
    const fileId = await uploadBlank(`file:${s.key}`, "menu-scan");
    const when = daysAgo(s.daysAgo, MIDDAY_UTC + 1).toISOString();
    const failed = s.status === "failed";
    await db().execute(sql`
      insert into menu_scans (id, user_id, place_id, original_image_id, processing_status,
        processing_error, scanned_at, processed_at, created_at, updated_at)
      values (${id}::uuid, ${me}::uuid, ${at.placeId}::uuid, ${fileId}::uuid, ${s.status},
        ${failed ? s.error : null}, ${when}::timestamptz,
        ${failed ? when : null}::timestamptz, ${when}::timestamptz, ${when}::timestamptz)
    `);
    console.log(`[recast] scan ${s.key} (${s.status})`);
  }
}

/** Direct write (4), on `me`'s own places only: the review never suggests on another's. */
async function stepSuggestions(me: string): Promise<void> {
  for (const g of RECAST.suggestions) {
    const { placeId } = await placeNamed(g.place);
    const done = await db().execute<{ id: string }>(sql`
      update places
         set suggested_categories = string_to_array(${g.categories.join(",")}, ',')
       where id = ${placeId}::uuid and created_by = ${me}::uuid
      returning id
    `);
    if (done.rows.length !== 1)
      throw new Error(`“${g.place}” is not ${ME}'s place`);
    console.log(`[recast] suggestions on “${g.place}”`);
  }
}

/** The place named `name` (the demo seed's places are unique by name). */
async function placeNamed(name: string): Promise<{ placeId: string }> {
  const row = await one<{ placeId: string }>(
    sql`select id as "placeId" from places where name = ${name} order by created_at limit 1`,
  );
  if (row === undefined) throw new Error(`no place “${name}”: run demo first`);
  return row;
}

/**
 * `--only unfriend`: "items, no friends" (A37) on top of full. `--only befriend`: "friends, no
 * friend activity" (A39) on top of first-run. With no flag, the recast states and the phase 5A
 * additions (To finish rows, makers with places) and the fix round's (visited-unranked places)
 * and 5B's (review notes the client reads, four photos on the place list's top four). Ridge stays
 * as the boards draw it, two sealed bottles and no AI guess (FR-2), with a front label photo on its
 * onboarding so its edit page offers Re-read label (FD-D6); `--only ridge-open`,
 * `ridge-empty`, `ridge-sealed` and `ridge-guess` give a step that needs more its own fixture;
 * `recipe-draft` and `recipe-private` turn the Espresso Martini into that state (F-168).
 */
export const ONLY_MODES = [
  "unfriend",
  "befriend",
  ...RIDGE_FIXTURES,
  ...RECIPE_FIXTURES,
] as const;
export type RecastMode = "all" | (typeof ONLY_MODES)[number];

export function recastMode(argv: readonly string[]): RecastMode {
  const i = argv.indexOf("--only");
  if (i === -1) return "all";
  const v = argv[i + 1];
  const mode = ONLY_MODES.find((m) => m === v);
  if (mode !== undefined) return mode;
  throw new Error(
    `recast --only takes ${ONLY_MODES.join(", ")}, not ${String(v)}`,
  );
}

async function main(): Promise<void> {
  const mode = recastMode(process.argv.slice(2));
  if (mode === "unfriend") {
    console.log(`[recast] unfriended ${await unfriendAll(ME)}`);
    return;
  }
  if (mode === "befriend") {
    await befriend(ME, "test2@test.com");
    console.log("[recast] test and test2 are friends");
    return;
  }
  if (mode === "recipe-draft" || mode === "recipe-private") {
    console.log(`[recast] ${await setRecipeState(ME, mode)}`);
    return;
  }
  if (mode !== "all") {
    console.log(
      `[recast] ${await setRidgeBottle(ME, mode satisfies RidgeMode)}`,
    );
    return;
  }
  const me = await userIdFor(ME, "run `bun run dev:seed` first");
  await stepBrand();
  await stepPlaces(me);
  await stepTierList(me);
  await stepScans(me);
  await stepSuggestions(me);
  await stepRidgeLabel(me);
  await seedToFinish(ME);
  console.log(`[recast] makers linked to places: ${await seedPlaceBrands(ME)}`);
  console.log(
    `[recast] visited, unranked: ${(await seedVisitedUnranked(ME)).join(", ")}`,
  );
  console.log(`[recast] untouched place: ${await seedUnvisitedPlace(ME)}`);
  console.log(`[recast] notes made readable: ${await normalizeReviewNotes()}`);
  console.log(`[recast] list photos: ${(await seedListPhotos(ME)).join(", ")}`);
  console.log(`[recast] Discover lists: ${await seedDiscoverLists(ME)}`);
  console.log(
    `[recast] friend's picks: ${(await seedFriendPicks(ME)).join(", ")}`,
  );
  console.log(`[recast] ready insights: ${await seedReadyInsights(ME)}`);
  console.log(
    `[recast] check-details guess: ${await seedCheckDetailsGuess(ME)} style`,
  );
  console.log(
    `[recast] no-cellar viewer: deleted ${await seedNoCellarViewer()} starter cellar(s)`,
  );
  console.log(
    `[recast] which-one tequilas: ${(await seedWhichOneCatalog()).length}`,
  );
  console.log(
    `[recast] To finish reads: ${(await seedToFinishReads()).join(", ")}`,
  );
}

if (import.meta.main) await runStage("recast", main);
