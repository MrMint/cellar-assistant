/**
 * `GET /api/edge-timing`, and the server GraphQL client's timing log
 * (`lib/api/urql-server-client.ts`), which shares this stream's measurement.
 *
 * Not in the package's `bun test` glob (`src/app` is not listed); run by name:
 * `bun test src/app/api/edge-timing/route.test.ts`.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  spyOn,
} from "bun:test";

let viewer: { id: string } | null = null;
mock.module("@/utilities/auth-server", () => ({
  getOptionalServerUser: async () => viewer,
}));

const { GET } = await import("./route.ts");
const { countFrom, healthzUrl, timeSequential, MAX_COUNT } = await import(
  "./timing.ts"
);
const { parseServerTiming, timedFetch } = await import(
  "@/lib/api/urql-server-client"
);

let fetched: string[] = [];
let fetchSpy: ReturnType<typeof spyOn> | undefined;

beforeEach(() => {
  fetched = [];
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (
    input: RequestInfo | URL,
  ) => {
    fetched.push(String(input));
    return new Response("ok");
  }) as typeof fetch);
});

afterEach(() => {
  fetchSpy?.mockRestore();
  viewer = null;
});

const get = (query = "") =>
  GET(new Request(`http://localhost/api/edge-timing${query}`));

describe("GET /api/edge-timing", () => {
  it("refuses an anonymous caller with 401 and makes no request", async () => {
    viewer = null;
    const response = await get("?n=3");
    expect(response.status).toBe(401);
    expect(fetched).toEqual([]);
  });

  it("answers a signed-in caller with one duration per request to /healthz", async () => {
    viewer = { id: "u1" };
    const response = await get("?n=3");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as unknown[];
    expect(body).toHaveLength(3);
    for (const d of body) expect(typeof d).toBe("number");
    expect(fetched).toHaveLength(3);
    expect(new Set(fetched.map((u) => new URL(u).pathname))).toEqual(
      new Set(["/healthz"]),
    );
  });

  it("defaults to 5 and caps at 10", async () => {
    viewer = { id: "u1" };
    expect(((await (await get()).json()) as unknown[]).length).toBe(5);
    expect(((await (await get("?n=500")).json()) as unknown[]).length).toBe(
      MAX_COUNT,
    );
  });
});

describe("timing helpers", () => {
  it("reads ?n= as 1..10, else 5", () => {
    expect(countFrom(null)).toBe(5);
    expect(countFrom("")).toBe(5);
    expect(countFrom("0")).toBe(5);
    expect(countFrom("-2")).toBe(5);
    expect(countFrom("2.5")).toBe(5);
    expect(countFrom("abc")).toBe(5);
    expect(countFrom("1")).toBe(1);
    expect(countFrom("10")).toBe(10);
    expect(countFrom("11")).toBe(10);
  });

  it("targets /healthz on the GraphQL URL's origin", () => {
    expect(healthzUrl("https://api.example.test/graphql")).toBe(
      "https://api.example.test/healthz",
    );
  });

  it("times each request sequentially and records a failure as null", async () => {
    let clock = 0;
    let call = 0;
    const durations = await timeSequential(
      "http://x/healthz",
      3,
      async () => {
        call += 1;
        clock += call * 10;
        if (call === 2) throw new Error("reset");
        return new Response("ok");
      },
      () => clock,
    );
    expect(durations).toEqual([10, null, 30]);
  });
});

describe("server GraphQL fetch timing", () => {
  it("parses Server-Timing entries", () => {
    expect(
      parseServerTiming(
        'parse;dur=0.4, actors;dur=12.5;desc="3 calls", total;dur=20.1',
      ),
    ).toEqual({
      parse: { dur: 0.4, desc: undefined },
      actors: { dur: 12.5, desc: "3 calls" },
      total: { dur: 20.1, desc: undefined },
    });
    expect(parseServerTiming(null)).toEqual({});
  });

  it("logs one line per call with the operation, wall ms and the API's figures", async () => {
    const lines: string[] = [];
    const response = new Response("{}", {
      headers: {
        "server-timing": 'actors;dur=12.5;desc="3 calls", total;dur=20.1',
      },
    });
    const f = timedFetch(
      async () => response,
      (l) => lines.push(l),
    );
    const got = await f("http://api/graphql", {
      method: "POST",
      body: JSON.stringify({ operationName: "HomeFeed", query: "{x}" }),
    });
    expect(got).toBe(response);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      event: "api.graphql_fetch",
      operation: "HomeFeed",
      status: 200,
      apiMs: 20.1,
      actorMs: 12.5,
      actorCalls: 3,
    });
  });

  it("logs nulls when the API sent no Server-Timing", async () => {
    const lines: string[] = [];
    const f = timedFetch(
      async () => new Response("{}"),
      (l) => lines.push(l),
    );
    await f("http://api/graphql", { method: "POST", body: "{}" });
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      operation: "anonymous",
      apiMs: null,
      actorMs: null,
      actorCalls: null,
    });
  });
});
