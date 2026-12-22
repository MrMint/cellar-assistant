/**
 * `Query.mapInView` (MC-tiles, L30): addressed by the viewer alone, filters
 * passed through to `MapActor.inView`, `totalCount` from the actor's count.
 */
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { MAX_PLACE_RANK_IDS, MAX_TOWN_TIER_LIST_IDS } from "../limits.ts";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const PLACE = {
  kind: "place",
  placeId: "22222222-2222-4222-8222-222222222222",
  name: "Quarry Lane Bottle Shop",
  location: { lng: -89.4, lat: 43.07 },
  primaryCategory: "wine_shop",
  categories: ["wine_shop"],
  rating: 4.5,
  confidence: 0.9,
  isVerified: true,
  reviewStatus: "approved",
  ratingCount: 12,
  myBand: null,
  photoFileId: null,
  closedPermanently: true,
};

const DOC = `{
  mapInView(
    bounds: { west: -90, south: 43, east: -89, north: 44 }
    categories: ["wine_shop"]
    kinds: ["wine", "bar"]
    minRating: 4
    tierListIds: ["33333333-3333-4333-8333-333333333333"]
    visitStatus: UNVISITED
    first: 10
  ) {
    __typename
    ... on MapInViewConnection {
      totalCount
      edges { node { id name rating ratingCount closedPermanently } }
    }
  }
}`;

