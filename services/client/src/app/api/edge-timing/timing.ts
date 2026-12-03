/**
 * The measuring half of `GET /api/edge-timing`, without Next: N sequential
 * requests to the API origin's `/healthz`, each timed to its last body byte.
 * Sequential so the first call pays any connection setup and the rest show
 * the reused-connection figure (built-in `fetch`; the client declares no
 * undici, so there is no dispatcher to force a fresh connection).
 */

export const DEFAULT_COUNT = 5;
export const MAX_COUNT = 10;

/** `?n=` as a count in 1..MAX_COUNT; anything unreadable is the default. */
export const countFrom = (raw: string | null): number => {
  const n = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  if (!Number.isInteger(n) || n < 1) return DEFAULT_COUNT;
  return Math.min(n, MAX_COUNT);
};

/** `/healthz` on the origin of the API's GraphQL URL. */
export const healthzUrl = (graphqlUrl: string): string =>
  new URL("/healthz", graphqlUrl).toString();

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Each request's wall time in ms (one decimal), or `null` for one that failed
 * outright. A non-2xx answer still counts: it made the round trip.
 */
export const timeSequential = async (
  url: string,
  count: number,
  fetcher: Fetch = (input, init) => fetch(input, init),
  now: () => number = () => performance.now(),
): Promise<(number | null)[]> => {
  const durations: (number | null)[] = [];
  for (let i = 0; i < count; i += 1) {
    const started = now();
    try {
      const response = await fetcher(url, { cache: "no-store" });
      await response.arrayBuffer();
      durations.push(Math.round((now() - started) * 10) / 10);
    } catch {
      durations.push(null);
    }
  }
  return durations;
};
