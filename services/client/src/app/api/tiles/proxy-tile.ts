/**
 * `/api/tiles/places/{z}/{x}/{y}.mvt` → the api's `/tiles/places/...`
 * (MC-tiles, ruling L29).
 *
 * The browser never addresses the api, and the api never takes a cookie: this
 * turns the session cookie into a bearer exactly as `lib/api/graphql-proxy.ts`
 * does for `/api/graphql`. The cached API token cookie first; otherwise a
 * token exchange with the auth service (re-issued cookies passed back); a 401
 * from upstream on a cached token gets one fresh exchange and one retry.
 * Errors are plain text with their status: a map library reads the status,
 * not a GraphQL error body.
 */
import { PLACES_TILE_PATH } from "@cellar-assistant/contracts/map-tiles";
import { authOrigin, graphqlApiUrl } from "@/lib/api/config";
import type { FetchLike } from "@/lib/api/proxy";
import { downstreamHeaders, forwardRequest } from "@/lib/api/proxy";
import {
  API_TOKEN_COOKIE,
  apiTokenCookieValue,
  apiTokenFromCookies,
  apiTokenSetCookie,
  authCookieHeader,
  clearApiTokenSetCookie,
  parseCookieHeader,
} from "@/lib/api/session-cookie";
import {
  bearerHeader,
  fetchApiToken,
  TokenExchangeError,
} from "@/lib/api/token";

/** The api's tile path, from contracts (its `./map-tiles` subpath). */
export const API_TILE_PATH = PLACES_TILE_PATH;

/** The browser-facing prefix; `tiles.ts`'s URL template starts with it. */
export const TILE_PROXY_PREFIX = "/api/tiles";

const plain = (status: number, message: string): Response =>
  new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": BROWSER_TILE_CACHE_CONTROL,
    },
  });

/**
 * What the browser may do with a tile: keep nothing. A tile holds the
 * viewer's own unshared places and bands, and the browser's cache is keyed by
 * URL alone: the api's `Vary: authorization` names a header the browser never
 * sends (this route reads the cookie), so a cached tile would outlive a
 * sign-out and reach the next person on the same device (F-10, C-3).
 */
export const BROWSER_TILE_CACHE_CONTROL = "private, no-store";

const withSessionCookies = (
  response: Response,
  setCookies: readonly string[],
): Response => {
  const headers = downstreamHeaders(response.headers);
  for (const cookie of setCookies) headers.append("set-cookie", cookie);
  headers.set("cache-control", BROWSER_TILE_CACHE_CONTROL);
  headers.delete("vary");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const exchangeFailure = (error: unknown): Response => {
  if (error instanceof TokenExchangeError && error.rateLimited) {
    const response = plain(429, "Too many requests");
    response.headers.set("retry-after", String(error.retryAfterSeconds ?? 1));
    return response;
  }
  return plain(502, "Auth service unavailable");
};

/** The api URL for a `/api/tiles/...` request, or null if it is not a tile. */
export const upstreamTileUrl = (requestUrl: string): string | null => {
  const url = new URL(requestUrl);
  const prefix = `${TILE_PROXY_PREFIX}${API_TILE_PATH.replace(/^\/tiles/, "")}/`;
  if (!url.pathname.startsWith(prefix)) return null;
  const tile = url.pathname.slice(prefix.length);
  if (!/^\d+\/\d+\/\d+\.mvt$/.test(tile)) return null;
  const origin = new URL(graphqlApiUrl()).origin;
  return `${origin}${API_TILE_PATH}/${tile}${url.search}`;
};

export const proxyTileRequest = async (
  request: Request,
  fetchImpl?: FetchLike,
): Promise<Response> => {
  const targetUrl = upstreamTileUrl(request.url);
  if (targetUrl === null) return plain(404, "no such tile");

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const cookieHeader = authCookieHeader(cookies);
  const secure = new URL(request.url).protocol === "https:";
  const hadTokenCookie = cookies.some(
    (cookie) => cookie.name === API_TOKEN_COOKIE,
  );

  const setCookies: string[] = [];
  const exchange = async (): Promise<string | null> => {
    const token = await fetchApiToken({
      authOrigin: authOrigin(),
      cookieHeader,
      fetchImpl,
      onSetCookie: (reissued) => {
        setCookies.push(...reissued);
      },
    });
    const value =
      token === null ? null : await apiTokenCookieValue(cookies, token);
    if (value !== null) setCookies.push(apiTokenSetCookie(value, secure));
    else if (hadTokenCookie) setCookies.push(clearApiTokenSetCookie(secure));
    return token;
  };
  const signedOut = () =>
    withSessionCookies(plain(401, "Sign in to see the map"), setCookies);

  let token = await apiTokenFromCookies(cookies);
  const fromCookie = token !== null;
  if (token === null && cookieHeader !== null) {
    try {
      token = await exchange();
    } catch (error) {
      return exchangeFailure(error);
    }
  }
  // Tiles are per viewer: there is no anonymous tile to forward to.
  if (token === null) return signedOut();

  const forward = (bearer: string) =>
    forwardRequest({
      request,
      targetUrl,
      cookieHeader: null,
      extraHeaders: bearerHeader(bearer),
      fetchImpl,
    });

  const forwarded = await forward(token);
  if (forwarded.status === 401 && fromCookie) {
    await forwarded.body?.cancel();
    let fresh: string | null;
    try {
      fresh = await exchange();
    } catch (error) {
      return exchangeFailure(error);
    }
    if (fresh === null) return signedOut();
    return withSessionCookies(await forward(fresh), setCookies);
  }
  return withSessionCookies(forwarded, setCookies);
};