describe("Query.mapInView", () => {
  it("lists the actor's rows and its total, for the viewer's own actor", async () => {
    const { invoke, calls } = stubSidecar({
      "MapActor.inView": () => ({
        entries: [{ cursor: "offset:0", node: PLACE }],
        hasNextPage: true,
        hasPreviousPage: false,
        totalCount: 23,
        total: 23,
      }),
    });
    const result = await execute({
      schema,
      document: parse(DOC),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.mapInView).toEqual({
      __typename: "MapInViewConnection",
      totalCount: 23,
      edges: [
        {
          node: {
            id: PLACE.placeId,
            name: PLACE.name,
            rating: 4.5,
            ratingCount: 12,
            closedPermanently: true,
          },
        },
      ],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorId).toBe(viewer.id);
    expect(calls[0]?.args[1]).toEqual({
      bounds: { west: -90, south: 43, east: -89, north: 44 },
      filters: {
        categories: ["wine_shop"],
        // F-30: the kind chips, passed through for the actor to match.
        kinds: ["wine", "bar"],
        minRating: 4,
        tierListIds: ["33333333-3333-4333-8333-333333333333"],
        visitStatus: "unvisited",
      },
    });
  });

  it("refuses an anonymous viewer without calling the actor", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await execute({
      schema,
      document: parse(DOC),
      contextValue: testContext(invoke, null),
    });
    expect(calls).toHaveLength(0);
    const typename = (result.data?.mapInView as { __typename?: string })
      ?.__typename;
    expect(typename).toMatch(/Forbidden/);
  });

  it("refuses a tierListIds that is not a uuid as input, not a 22P02 (F-11)", async () => {
    for (const field of ["mapInView", "mapBrowse"]) {
      const { invoke, calls } = stubSidecar({});
      const result = await execute({
        schema,
        document: parse(`{
          ${field}(
            bounds: { west: -90, south: 43, east: -89, north: 44 }
            tierListIds: ["abc"]
          ) { __typename ... on Error { message } }
        }`),
        contextValue: testContext(invoke, viewer),
      });
      expect(calls).toHaveLength(0);
      const data = result.data?.[field] as
        { __typename?: string; message?: string } | undefined;
      expect(result.errors ?? data?.__typename).toBeDefined();
      expect(
        `${data?.__typename ?? ""} ${data?.message ?? ""} ${result.errors?.[0]?.message ?? ""}`,
      ).toMatch(/Validation.*not a tier list id: abc|not a tier list id: abc/);
    }
  });
});

describe("Query.mapBrowse kinds (C2-6, F-30)", () => {
  it("passes the kind chips through to MapActor.browse", async () => {
    const { invoke, calls } = stubSidecar({
      "MapActor.browse": () => ({
        entries: [{ cursor: "offset:0", node: PLACE }],
        hasNextPage: false,
        hasPreviousPage: false,
      }),
    });
    const result = await execute({
      schema,
      document: parse(`{
        mapBrowse(
          bounds: { west: -90, south: 43, east: -89, north: 44 }
          kinds: ["coffee"]
        ) {
          __typename
          ... on MapEntryConnection { edges { node { __typename } } }
        }
      }`),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorId).toBe(viewer.id);
    expect(calls[0]?.args[1]).toMatchObject({
      bounds: { west: -90, south: 43, east: -89, north: 44 },
      kinds: ["coffee"],
    });
  });
});

describe("Query.myPlaceRanks (H5-90 / F-148)", () => {
  const LIST_ID = "33333333-3333-4333-8333-333333333333";
  const DOC_RANKS = (ids: readonly string[], from = "") => `{
    myPlaceRanks(placeIds: ${JSON.stringify(ids)}${from}) {
      __typename
      ... on MapPlaceRankConnection { edges { node { placeId rank band listId listName of } } }
      ... on Error { message }
    }
  }`;

  it("asks the viewer's own MapActor for the ids and fromListId, and answers its rows", async () => {
    const row = {
      placeId: PLACE.placeId,
      rank: 205,
      band: 3,
      listId: LIST_ID,
      listName: "Everywhere",
      of: 205,
    };
    const { invoke, calls } = stubSidecar({ "MapActor.ranks": () => [row] });
    const result = await execute({
      schema,
      document: parse(DOC_RANKS([PLACE.placeId], `, fromListId: "${LIST_ID}"`)),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.myPlaceRanks).toEqual({
      __typename: "MapPlaceRankConnection",
      edges: [{ node: row }],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorId).toBe(viewer.id);
    expect(calls[0]?.args[1]).toEqual({
      placeIds: [PLACE.placeId],
      fromListId: LIST_ID,
    });
  });

  it("refuses more than MAX_PLACE_RANK_IDS ids before any actor runs", async () => {
    const { invoke, calls } = stubSidecar({});
    const ids = Array.from(
      { length: MAX_PLACE_RANK_IDS + 1 },
      (_, i) => `22222222-2222-4222-8222-${String(i).padStart(12, "0")}`,
    );
    const result = await execute({
      schema,
      document: parse(DOC_RANKS(ids)),
      contextValue: testContext(invoke, viewer),
    });
    expect(calls).toHaveLength(0);
    const data = result.data?.myPlaceRanks as
      { __typename?: string; message?: string } | undefined;
    expect(
      `${data?.__typename ?? ""} ${data?.message ?? ""} ${result.errors?.[0]?.message ?? ""}`,
    ).toMatch(/at most 200/);
  });

  it("refuses an anonymous viewer and a malformed id without calling the actor", async () => {
    for (const [ids, who] of [
      [[PLACE.placeId], null],
      [["abc"], viewer],
    ] as const) {
      const { invoke, calls } = stubSidecar({});
      const result = await execute({
        schema,
        document: parse(DOC_RANKS(ids)),
        contextValue: testContext(invoke, who),
      });
      expect(calls).toHaveLength(0);
      const data = result.data?.myPlaceRanks as
        { __typename?: string } | undefined;
      expect(result.errors ?? data?.__typename).toBeDefined();
      expect(data?.__typename ?? "error").not.toBe("MapPlaceRankConnection");
    }
  });
});

describe("Query.mapTownPoints (H5-156 / F-144)", () => {
  const LIST_ID = "33333333-3333-4333-8333-333333333333";
  const DOC_TOWNS = (ids: readonly string[]) => `{
    mapTownPoints(tierListIds: ${JSON.stringify(ids)}) {
      __typename
      ... on MapTownPointConnection { edges { node { placeId lng lat town primaryCategory categories } } }
      ... on Error { message }
    }
  }`;

  it("asks the viewer's own MapActor for the lists' places and answers them with their towns", async () => {
    const rows = [
      {
        placeId: PLACE.placeId,
        lng: -89.4,
        lat: 43.07,
        town: "Townsville",
        primaryCategory: "pub",
        categories: ["pub", "bar"],
      },
      {
        placeId: PLACE.placeId,
        lng: -87.9,
        lat: 43.04,
        town: null,
        primaryCategory: null,
        categories: [],
      },
    ];
    const { invoke, calls } = stubSidecar({ "MapActor.towns": () => rows });
    const result = await execute({
      schema,
      document: parse(DOC_TOWNS([LIST_ID])),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.mapTownPoints).toEqual({
      __typename: "MapTownPointConnection",
      edges: rows.map((node) => ({ node })),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorId).toBe(viewer.id);
    expect(calls[0]?.args[1]).toEqual({ tierListIds: [LIST_ID] });
  });

  it("refuses an anonymous viewer, a malformed id and too many lists without calling the actor", async () => {
    const many = Array.from(
      { length: MAX_TOWN_TIER_LIST_IDS + 1 },
      (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, "0")}`,
    );
    for (const [ids, who] of [
      [[LIST_ID], null],
      [["abc"], viewer],
      [many, viewer],
    ] as const) {
      const { invoke, calls } = stubSidecar({});
      const result = await execute({
        schema,
        document: parse(DOC_TOWNS(ids)),
        contextValue: testContext(invoke, who),
      });
      expect(calls).toHaveLength(0);
      const data = result.data?.mapTownPoints as
        { __typename?: string } | undefined;
      expect(result.errors ?? data?.__typename).toBeDefined();
      expect(data?.__typename ?? "error").not.toBe("MapTownPointConnection");
    }
  });
});
