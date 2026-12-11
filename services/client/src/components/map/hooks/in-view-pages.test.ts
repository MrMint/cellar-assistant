import { describe, expect, it } from "bun:test";
import { joinInViewPages, nextInViewCursor } from "./in-view-pages";
import { inViewFrom } from "./useMapList";

const BOUNDS = { north: 1, south: -1, east: 1, west: -1 };
const VARS = { bounds: BOUNDS, first: 100 };

const node = (n: number) => ({
  __typename: "MapPlace" as const,
  id: `p${n}`,
  name: `Place ${n}`,
  categories: ["bar"],
  primaryCategory: "bar",
  rating: null,
  confidence: null,
  isVerified: true,
  reviewStatus: null,
  ratingCount: null,
  myBand: null,
  photo: null,
  location: { lng: 0, lat: 0 },
});

const page = (from: number, count: number, endCursor: string | null) => ({
  __typename: "MapInViewConnection" as const,
  totalCount: 130,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
  edges: Array.from({ length: count }, (_, i) => ({ node: node(from + i) })),
});

const answered = (
  data: ReturnType<typeof page>,
  after: string | null = null,
) => ({
  data: { mapInView: data },
  operation: { variables: { ...VARS, after } },
});

const FILTERS = {
  bounds: BOUNDS,
  itemTypes: [],
  minRating: undefined,
  visitStatuses: [],
};

describe("F-271: the In view list reads every page", () => {
  it("lists all 130 places the head counts, from two pages", () => {
    const first = answered(page(0, 100, "c100"));
    const second = answered(page(100, 30, null), "c100");
    const joined = joinInViewPages([first, second, undefined]);
    const inView = inViewFrom(joined, FILTERS);
    expect(inView?.places).toHaveLength(130);
    expect(inView?.total).toBe(130);
  });

  it("asks for the next page only while there is one, for the same view", () => {
    const first = answered(page(0, 100, "c100"));
    expect(nextInViewCursor(first, first)).toBe("c100");
    const last = answered(page(100, 30, null), "c100");
    expect(nextInViewCursor(last, first)).toBeNull();
    expect(nextInViewCursor(undefined, first)).toBeNull();
  });

  it("drops a later page read for a view the map has left", () => {
    const first = answered(page(0, 100, "c100"));
    const stale = {
      ...answered(page(100, 30, null), "c100"),
      operation: {
        variables: {
          bounds: { ...BOUNDS, north: 2 },
          first: 100,
          after: "c100",
        },
      },
    };
    const inView = inViewFrom(joinInViewPages([first, stale]), FILTERS);
    expect(inView?.places).toHaveLength(100);
  });

  it("never fires the old box's next page once the map has a new box", () => {
    // Box A's pages 1 and 2 have answered; the map has settled on box B and
    // its first page is in flight, so urql still holds A's answers for both.
    const first = answered(page(0, 100, "c100"));
    const second = answered(page(100, 100, "c200"), "c100");
    expect(nextInViewCursor(second, first, VARS)).toBe("c200");
    const boxB = { ...VARS, bounds: { ...BOUNDS, east: 2 } };
    expect(nextInViewCursor(second, first, boxB)).toBeNull();
    expect(nextInViewCursor(first, first, { ...boxB, after: null })).toBeNull();
    // Key order in the variables does not make a view new.
    expect(
      nextInViewCursor(first, first, {
        first: 100,
        after: "x",
        bounds: BOUNDS,
      }),
    ).toBe("c100");
  });

  it("is null before the first page answers", () => {
    expect(joinInViewPages([undefined, undefined])).toBeUndefined();
  });
});
