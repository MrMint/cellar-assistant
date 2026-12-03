/**
 * Which cookies belong to better-auth, and how to hand them back to it.
 *
 * Pure: no `next/headers`, no `fetch`. The Next-bound callers pass in whatever
 * cookie source they have (a `Cookie` header string on a route handler's
 * `Request`, or the entries of `cookies()` in a server component).
 */

/**
 * better-auth names every cookie `<prefix>.<purpose>`, and prepends
 * `__Secure-` when its `baseURL` is https (`useSecureCookies`). Both spellings
 * have to be recognised, because the same code runs against
 * `http://localhost:3002` locally and an https origin in production.
 *
 * The set is wider than just the session token on purpose: `session_data`
 * (the cookie cache), `dont_remember`, and the short-lived OAuth `state`,
 * `pkce_code_verifier` and `nonce` cookies are all part of the protocol. An
 * OAuth callback that arrives without its `state` cookie fails.
 */
const AUTH_COOKIE_PREFIXES = ["better-auth.", "__Secure-better-auth."];

export const isAuthCookieName = (name: string): boolean =>
  AUTH_COOKIE_PREFIXES.some((prefix) => name.startsWith(prefix));

/** The session cookie proper, in either spelling. */
export const isSessionCookieName = (name: string): boolean =>
  name === "better-auth.session_token" ||
  name === "__Secure-better-auth.session_token";

export type CookieEntry = { name: string; value: string };

/**
 * Parses a `Cookie` request header into entries.
 *
 * Deliberately forgiving in one direction only: a pair without `=` is dropped
 * rather than treated as a valueless cookie, and values keep their percent
 * encoding, because they are going straight back out in another `Cookie`
 * header and decoding then re-encoding could change them.
 */
export const parseCookieHeader = (header: string | null): CookieEntry[] => {
  if (header === null || header === "") return [];
  const entries: CookieEntry[] = [];
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (name === "") continue;
    entries.push({ name, value: part.slice(separator + 1).trim() });
  }
  return entries;
};

const serialize = (entries: CookieEntry[]): string | null =>
  entries.length === 0
    ? null
    : entries.map(({ name, value }) => `${name}=${value}`).join("; ");

/**
 * A `Cookie` header carrying **only** better-auth's cookies.
 *
 * Forwarding the browser's whole cookie jar to the actors app would send it
 * analytics cookies, and any other session cookie sharing the origin, which
 * may hold a live access token. Neither belongs there, so the filter is a privacy boundary, not tidiness. It is an allowlist
 * rather than a denylist for the same reason: a cookie nobody thought about is
 * dropped, not forwarded.
 */
export const authCookieHeader = (entries: CookieEntry[]): string | null =>
  serialize(entries.filter((entry) => isAuthCookieName(entry.name)));

/** As {@link authCookieHeader}, straight off a request's `Cookie` header. */
export const authCookieHeaderFrom = (header: string | null): string | null =>
  authCookieHeader(parseCookieHeader(header));

/**
 * Whether a session cookie is present. A cheap negative check only: a cookie
 * can be present and the session behind it revoked or expired, which only the
 * actors app can say.
 */
export const hasSessionCookie = (entries: CookieEntry[]): boolean =>
  entries.some((entry) => isSessionCookieName(entry.name));

/**
 * The better-auth cookies that carry the **session** itself — its token, the
 * optional cookie cache, and the "don't remember me" marker — in either
 * spelling. What `graphql-proxy.ts` may pass on from a server-side token
 * exchange, and nothing more: a `Set-Cookie` the actors app sends on that
 * exchange is relayed only if it names one of these.
 */
const SESSION_SET_COOKIE_NAMES = new Set(
  ["session_token", "session_data", "dont_remember"].flatMap((purpose) => [
    `better-auth.${purpose}`,
    `__Secure-better-auth.${purpose}`,
  ]),
);

/** Whether a `Set-Cookie` value (attributes and all) names a session cookie. */
export const isSessionSetCookie = (setCookie: string): boolean => {
  const separator = setCookie.indexOf("=");
  return (
    separator > 0 &&
    SESSION_SET_COOKIE_NAMES.has(setCookie.slice(0, separator).trim())
  );
};

