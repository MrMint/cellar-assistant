/**
 * `Query.mapInView` (MC-tiles, L30): addressed by the viewer alone, filters
 * passed through to `MapActor.inView`, `totalCount` from the actor's count.
 */
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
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
};

const DOC = `{
  mapInView(
    bounds: { west: -90, south: 43, east: -89, north: 44 }
    categories: ["wine_shop"]
    minRating: 4
    tierListIds: ["33333333-3333-4333-8333-333333333333"]
    visitStatus: UNVISITED
    first: 10
  ) {
    __typename
    ... on MapInViewConnection {
      totalCount
      edges { node { id name rating ratingCount } }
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
        | { __typename?: string; message?: string }
        | undefined;
      expect(result.errors ?? data?.__typename).toBeDefined();
      expect(
        `${data?.__typename ?? ""} ${data?.message ?? ""} ${result.errors?.[0]?.message ?? ""}`,
      ).toMatch(/Validation.*not a tier list id: abc|not a tier list id: abc/);
    }
  });
});
