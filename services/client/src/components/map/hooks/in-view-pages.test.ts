import { describe, expect, it } from "bun:test";
import {
  InViewChain,
  type InViewPageState,
  joinInViewPages,
  nextInViewCursor,
} from "./in-view-pages";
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

/** A fetch that records each request and answers when told to. */
function wire() {
  const requests: {
    view: string;
    after: string;
    signal: AbortSignal;
    answer: (page: InViewPageState) => void;
  }[] = [];
  const chain = new InViewChain<string>(
    (view, after, signal) =>
      new Promise((resolve) => {
        requests.push({ view, after, signal, answer: resolve });
      }),
  );
  return { chain, requests };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("FR-3: later In view pages load on demand", () => {
  it("asks for nothing past page 1 until the list asks", () => {
    const { chain, requests } = wire();
    chain.reset("box-a", "c100", "box-a");
    expect(requests).toHaveLength(0);
    expect(chain.current.hasMore).toBe(true);
    chain.loadMore();
    expect(requests.map((r) => r.after)).toEqual(["c100"]);
    // A second ask while one is in flight sends nothing.
    chain.loadMore();
    expect(requests).toHaveLength(1);
  });

  it("goes past 500 rows while the server names a next page", async () => {
    const { chain, requests } = wire();
    chain.reset("box-a", "c100", "box-a");
    for (let n = 1; n <= 7; n++) {
      chain.loadMore();
      const cursor = `c${(n + 1) * 100}`;
      requests[n - 1]?.answer(
        answered(page(n * 100, 100, cursor), `c${n * 100}`),
      );
      await flush();
    }
    expect(chain.current.pages).toHaveLength(7);
    expect(chain.current.hasMore).toBe(true);
    const joined = joinInViewPages([
      answered(page(0, 100, "c100")),
      ...chain.current.pages,
    ]);
    expect(joined?.edges).toHaveLength(800);
  });

  it("stops when the last page names none", async () => {
    const { chain, requests } = wire();
    chain.reset("box-a", "c100", "box-a");
    chain.loadMore();
    requests[0]?.answer(answered(page(100, 30, null), "c100"));
    await flush();
    expect(chain.current.hasMore).toBe(false);
    chain.loadMore();
    expect(requests).toHaveLength(1);
  });

  it("a new box aborts the old chain's request and drops its pages", async () => {
    const { chain, requests } = wire();
    chain.reset("box-a", "c100", "box-a");
    chain.loadMore();
    requests[0]?.answer(answered(page(100, 100, "c200"), "c100"));
    await flush();
    chain.loadMore();
    const inFlight = requests[1];
    chain.reset("box-b", null, "box-b");
    expect(inFlight?.signal.aborted).toBe(true);
    expect(chain.current.pages).toHaveLength(0);
    // The old answer landing late is not kept.
    inFlight?.answer(answered(page(200, 100, "c300"), "c200"));
    await flush();
    expect(chain.current.pages).toHaveLength(0);
    // Nothing more goes out for box A, nor for B before its page 1 answers.
    chain.loadMore();
    expect(requests).toHaveLength(2);
    chain.reset("box-b", "b100", "box-b");
    chain.loadMore();
    expect(requests.map((r) => [r.view, r.after])).toEqual([
      ["box-a", "c100"],
      ["box-a", "c200"],
      ["box-b", "b100"],
    ]);
  });

  it("a failed page keeps its cursor for the next scroll", async () => {
    const { chain, requests } = wire();
    chain.reset("box-a", "c100", "box-a");
    chain.loadMore();
    requests[0]?.answer({ data: null, operation: null });
    await flush();
    expect(chain.current.loading).toBe(false);
    expect(chain.current.hasMore).toBe(true);
    chain.loadMore();
    expect(requests.map((r) => r.after)).toEqual(["c100", "c100"]);
  });
});
