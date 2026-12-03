/**
 * `request-timing.ts`: the per-request actor-call counter and the
 * `Server-Timing` header, through a real Yoga over a real `node:http` server
 * and the real `invokeActor`, with only the sidecar's `fetch` stubbed. Under
 * `bun run --bun vitest` this is also the proof that `AsyncLocalStorage`'s
 * `enterWith` in `onRequest` reaches the resolvers under Bun.
 */
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createSchema, createYoga } from "graphql-yoga";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { traceSampleFrom } from "./config.ts";
import { invokeActor } from "./dapr.ts";
import {
  serverTimingHeader,
  startActorTiming,
  traceHeaders,
  useRequestTiming,
} from "./request-timing.ts";

const descriptor = { actorType: "OutboxActor" } as never;
const ctx = { viewerId: "u1", kind: "user", requestId: "r" } as never;
const SIDECAR_DELAY_MS = 20;

/** Every sidecar call this test's server made, with its headers. */
let sidecarCalls: Headers[] = [];
const realFetch = globalThis.fetch;

const schema = createSchema({
  typeDefs: /* GraphQL */ `
    type Query {
      calls(n: Int!, parallel: Boolean): Int!
      none: Int!
    }
  `,
  resolvers: {
    Query: {
      calls: async (_: unknown, args: { n: number; parallel?: boolean }) => {
        const one = () =>
          invokeActor(descriptor, "singleton", "drain" as never, ctx);
        if (args.parallel) {
          await Promise.all(Array.from({ length: args.n }, one));
        } else {
          for (let i = 0; i < args.n; i += 1) await one();
        }
        return args.n;
      },
      none: () => 0,
    },
  },
});

let server: Server;
let base: string;

beforeAll(async () => {
  const yoga = createYoga({
    schema,
    plugins: [useRequestTiming(0)],
    logging: false,
  });
  server = createServer(yoga);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sidecarCalls = [];
});

/** Stub only the sidecar hop; the test's own requests use the real fetch. */
const stubSidecar = (): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(base)) return realFetch(input, init);
      sidecarCalls.push(new Headers(init?.headers));
      await new Promise((r) => setTimeout(r, SIDECAR_DELAY_MS));
      return new Response("null", { status: 200 });
    }),
  );
};

const query = (q: string, headers: Record<string, string> = {}) =>
  realFetch(`${base}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ query: q, operationName: "Probe" }),
  });

const SERVER_TIMING =
  /^parse;dur=\d+\.\d, validate;dur=\d+\.\d, execute;dur=\d+\.\d, actors;dur=(\d+\.\d);desc="(\d+) calls", total;dur=(\d+\.\d)$/;

const parse = (header: string | null) => {
  const m = SERVER_TIMING.exec(header ?? "");
  if (m === null) throw new Error(`malformed Server-Timing: ${header}`);
  return { actorMs: Number(m[1]), calls: Number(m[2]), totalMs: Number(m[3]) };
};

describe("Server-Timing", () => {
  it("is present and well formed on a GraphQL response with no actor calls", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    const response = await query("query Probe { none }");
    expect(response.status).toBe(200);
    expect(parse(response.headers.get("server-timing"))).toMatchObject({
      calls: 0,
      actorMs: 0,
    });
  });

  it("counts every actor invocation and their milliseconds, sequential", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    const response = await query("query Probe { calls(n: 3) }");
    const timing = parse(response.headers.get("server-timing"));
    expect(timing.calls).toBe(3);
    expect(sidecarCalls).toHaveLength(3);
    // Three sequential calls of at least 20 ms each.
    expect(timing.actorMs).toBeGreaterThanOrEqual(3 * SIDECAR_DELAY_MS - 3);
    expect(timing.totalMs).toBeGreaterThanOrEqual(timing.actorMs);
  });

  it("sums parallel calls' own durations, not the wall time", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    const response = await query("query Probe { calls(n: 4, parallel: true) }");
    const timing = parse(response.headers.get("server-timing"));
    expect(timing.calls).toBe(4);
    expect(timing.actorMs).toBeGreaterThanOrEqual(4 * SIDECAR_DELAY_MS - 4);
  });

  it("keeps concurrent requests' counters apart", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    const counts = [1, 5, 2, 0, 3];
    const responses = await Promise.all(
      counts.map((n) => query(`query Probe { calls(n: ${n}) }`)),
    );
    expect(
      responses.map((r) => parse(r.headers.get("server-timing")).calls),
    ).toEqual(counts);
    expect(sidecarCalls).toHaveLength(11);
  });

  it("propagates the caller's traceparent into every actor call", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    await query("query Probe { calls(n: 2) }", {
      traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
    });
    const sent = sidecarCalls.map((h) => h.get("traceparent"));
    expect(sent).toHaveLength(2);
    for (const value of sent) {
      expect(value).toMatch(new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`));
    }
    // A fresh span id per call.
    expect(new Set(sent).size).toBe(2);
  });

  it("logs one graphql.request line with the operation and actor counts", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    stubSidecar();
    await query("query Probe { calls(n: 2) }");
    const lines = log.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.startsWith("[graphql.request]"));
    expect(lines).toHaveLength(1);
    const attrs = JSON.parse(lines[0]?.slice(lines[0].indexOf("{")) ?? "{}");
    expect(attrs).toMatchObject({
      "graphql.operation_name": "Probe",
      "graphql.operation_type": "query",
      "http.status": 200,
      "actors.calls": 2,
    });
    expect(attrs["actors.ms"]).toBeGreaterThanOrEqual(2 * SIDECAR_DELAY_MS - 2);
  });
});

describe("outside a request", () => {
  it("counts nothing and sends no traceparent", () => {
    expect(traceHeaders()).toEqual({});
    expect(() => startActorTiming()()).not.toThrow();
  });

  it("formats the header from a timing record", () => {
    expect(
      serverTimingHeader(
        {
          traceId: "t",
          sampled: false,
          start: 0,
          parseMs: 1,
          validateMs: 2,
          executeMs: 3,
          actorCalls: 7,
          actorMs: 4.25,
        },
        10,
      ),
    ).toBe(
      'parse;dur=1.0, validate;dur=2.0, execute;dur=3.0, actors;dur=4.3;desc="7 calls", total;dur=10.0',
    );
  });
});

describe("API_TRACE_SAMPLE", () => {
  it("reads a probability and falls back to 0.1 for anything else", () => {
    expect(traceSampleFrom(undefined)).toBe(0.1);
    expect(traceSampleFrom("")).toBe(0.1);
    expect(traceSampleFrom("0")).toBe(0);
    expect(traceSampleFrom("1")).toBe(1);
    expect(traceSampleFrom("0.25")).toBe(0.25);
    expect(traceSampleFrom("1.5")).toBe(0.1);
    expect(traceSampleFrom("-1")).toBe(0.1);
    expect(traceSampleFrom("all")).toBe(0.1);
  });
});