/**
 * The API JWT, kept in the browser as an httpOnly cookie for a minute so a
 * page load goes straight to its GraphQL fetches instead of exchanging the
 * session for a token first (perf-1202 P5). It replaces the module-level
 * token cache this app used to keep: no token lives in server memory.
 *
 * - **Who writes it:** `src/proxy.ts` on every page request that carries a
 *   session and no usable token cookie, and `/api/graphql` (which the proxy
 *   never sees) on its own responses. Both also write it into the request
 *   they forward, so the render in hand does not exchange again.
 * - **Who reads it:** `getApiToken()` in `auth-server.ts` and `/api/graphql`.
 * - **Bound to its session.** The value is `<tag>.<jwt>`, the tag a SHA-256 of
 *   the session cookie that minted it. A token cookie read beside any other
 *   session cookie (another account signed in, in another tab, inside the
 *   minute) is ignored, never forwarded as that other viewer.
 * - **Lifetime:** `Max-Age` 60 s (ruling L6, the same revocation bound the
 *   token cache had), and ignored 30 s before the JWT's own `exp`.
 * - **Scope:** host-only — no `Domain` (ruling L9) — `Path=/`, `HttpOnly`,
 *   `SameSite=Lax`, `Secure` over https.
 * - **Cleared** whenever an auth response sets a session cookie (sign-in,
 *   sign-out, sign-up) — `auth-proxy.ts`.
 */
export const API_TOKEN_COOKIE = "cellar.api_token";

/** Ruling L6: the revocation bound. Raising it is the owner's call. */
export const API_TOKEN_MAX_AGE_SECONDS = 60;

/** A token this close to its `exp` is treated as absent and exchanged again. */
export const API_TOKEN_EXPIRY_SKEW_MS = 30_000;

/** The JWT's `exp`, in epoch milliseconds, or `undefined` when unreadable. */
export const tokenExpiryMs = (token: string): number | undefined => {
  const payload = token.split(".")[1];
  if (payload === undefined || payload === "") return undefined;
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    const exp =
      typeof claims === "object" && claims !== null && "exp" in claims
        ? (claims as { exp: unknown }).exp
        : undefined;
    return typeof exp === "number" && Number.isFinite(exp)
      ? exp * 1000
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The session tag: a SHA-256 of the request's session cookie values, or
 * `null` when it carries none. Both spellings (`__Secure-` or not) tag the
 * same value, which is right — the value is the session.
 */
export const sessionTag = async (
  entries: CookieEntry[],
): Promise<string | null> => {
  const values = entries
    .filter((entry) => isSessionCookieName(entry.name))
    .map((entry) => entry.value);
  if (values.length === 0) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(values.join("\n")),
  );
  return Buffer.from(digest).toString("hex");
};

/**
 * The API JWT from a request's cookies, or `null` when there is none this
 * request may use: absent, minted for another session, unreadable, or within
 * {@link API_TOKEN_EXPIRY_SKEW_MS} of its `exp`.
 */
export const apiTokenFromCookies = async (
  entries: CookieEntry[],
  now: number = Date.now(),
): Promise<string | null> => {
  const raw = entries.findLast((entry) => entry.name === API_TOKEN_COOKIE);
  if (raw === undefined) return null;
  const separator = raw.value.indexOf(".");
  if (separator <= 0) return null;
  const tag = await sessionTag(entries);
  if (tag === null || raw.value.slice(0, separator) !== tag) return null;
  const token = raw.value.slice(separator + 1);
  const exp = tokenExpiryMs(token);
  if (exp === undefined || exp - API_TOKEN_EXPIRY_SKEW_MS <= now) return null;
  return token;
};

/**
 * The cookie value for `token`, bound to the request's session — or `null`
 * when there is no session to bind it to, or the token has no readable `exp`
 * (it could never be read back).
 */
export const apiTokenCookieValue = async (
  entries: CookieEntry[],
  token: string,
): Promise<string | null> => {
  const tag = await sessionTag(entries);
  if (tag === null || tokenExpiryMs(token) === undefined) return null;
  return `${tag}.${token}`;
};

const apiTokenAttributes = (maxAge: number, secure: boolean): string[] => [
  "Path=/",
  `Max-Age=${maxAge}`,
  "HttpOnly",
  "SameSite=Lax",
  ...(secure ? ["Secure"] : []),
];

/** `Set-Cookie` for the token cookie. Host-only: never a `Domain` (L9). */
export const apiTokenSetCookie = (value: string, secure: boolean): string =>
  [
    `${API_TOKEN_COOKIE}=${value}`,
    ...apiTokenAttributes(API_TOKEN_MAX_AGE_SECONDS, secure),
  ].join("; ");

/** `Set-Cookie` that removes the token cookie. */
export const clearApiTokenSetCookie = (secure: boolean): string =>
  [`${API_TOKEN_COOKIE}=`, ...apiTokenAttributes(0, secure)].join("; ");

/**
 * A `Cookie` header with the token cookie replaced by `value` (or removed,
 * for `null`). Every other cookie passes through as the browser sent it.
 */
export const withApiTokenCookie = (
  header: string | null,
  value: string | null,
): string => {
  const others = parseCookieHeader(header).filter(
    (entry) => entry.name !== API_TOKEN_COOKIE,
  );
  const entries =
    value === null ? others : [...others, { name: API_TOKEN_COOKIE, value }];
  return serialize(entries) ?? "";
};
