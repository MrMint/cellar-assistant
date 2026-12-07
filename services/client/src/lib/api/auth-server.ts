/**
 * The server-component side of the new auth path.
 *
 * Server components cannot use the browser session the way a client component
 * does — there is no `document.cookie` and no better-auth client store. What a
 * server component *does* have is the incoming request, and inside it the
 * browser's better-auth cookies. This module turns those into a JWT.
 *
 * ## The mechanism, end to end
 *
 * 1. The browser's better-auth cookies are first-party on the Next origin,
 *    because every auth call goes through `/api/auth/*` on this app rather
 *    than to `services/actors` directly. better-auth sets them `Path=/; HttpOnly;
 *    SameSite=Lax` with no `Domain`, so the browser attributes them to
 *    whichever origin served the response — the Next app.
 * 2. A server component reads the raw `Cookie` header and keeps only the
 *    better-auth cookies.
 * 3. It calls `GET /api/auth/token` on `services/actors` **server to server**,
 *    presenting those cookies. better-auth loads the `session` row and signs a
 *    15-minute EdDSA JWT (`iss` = `aud` = `BETTER_AUTH_URL`).
 * 4. That JWT goes to `services/api` as `Authorization: Bearer …`, which verifies
 *    it against `/api/auth/jwks` and builds `ctx` (plan §8.2). No session
 *    lookup, no database, no shared secret.
 *
 * ## Two things that would be subtly wrong
 *
 * **Reading cookies through `cookies()` instead of `headers()`.** better-auth's
 * session token is percent-encoded on the wire — a real one looks like
 * `ke5BzP…VQaqOoSP37MYmdJ%2FuRWwCutzaUDNdI8hK3ETaGHQE%2FQ%3D`. Going through a
 * cookie store means decoding it and re-serialising it into a fresh `Cookie`
 * header, and whether that round trip is lossless depends on the token's
 * alphabet and on the store's escaping rules — neither of which is this
 * module's to guarantee. `headers().get("cookie")` is the bytes the browser
 * actually sent, so the question does not arise.
 *
 * **Fetching the token through this app's own `/api/auth/token` proxy.** A
 * server component calling back into its own HTTP server needs an absolute URL
 * it cannot reliably construct, and burns a second hop through the same Node
 * process that is already occupied rendering. The proxy exists for the
 * *browser*; the server has no reason to use it.
 *
 * `cache()` memoises per request, so a page with twenty server components that
 * each query GraphQL performs at most one token exchange. Across requests the
 * token rides in the browser's `cellar.api_token` cookie, which `src/proxy.ts`
 * sets (and writes into the request it forwards) on any page request that
 * lacks a usable one, so a render normally performs none (`session-cookie.ts`,
 * perf-1202 P5). Nothing here keeps a token in process memory (ruling L1).
 */
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";
import { headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { authOrigin } from "./config.ts";
import type { AuthSession } from "./endpoints.ts";
import { AUTH_BASE_PATH, authEndpoint } from "./endpoints.ts";
import {
  apiTokenFromCookies,
  authCookieHeader,
  authCookieHeaderFrom,
  parseCookieHeader,
} from "./session-cookie.ts";
import { fetchApiToken, fetchSession } from "./token.ts";

/**
 * F-25 (W-20): wait for the request itself before reading the clock or
 * fetching. Under Cache Components a prerender (the static shell, a runtime
 * prefetch) resolves `headers()` but refuses `Date.now()` — the token cookie's
 * expiry check — and rejects every `fetch()` once it completes, so each page
 * logged "unstable value `Date.now()`" and /me "Me hub read failed" per
 * render. `connection()` hangs a prerender here instead, as the docs
 * prescribe (blocking-prerender-current-time), and resolves on a request.
 *
 * Outside Next (unit tests, scripts) there is no prerender to wait out and
 * no request store, where `connection()` throws; `NEXT_RUNTIME` is set in
 * every Next server bundle.
 */
export const atRequestTime = (): Promise<void> =>
  process.env.NEXT_RUNTIME === undefined ? Promise.resolve() : connection();

/** The incoming request's better-auth cookies, and nothing else. */
export const serverAuthCookieHeader = cache(
  async (): Promise<string | null> => {
    await atRequestTime();
    return authCookieHeaderFrom((await headers()).get("cookie"));
  },
);

/**
 * A JWT for the current viewer, or `null` when this request is anonymous.
 *
 * One exchange per request, whatever the component tree looks like.
 */
export const getApiToken = cache(async (): Promise<string | null> => {
  await atRequestTime();
  const cookies = parseCookieHeader((await headers()).get("cookie"));
  const fromCookie = await apiTokenFromCookies(cookies);
  if (fromCookie !== null) return fromCookie;
  // No usable cookie: a route the proxy does not match, a server action, or a
  // proxy whose own exchange failed. Exchange for this request only; a server
  // component cannot set a cookie, and nothing keeps the token past `cache()`.
  return fetchApiToken({
    authOrigin: authOrigin(),
    cookieHeader: authCookieHeader(cookies),
  });
});

/**
 * The actors app's signing keys. `createRemoteJWKSet` fetches the set once
 * and again only for an unknown `kid` — infrastructure state, which ruling L1
 * allows; it holds no viewer's data.
 */
let actorKeys: JWTVerifyGetKey | undefined;
const remoteActorKeys = (): JWTVerifyGetKey => {
  actorKeys ??= createRemoteJWKSet(
    new URL(`${authOrigin()}${AUTH_BASE_PATH}${authEndpoint.jwks}`),
    { cacheMaxAge: 10 * 60 * 1000, cooldownDuration: 30 * 1000 },
  );
  return actorKeys;
};

/**
 * The viewer id (`sub`) of an API JWT the actors app signed, or `null` for
 * any token that does not verify — forged, expired, signed by another key
 * set, or the key set unreachable. The cookie is httpOnly, but its owner can
 * still write one by hand, so its claims are never read unverified.
 *
 * `iss`/`aud` are checked when `AUTH_ISSUER` (and optionally `AUTH_AUDIENCE`)
 * are set for this app, as `services/api` checks them; the signature alone
 * already ties the token to this deployment's actors app.
 */
export const verifiedViewerId = async (
  token: string,
  keys: JWTVerifyGetKey = remoteActorKeys(),
): Promise<string | null> => {
  const issuer = process.env.AUTH_ISSUER || undefined;
  const audience = process.env.AUTH_AUDIENCE || issuer;
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["EdDSA"],
      ...(issuer === undefined ? {} : { issuer }),
      ...(audience === undefined ? {} : { audience }),
    });
    return typeof payload.sub === "string" && payload.sub !== ""
      ? payload.sub
      : null;
  } catch {
    return null;
  }
};

/**
 * The viewer's better-auth session, for gating layouts.
 *
 * A page that is going to query GraphQL anyway does not need this — `me` on
 * the API answers from the token's own claims. It is here for the route gate
 * on `(authenticated)`, which must decide before rendering. A 429 or 5xx
 * throws rather than reading as signed out (`fetchSession`).
 */
export const getServerSession = cache(
  async (): Promise<AuthSession | null> =>
    fetchSession({
      authOrigin: authOrigin(),
      cookieHeader: await serverAuthCookieHeader(),
    }),
);
