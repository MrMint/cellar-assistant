/**
 * Stage `where` (qa2 PR 2; Drink-tonight `at-cellar`, Check-in-from-add `next-door`): two of
 * test@test.com's cellars get a place, through the API (`createPlace`, `updateCellar`).
 * - Lake House Fridge is alone at its place, so opening the app there is being at that cellar.
 * - Home Cellar is about 10 m from Copper Still Cocktail Room, a bar that is test's own, so a
 *   photo taken there goes to the cellar and not to a check-in (LB7).
 *
 * `demo` and `full` already have the other two: Lakeside Tap House is test's with no cellar near
 * (`place`), and Lantern Row Cocktail Bar is in the catalog, someone else's, with nothing of
 * test's within 25 m (`unsaved`). The one direct write approves the two places, as `scale` does
 * for its own: only an admin can. The other renews the canning dates Drink tonight reads at Lake
 * House Fridge (`lib/closing.ts`).
 */
import { fixtureId, gql, run } from "../lib/api.ts";
import { ownCellar } from "../lib/boards-seed.ts";
import { renewClosing } from "../lib/closing.ts";
import { db, exists, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

const ME = "test@test.com";

export const stage = {
  name: "where",
  line: "a place for Lake House Fridge (alone) and for Home Cellar (beside a bar of test's own)",
  users: [{ key: "me", email: ME }],
} as const satisfies StageInfo;

/** The two cellars' places; the harness opens a step at one with `geolocation <lat>,<lng>`. */
export const CELLAR_PLACES = [
  {
    key: "place:where-lake-house",
    cellar: "Lake House Fridge",
    name: "Lake House",
    street: "4910 Lake Mendota Dr",
    postcode: "53705",
    lat: 43.0921,
    lng: -89.4631,
  },
  {
    key: "place:where-home",
    cellar: "Home Cellar",
    name: "King Street Flats",
    street: "120 King St",
    postcode: "53703",
    lat: 43.07628,
    lng: -89.38483,
  },
] as const;

const CREATE_PLACE = gql`
  mutation FixtureWhereCreatePlace($input: CreatePlaceInput!) {
    createPlace(input: $input) {
      __typename
      ... on CreatePlacePayload { place { id } }
      ... on Error { message }
    }
  }
`;
const UPDATE_CELLAR = gql`
  mutation FixtureWhereUpdateCellar($cellarId: ID!, $input: UpdateCellarInput!) {
    updateCellar(cellarId: $cellarId, input: $input) {
      __typename
      ... on Cellar { id }
      ... on Error { message }
    }
  }
`;

async function main(): Promise<void> {
  const me = await userIdFor(ME, "run `bun run dev:seed` first");
  for (const p of CELLAR_PLACES) {
    const placeId = fixtureId(p.key);
    if (!(await exists(sql`select 1 from places where id = ${placeId}::uuid`)))
      await run(
        ME,
        CREATE_PLACE,
        {
          input: {
            placeId,
            name: p.name,
            categories: ["other"],
            location: { lat: p.lat, lng: p.lng },
            streetAddress: p.street,
            locality: "Madison",
            region: "WI",
            postcode: p.postcode,
            countryCode: "US",
          },
        },
        "CreatePlacePayload",
      );
    await db().execute(sql`
      update places set review_status = 'approved', reviewed_at = coalesce(reviewed_at, now())
      where id = ${placeId}::uuid and review_status is distinct from 'approved'
    `);
    await run(
      ME,
      UPDATE_CELLAR,
      { cellarId: await ownCellar(me, p.cellar), input: { placeId } },
      "Cellar",
    );
    console.log(`[where] ${p.cellar} is at ${p.name}`);
  }
  const renewed = await renewClosing((text, values) =>
    db().$client.query(text, values),
  );
  if (renewed === 0) throw new Error("no canning date to renew");
}

if (import.meta.main) await runStage("where", main);
