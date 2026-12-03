/**
 * The half of the server-side GraphQL path that has no Next dependency:
 * building a client for `services/api` and running one operation on it with a
 * given token.
 *
 * Split out from `urql-server.ts` so it can be exercised against the running
 * stack from `node --test`. `urql-server.ts` adds exactly one thing — taking
 * the token from the current request instead of an argument.
 */
import type { Client } from "@urql/core";
import { cacheExchange, createClient, fetchExchange } from "@urql/core";
import type { TadaDocumentNode } from "gql.tada";
import { graphqlApiUrl } from "./config.ts";
import { bearerHeader } from "./token.ts";

/** One `Server-Timing` entry: `name;dur=12.3;desc="4 calls"`. */
export type ServerTimingEntry = {
  readonly dur?: number;
  readonly desc?: string;
};

/** `Server-Timing` as `{ name: { dur, desc } }`; `{}` for a missing header. */
export const parseServerTiming = (
  header: string | null,
): Record<string, ServerTimingEntry> => {
  const entries: Record<string, ServerTimingEntry> = {};
  for (const part of (header ?? "").split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (name === undefined || name === "") continue;
    let dur: number | undefined;
    let desc: string | undefined;
    for (const param of params) {
      const eq = param.indexOf("=");
      if (eq < 0) continue;
      const key = param.slice(0, eq).trim();
      const value = param
        .slice(eq + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1");
      if (key === "dur" && Number.isFinite(Number(value))) dur = Number(value);
      if (key === "desc") desc = value;
    }
    entries[name] = { dur, desc };
  }
  return entries;
};

const operationNameOf = (body: unknown): string => {
  if (typeof body !== "string") return "unknown";
  try {
    const name = (JSON.parse(body) as { operationName?: unknown })
      .operationName;
    return typeof name === "string" && name !== "" ? name : "anonymous";
  } catch {
    return "unknown";
  }
};

type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

/**
 * `fetch` for the server client that logs one structured line per GraphQL
 * call: the operation, the wall time to the response headers, and what the
 * API's `Server-Timing` says it spent (total, and on actor calls). On Vercel
 * that is the round trip per route in the runtime logs. Never throws more
 * than the underlying `fetch` does.
 */
export const timedFetch =
  (
    base: Fetch = (input, init) => fetch(input, init),
    log: (line: string) => void = (line) => console.log(line),
  ): Fetch =>
  async (input, init) => {
    const started = performance.now();
    const response = await base(input, init);
    try {
      const timing = parseServerTiming(response.headers.get("server-timing"));
      const calls = /^(\d+) calls$/.exec(timing.actors?.desc ?? "")?.[1];
      log(
        JSON.stringify({
          event: "api.graphql_fetch",
          operation: operationNameOf(init?.body),
          status: response.status,
          ms: Math.round(performance.now() - started),
          apiMs: timing.total?.dur ?? null,
          actorMs: timing.actors?.dur ?? null,
          actorCalls: calls === undefined ? null : Number(calls),
        }),
      );
    } catch {
      // Logging is best effort; the response is the caller's either way.
    }
    return response;
  };

export const makeApiServerClient = (url = graphqlApiUrl()): Client =>
  createClient({
    url,
    fetch: timedFetch() as typeof fetch,
    // The document cache, not graphcache: a server client lives for one
    // request, so there is no normalised store worth maintaining.
    exchanges: [cacheExchange, fetchExchange],
    fetchOptions: () => ({
      // Auth-bearing and per-viewer. Never Next's data cache.
      cache: "no-store",
      method: "POST",
    }),
    preferGetMethod: false,
  });

/**
 * Runs one operation as the holder of `token`, or anonymously when it is
 * `null` — `services/api` reads an absent `Authorization` header as an anonymous
 * viewer and lets the actors decide what that viewer may see (plan §1.6).
 */
export const runApiOperation = async <TData>(
  client: Client,
  kind: "query" | "mutation",
  // biome-ignore lint/suspicious/noExplicitAny: TadaDocumentNode's parameters are contravariant in URQL's signature; `any` is what lets a concrete document be passed at all.
  document: TadaDocumentNode<any, any>,
  variables: Record<string, unknown>,
  token: string | null,
): Promise<TData> => {
  const context = {
    fetchOptions: {
      headers: bearerHeader(token),
      cache: "no-store" as const,
    },
  };

  const result =
    kind === "query"
      ? await client.query(document, variables, context).toPromise()
      : await client.mutation(document, variables, context).toPromise();

  if (result.error) {
    throw new Error(
      `GraphQL ${kind} failed: ` +
        (result.error.graphQLErrors[0]?.message ?? result.error.message),
    );
  }
  if (!result.data) throw new Error(`GraphQL ${kind} returned no data`);
  return result.data as TData;
};
